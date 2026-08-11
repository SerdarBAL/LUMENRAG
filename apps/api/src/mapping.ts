import type { Citation as CoreCitation, RetrievedPassage } from "@lumen/core";
import type { DocStatus, DocType, IndexState, RunStatus, RunTrigger } from "@lumen/db";
import type {
  Citation,
  DocStatus as WireDocStatus,
  DocType as WireDocType,
  IndexState as WireIndexState,
  IngestionRunSummary,
  Passage,
  RunStatus as WireRunStatus,
  RunTrigger as WireRunTrigger,
} from "@lumen/shared";

/**
 * The seam between the database's types and the wire's.
 *
 * `@lumen/shared` restates the Prisma enums as Zod enums so the browser never imports the
 * database layer. That restatement is only safe if the two lists stay identical, so the
 * assertions below make a divergence a compile error here — the one place that imports
 * both — instead of a runtime surprise in the dashboard.
 */
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

/**
 * Add a member to one enum without the other and the corresponding slot resolves to
 * `never`, so `true` no longer fits and this line stops compiling.
 */
export const enumsAgree: [
  Exact<DocType, WireDocType>,
  Exact<DocStatus, WireDocStatus>,
  Exact<IndexState, WireIndexState>,
  Exact<RunTrigger, WireRunTrigger>,
  Exact<RunStatus, WireRunStatus>,
] = [true, true, true, true, true];

export function toPassage(passage: RetrievedPassage): Passage {
  return {
    chunkId: passage.chunkId,
    documentId: passage.documentId,
    sourcePath: passage.sourcePath,
    title: passage.title,
    // The payload stores these as plain strings because Qdrant has no enum type; they were
    // written from the enum at ingest time, so the cast restates a fact rather than hoping.
    docType: passage.docType as WireDocType,
    status: passage.status as WireDocStatus,
    supersededBy: passage.supersededBy,
    client: passage.client,
    period: passage.period,
    heading: passage.heading,
    ordinal: passage.ordinal,
    content: passage.content,
    score: passage.score,
  };
}

/** Trimmed so a citation carries enough to display without shipping the passage twice. */
const EXCERPT_CHARS = 600;

export function toCitation(citation: CoreCitation): Citation {
  const { passage } = citation;

  return {
    index: citation.index,
    chunkId: passage.chunkId,
    sourcePath: passage.sourcePath,
    title: passage.title,
    heading: passage.heading,
    deprecated: passage.status === "DEPRECATED",
    supersededBy: passage.supersededBy,
    excerpt:
      passage.content.length > EXCERPT_CHARS
        ? `${passage.content.slice(0, EXCERPT_CHARS)}...`
        : passage.content,
  };
}

interface IngestionRunRow {
  id: string;
  trigger: RunTrigger;
  status: RunStatus;
  startedAt: Date;
  finishedAt: Date | null;
  filesScanned: number;
  documentsAdded: number;
  documentsUpdated: number;
  documentsSkipped: number;
  documentsRemoved: number;
  chunksIndexed: number;
  error: string | null;
}

export function toIngestionRun(run: IngestionRunRow): IngestionRunSummary {
  return {
    id: run.id,
    trigger: run.trigger,
    status: run.status,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    filesScanned: run.filesScanned,
    documentsAdded: run.documentsAdded,
    documentsUpdated: run.documentsUpdated,
    documentsSkipped: run.documentsSkipped,
    documentsRemoved: run.documentsRemoved,
    chunksIndexed: run.chunksIndexed,
    error: run.error,
  };
}
