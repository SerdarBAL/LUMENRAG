import { randomUUID } from "node:crypto";

import { db, IndexState, RunStatus, type RunTrigger } from "@lumen/db";

import { chunkDocument } from "../chunking/chunker";
import { getConfig } from "../config";
import { extractMetadata } from "../corpus/metadata";
import { readCorpus, type CorpusFile } from "../corpus/reader";
import { getEmbeddingProvider } from "../embedding";
import { resolveFromWorkspaceRoot } from "../paths";
import { invalidateKeywordIndex } from "../retrieval/keyword-index";
import {
  deletePointsByDocument,
  ensureCollection,
  upsertPoints,
  type VectorPoint,
} from "../vector/qdrant";

export interface IngestionSummary {
  runId: string;
  filesScanned: number;
  added: number;
  updated: number;
  skipped: number;
  removed: number;
  chunksIndexed: number;
  failures: { sourcePath: string; error: string }[];
  durationMs: number;
}

export interface IngestionOptions {
  trigger: RunTrigger;
  /** Overrides CORPUS_PATH; mainly so tests can point at a fixture directory. */
  corpusPath?: string;
  /** Re-embeds every document even when its content hash is unchanged. */
  force?: boolean;
  onProgress?: (message: string) => void;
}

/** Embedding several texts in one pass is far faster than one call per chunk. */
const EMBED_BATCH_SIZE = 16;

/**
 * Indexes the corpus, incrementally.
 *
 * The pipeline is built around one idea: a document only needs re-embedding when its
 * content has actually changed. Each file's SHA-256 is compared with the hash stored on
 * the last successful ingest, which turns a re-run from "rebuild everything" into "touch
 * the handful of files that moved". That is what makes the index cheap to keep current,
 * and it is the foundation the file watcher builds on.
 *
 * Every run is recorded in the ingestion_runs table so the dashboard can show what was
 * indexed, when, and whether it worked.
 */
export async function runIngestion(options: IngestionOptions): Promise<IngestionSummary> {
  const startedAt = Date.now();
  const report = options.onProgress ?? (() => {});
  const corpusPath = resolveFromWorkspaceRoot(options.corpusPath ?? getConfig().CORPUS_PATH);

  const run = await db.ingestionRun.create({
    data: { trigger: options.trigger, status: RunStatus.RUNNING },
  });

  const summary: IngestionSummary = {
    runId: run.id,
    filesScanned: 0,
    added: 0,
    updated: 0,
    skipped: 0,
    removed: 0,
    chunksIndexed: 0,
    failures: [],
    durationMs: 0,
  };

  try {
    await ensureCollection();

    const files = await readCorpus(corpusPath);
    summary.filesScanned = files.length;
    report(`Scanning ${files.length} documents in ${corpusPath}`);

    const existing = await db.document.findMany({
      select: { id: true, sourcePath: true, contentHash: true, indexState: true },
    });
    const existingByPath = new Map(existing.map((doc) => [doc.sourcePath, doc]));
    const seenPaths = new Set<string>();

    for (const file of files) {
      seenPaths.add(file.relativePath);
      const previous = existingByPath.get(file.relativePath);

      // The skip path: unchanged content, and the last attempt succeeded. A previously
      // failed document is always retried, otherwise a transient error would leave it
      // permanently missing from the index.
      const unchanged =
        previous?.contentHash === file.contentHash && previous.indexState === IndexState.INDEXED;

      if (unchanged && !options.force) {
        summary.skipped += 1;
        continue;
      }

      try {
        const chunkCount = await indexDocument(file, previous?.id);
        summary.chunksIndexed += chunkCount;

        if (previous) {
          summary.updated += 1;
          report(`Updated ${file.relativePath} (${chunkCount} chunks)`);
        } else {
          summary.added += 1;
          report(`Added ${file.relativePath} (${chunkCount} chunks)`);
        }
      } catch (error) {
        // One malformed document must not abort the run. Record why it failed, mark it,
        // and carry on; the dashboard surfaces the message.
        const message = error instanceof Error ? error.message : String(error);
        summary.failures.push({ sourcePath: file.relativePath, error: message });
        report(`FAILED ${file.relativePath}: ${message}`);

        await markFailed(file, previous?.id, message);
      }
    }

    summary.removed = await removeDeletedDocuments(seenPaths, report);

    // The BM25 index is built from the chunk rows that were just rewritten, so anything
    // cached in this process is now stale.
    invalidateKeywordIndex();

    await db.ingestionRun.update({
      where: { id: run.id },
      data: {
        status: summary.failures.length > 0 ? RunStatus.FAILED : RunStatus.SUCCEEDED,
        finishedAt: new Date(),
        filesScanned: summary.filesScanned,
        documentsAdded: summary.added,
        documentsUpdated: summary.updated,
        documentsSkipped: summary.skipped,
        documentsRemoved: summary.removed,
        chunksIndexed: summary.chunksIndexed,
        error:
          summary.failures.length > 0
            ? `${summary.failures.length} document(s) failed: ${summary.failures
                .map((failure) => failure.sourcePath)
                .join(", ")}`
            : null,
      },
    });
  } catch (error) {
    // A failure out here means the run itself could not proceed — Qdrant unreachable, the
    // corpus path missing. Record it so the dashboard does not show a run stuck on RUNNING.
    const message = error instanceof Error ? error.message : String(error);
    await db.ingestionRun.update({
      where: { id: run.id },
      data: { status: RunStatus.FAILED, finishedAt: new Date(), error: message },
    });
    throw error;
  }

  summary.durationMs = Date.now() - startedAt;
  return summary;
}

/**
 * Indexes one document: parse metadata, chunk, embed, then replace its rows and vectors.
 *
 * Old chunks are deleted before new ones are written rather than diffed, because a
 * document that shrinks would otherwise leave orphaned chunks behind. At this corpus size
 * replacement is both simpler and effectively free.
 */
async function indexDocument(file: CorpusFile, existingId: string | undefined): Promise<number> {
  const metadata = extractMetadata(file);
  const chunks = chunkDocument(file.content, metadata);

  const vectors = await embedInBatches(chunks.map((chunk) => chunk.embeddingText));

  const document = await db.document.upsert({
    where: { sourcePath: file.relativePath },
    create: {
      sourcePath: file.relativePath,
      title: metadata.title,
      docType: metadata.docType,
      client: metadata.client,
      period: metadata.period,
      status: metadata.status,
      supersededBy: metadata.supersededBy,
      contentHash: file.contentHash,
      byteSize: file.byteSize,
      indexState: IndexState.PENDING,
    },
    update: {
      title: metadata.title,
      docType: metadata.docType,
      client: metadata.client,
      period: metadata.period,
      status: metadata.status,
      supersededBy: metadata.supersededBy,
      contentHash: file.contentHash,
      byteSize: file.byteSize,
      indexState: IndexState.PENDING,
      indexError: null,
    },
  });

  if (existingId) {
    await deletePointsByDocument(existingId);
    await db.chunk.deleteMany({ where: { documentId: existingId } });
  }

  const points: VectorPoint[] = [];
  const chunkRows = chunks.map((chunk, index) => {
    const vectorId = randomUUID();
    const vector = vectors[index];
    if (!vector) throw new Error(`Missing embedding for chunk ${index} of ${file.relativePath}`);

    points.push({
      id: vectorId,
      vector,
      payload: {
        chunkId: vectorId,
        documentId: document.id,
        sourcePath: document.sourcePath,
        title: document.title,
        docType: document.docType,
        status: document.status,
        supersededBy: document.supersededBy,
        client: document.client,
        period: document.period,
        heading: chunk.heading,
        ordinal: chunk.ordinal,
        content: chunk.content,
      },
    });

    return {
      documentId: document.id,
      ordinal: chunk.ordinal,
      heading: chunk.heading,
      content: chunk.content,
      tokenCount: chunk.tokenCount,
      vectorId,
    };
  });

  await db.chunk.createMany({ data: chunkRows });
  await upsertPoints(points);

  await db.document.update({
    where: { id: document.id },
    data: {
      indexState: IndexState.INDEXED,
      indexedAt: new Date(),
      chunkCount: chunkRows.length,
      indexError: null,
    },
  });

  return chunkRows.length;
}

async function embedInBatches(texts: string[]): Promise<number[][]> {
  const provider = getEmbeddingProvider();
  const vectors: number[][] = [];

  for (let index = 0; index < texts.length; index += EMBED_BATCH_SIZE) {
    const batch = texts.slice(index, index + EMBED_BATCH_SIZE);
    vectors.push(...(await provider.embedDocuments(batch)));
  }

  return vectors;
}

async function markFailed(
  file: CorpusFile,
  existingId: string | undefined,
  message: string,
): Promise<void> {
  if (existingId) {
    await db.document.update({
      where: { id: existingId },
      data: { indexState: IndexState.FAILED, indexError: message },
    });
    return;
  }

  await db.document
    .create({
      data: {
        sourcePath: file.relativePath,
        title: file.relativePath,
        docType: "REFERENCE",
        contentHash: file.contentHash,
        byteSize: file.byteSize,
        indexState: IndexState.FAILED,
        indexError: message,
      },
    })
    .catch(() => {
      // The document row may already exist from a partially completed attempt. The failure
      // is already captured in the run summary, so swallowing this keeps the run alive.
    });
}

/**
 * Drops documents that have disappeared from the corpus.
 *
 * Without this, deleting a file would leave its chunks searchable forever — the failure
 * mode where a system confidently cites a document that no longer exists.
 */
async function removeDeletedDocuments(
  seenPaths: Set<string>,
  report: (message: string) => void,
): Promise<number> {
  const stale = await db.document.findMany({
    where: { sourcePath: { notIn: [...seenPaths] }, indexState: { not: IndexState.REMOVED } },
    select: { id: true, sourcePath: true },
  });

  for (const document of stale) {
    await deletePointsByDocument(document.id);
    await db.chunk.deleteMany({ where: { documentId: document.id } });
    await db.document.update({
      where: { id: document.id },
      data: { indexState: IndexState.REMOVED, chunkCount: 0 },
    });
    report(`Removed ${document.sourcePath} (no longer in the corpus)`);
  }

  return stale.length;
}
