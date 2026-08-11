import { db, IndexState } from "@lumen/db";

import type { ChunkPayload } from "../vector/qdrant";
import { Bm25Index } from "./bm25";

/**
 * The BM25 index over the corpus, loaded from Postgres and cached in memory.
 *
 * Chunk text lives in Postgres as well as in the Qdrant payload precisely so this is
 * possible: BM25 needs to read every chunk's words to build an inverted index, and scanning
 * a few hundred rows is what a relational database is for. Qdrant is asked for similarity,
 * not for full-text scans.
 */
interface KeywordIndex {
  bm25: Bm25Index;
  payloads: Map<string, ChunkPayload>;
  builtAt: number;
}

let cache: KeywordIndex | undefined;
let building: Promise<KeywordIndex> | undefined;

/**
 * How long a cached index is trusted before it is rebuilt.
 *
 * Ingestion invalidates the cache directly, which covers a re-index triggered from the
 * dashboard — that runs inside the API process. A `pnpm ingest` from a terminal runs in a
 * *different* process, and no amount of in-process bookkeeping will tell the API server
 * about it. The TTL is what closes that gap: worst case the API serves a slightly stale
 * keyword index for a minute. Rebuilding costs a single query over a few hundred rows.
 */
const CACHE_TTL_MS = 60_000;

export interface KeywordHit {
  payload: ChunkPayload;
  score: number;
}

export async function searchKeywords(query: string, limit: number): Promise<KeywordHit[]> {
  const index = await getKeywordIndex();

  return index.bm25
    .search(query, limit)
    .map((hit) => {
      const payload = index.payloads.get(hit.id);
      return payload ? { payload, score: hit.score } : null;
    })
    .filter((hit): hit is KeywordHit => hit !== null);
}

/** Forces the next search to rebuild the index. Called at the end of every ingestion run. */
export function invalidateKeywordIndex(): void {
  cache = undefined;
}

async function getKeywordIndex(): Promise<KeywordIndex> {
  if (cache && Date.now() - cache.builtAt < CACHE_TTL_MS) return cache;

  // Concurrent searches during a rebuild wait on the same load rather than each running
  // their own query and discarding the loser.
  building ??= buildKeywordIndex().finally(() => {
    building = undefined;
  });

  return building;
}

async function buildKeywordIndex(): Promise<KeywordIndex> {
  const chunks = await db.chunk.findMany({
    where: { document: { indexState: IndexState.INDEXED } },
    select: {
      vectorId: true,
      ordinal: true,
      heading: true,
      content: true,
      document: {
        select: {
          id: true,
          sourcePath: true,
          title: true,
          docType: true,
          status: true,
          supersededBy: true,
          client: true,
          period: true,
        },
      },
    },
  });

  const payloads = new Map<string, ChunkPayload>();

  const documents = chunks.map((chunk) => {
    const payload: ChunkPayload = {
      // Keyed by vectorId so a chunk carries the same identity in both engines and the
      // fusion step can recognise that dense and keyword search found the same passage.
      chunkId: chunk.vectorId,
      documentId: chunk.document.id,
      sourcePath: chunk.document.sourcePath,
      title: chunk.document.title,
      docType: chunk.document.docType,
      status: chunk.document.status,
      supersededBy: chunk.document.supersededBy,
      client: chunk.document.client,
      period: chunk.document.period,
      heading: chunk.heading,
      ordinal: chunk.ordinal,
      content: chunk.content,
    };

    payloads.set(payload.chunkId, payload);
    return { id: payload.chunkId, text: buildSearchText(payload) };
  });

  cache = { bm25: new Bm25Index(documents), payloads, builtAt: Date.now() };
  return cache;
}

/**
 * What BM25 actually indexes: the passage plus its provenance.
 *
 * The same reasoning as the embedding prefix in the chunker. "bubble-bakery" appears in the
 * filename and title of a delivery report but often nowhere in the body, so indexing the
 * body alone would make "what did we ship for Bubble Bakery in May" unmatchable by keyword.
 * Including the title, client and period gives the literal terms something to hit.
 */
function buildSearchText(payload: ChunkPayload): string {
  return [payload.title, payload.client, payload.period, payload.heading, payload.content]
    .filter((part): part is string => part !== null && part.length > 0)
    .join("\n");
}
