import { z } from "zod";

/**
 * The corpus vocabulary, as it appears on the wire.
 *
 * These mirror the Prisma enums. They are restated here rather than imported because
 * `@lumen/shared` is the contract the *browser* compiles against, and pulling in the Prisma
 * client to reach an enum would drag the database layer into the frontend bundle.
 *
 * The API asserts at compile time that the two agree — see `assertEnumsMatch` in the API's
 * mapping layer — so the restatement cannot silently drift.
 */
export const DocTypeSchema = z.enum([
  "REFERENCE",
  "GUIDE",
  "CHANGELOG",
  "CLIENT_BRIEF",
  "DELIVERY_REPORT",
  "MEETING_NOTE",
  "POSTMORTEM",
]);
export type DocType = z.infer<typeof DocTypeSchema>;

export const DocStatusSchema = z.enum(["CURRENT", "DEPRECATED"]);
export type DocStatus = z.infer<typeof DocStatusSchema>;

export const IndexStateSchema = z.enum(["PENDING", "INDEXED", "FAILED", "REMOVED"]);
export type IndexState = z.infer<typeof IndexStateSchema>;

export const RunTriggerSchema = z.enum(["CLI", "DASHBOARD", "WATCHER"]);
export type RunTrigger = z.infer<typeof RunTriggerSchema>;

export const RunStatusSchema = z.enum(["RUNNING", "SUCCEEDED", "FAILED"]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

/**
 * One retrieved passage, as shown to a user or returned to an MCP client.
 *
 * This is what "grounded" means concretely: every answer is accompanied by the exact text
 * it was built from, so a reader can check the claim against the source rather than trust
 * the model.
 */
export const PassageSchema = z.object({
  chunkId: z.string(),
  documentId: z.string(),
  /** Path within the corpus, e.g. "delivery-reports/2025-05-bubble-bakery.md". */
  sourcePath: z.string(),
  title: z.string(),
  docType: DocTypeSchema,
  status: DocStatusSchema,
  /** Title of the document that replaces this one, when it is deprecated. */
  supersededBy: z.string().nullable(),
  client: z.string().nullable(),
  period: z.string().nullable(),
  heading: z.string().nullable(),
  ordinal: z.number().int(),
  content: z.string(),
  /** Relevance in 0–1 after reranking. */
  score: z.number(),
});
export type Passage = z.infer<typeof PassageSchema>;
