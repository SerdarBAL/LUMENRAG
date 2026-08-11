import { z } from "zod";

import {
  DocStatusSchema,
  DocTypeSchema,
  IndexStateSchema,
  RunStatusSchema,
  RunTriggerSchema,
} from "./corpus";

/** A row in the dashboard's document table. */
export const DocumentSummarySchema = z.object({
  id: z.string(),
  sourcePath: z.string(),
  title: z.string(),
  docType: DocTypeSchema,
  status: DocStatusSchema,
  supersededBy: z.string().nullable(),
  client: z.string().nullable(),
  period: z.string().nullable(),
  indexState: IndexStateSchema,
  /** Why the last indexing attempt failed, so the dashboard can show it rather than hide it. */
  indexError: z.string().nullable(),
  chunkCount: z.number().int(),
  byteSize: z.number().int(),
  indexedAt: z.iso.datetime().nullable(),
});
export type DocumentSummary = z.infer<typeof DocumentSummarySchema>;

export const DocumentsQuerySchema = z.object({
  docType: DocTypeSchema.optional(),
  indexState: IndexStateSchema.optional(),
  /** Case-insensitive match against title and path. */
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  offset: z.coerce.number().int().min(0).default(0),
});
export type DocumentsQuery = z.infer<typeof DocumentsQuerySchema>;

export const DocumentsResponseSchema = z.object({
  documents: z.array(DocumentSummarySchema),
  total: z.number().int(),
});
export type DocumentsResponse = z.infer<typeof DocumentsResponseSchema>;

export const IngestionRunSummarySchema = z.object({
  id: z.string(),
  trigger: RunTriggerSchema,
  status: RunStatusSchema,
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  filesScanned: z.number().int(),
  documentsAdded: z.number().int(),
  documentsUpdated: z.number().int(),
  documentsSkipped: z.number().int(),
  documentsRemoved: z.number().int(),
  chunksIndexed: z.number().int(),
  error: z.string().nullable(),
});
export type IngestionRunSummary = z.infer<typeof IngestionRunSummarySchema>;

export const IngestRequestSchema = z.object({
  /** Re-embeds every document even when its content hash is unchanged. */
  force: z.boolean().optional(),
});
export type IngestRequest = z.infer<typeof IngestRequestSchema>;

export const IngestResponseSchema = z.object({
  run: IngestionRunSummarySchema,
  durationMs: z.number().int(),
  failures: z.array(z.object({ sourcePath: z.string(), error: z.string() })),
});
export type IngestResponse = z.infer<typeof IngestResponseSchema>;

/** One recent question, for the dashboard's query log. */
export const QueryLogEntrySchema = z.object({
  id: z.string(),
  question: z.string(),
  userEmail: z.string().nullable(),
  resultCount: z.number().int(),
  topScore: z.number().nullable(),
  /** False means the system refused: the corpus did not cover the question. */
  answered: z.boolean(),
  latencyMs: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type QueryLogEntry = z.infer<typeof QueryLogEntrySchema>;

export const StatsResponseSchema = z.object({
  corpus: z.object({
    documents: z.number().int(),
    indexed: z.number().int(),
    failed: z.number().int(),
    deprecated: z.number().int(),
    chunks: z.number().int(),
    /** Vectors actually present in Qdrant. Compared against `chunks` it reveals drift. */
    vectors: z.number().int(),
    byDocType: z.array(z.object({ docType: DocTypeSchema, count: z.number().int() })),
  }),
  queries: z.object({
    total: z.number().int(),
    answered: z.number().int(),
    refused: z.number().int(),
    averageLatencyMs: z.number().int(),
  }),
  lastRun: IngestionRunSummarySchema.nullable(),
  recentRuns: z.array(IngestionRunSummarySchema),
  recentQueries: z.array(QueryLogEntrySchema),
});
export type StatsResponse = z.infer<typeof StatsResponseSchema>;
