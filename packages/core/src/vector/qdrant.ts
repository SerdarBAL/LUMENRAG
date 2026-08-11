import { QdrantClient } from "@qdrant/js-client-rest";

import { EMBEDDING_DIMENSIONS, getConfig } from "../config";

/**
 * Everything stored alongside a vector in Qdrant.
 *
 * The payload duplicates fields that also live in Postgres. That is deliberate: it lets a
 * search return usable results in a single round trip, and it allows filtering by document
 * type or status inside the vector search rather than fetching and discarding afterwards.
 */
export interface ChunkPayload {
  chunkId: string;
  documentId: string;
  sourcePath: string;
  title: string;
  docType: string;
  status: string;
  /**
   * Title of the document that replaces this one. Carried on the chunk so the answer
   * prompt can say *what* to use instead of a deprecated document, rather than only that
   * it is deprecated.
   */
  supersededBy: string | null;
  client: string | null;
  period: string | null;
  heading: string | null;
  ordinal: number;
  content: string;
}

export interface VectorPoint {
  id: string;
  vector: number[];
  payload: ChunkPayload;
}

export interface VectorSearchHit {
  id: string;
  score: number;
  payload: ChunkPayload;
}

let client: QdrantClient | undefined;

export function getQdrantClient(): QdrantClient {
  if (!client) {
    client = new QdrantClient({ url: getConfig().QDRANT_URL });
  }
  return client;
}

/**
 * Creates the collection if it does not exist, and refuses to continue if an existing one
 * was built with a different vector size.
 *
 * A dimension mismatch is the classic way to waste an hour: inserts fail with an opaque
 * error, or worse, a collection left over from a different embedding model returns
 * plausible-looking nonsense. Failing loudly here with an instruction to re-ingest is the
 * cheapest possible fix.
 */
export async function ensureCollection(): Promise<void> {
  const qdrant = getQdrantClient();
  const name = getConfig().QDRANT_COLLECTION;

  const { collections } = await qdrant.getCollections();
  const existing = collections.find((collection) => collection.name === name);

  if (!existing) {
    await qdrant.createCollection(name, {
      vectors: { size: EMBEDDING_DIMENSIONS, distance: "Cosine" },
    });

    // Payload indexes make filtered searches (by type, status or client) use an index
    // instead of scanning every point.
    for (const field of ["docType", "status", "client"]) {
      await qdrant.createPayloadIndex(name, { field_name: field, field_schema: "keyword" });
    }
    return;
  }

  const info = await qdrant.getCollection(name);
  const params = info.config?.params?.vectors;
  const size =
    typeof params === "object" && params !== null && "size" in params ? params.size : undefined;

  if (typeof size === "number" && size !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Qdrant collection "${name}" stores ${size}-dimension vectors but the configured ` +
        `embedding model produces ${EMBEDDING_DIMENSIONS}. Delete the collection and ` +
        `re-ingest, or point QDRANT_COLLECTION at a different name.`,
    );
  }
}

export async function upsertPoints(points: VectorPoint[]): Promise<void> {
  if (points.length === 0) return;

  await getQdrantClient().upsert(getConfig().QDRANT_COLLECTION, {
    wait: true,
    points: points.map((point) => ({
      id: point.id,
      vector: point.vector,
      payload: { ...point.payload },
    })),
  });
}

/** Removes every vector belonging to a document, keeping Qdrant in step with Postgres. */
export async function deletePointsByDocument(documentId: string): Promise<void> {
  await getQdrantClient().delete(getConfig().QDRANT_COLLECTION, {
    wait: true,
    filter: { must: [{ key: "documentId", match: { value: documentId } }] },
  });
}

export async function countPoints(): Promise<number> {
  const result = await getQdrantClient().count(getConfig().QDRANT_COLLECTION, { exact: true });
  return result.count;
}

export interface VectorSearchOptions {
  limit: number;
  docType?: string;
}

export async function searchVectors(
  queryVector: number[],
  options: VectorSearchOptions,
): Promise<VectorSearchHit[]> {
  const filter = options.docType
    ? { must: [{ key: "docType", match: { value: options.docType } }] }
    : undefined;

  // `query` is the unified endpoint in recent Qdrant clients; it replaced the older
  // `search` method and covers plain vector search, hybrid and multi-stage queries.
  const response = await getQdrantClient().query(getConfig().QDRANT_COLLECTION, {
    query: queryVector,
    limit: options.limit,
    with_payload: true,
    filter,
  });

  return response.points.map((point) => ({
    id: String(point.id),
    score: point.score,
    payload: point.payload as unknown as ChunkPayload,
  }));
}
