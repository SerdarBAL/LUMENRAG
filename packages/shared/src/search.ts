import { z } from "zod";

import { DocTypeSchema, PassageSchema } from "./corpus";

/** Bounds on a question. Long enough for a real one, short enough to bound the work. */
const QuerySchema = z
  .string()
  .trim()
  .min(2, { error: "Enter at least two characters." })
  .max(500, { error: "Questions are limited to 500 characters." });

export const SearchRequestSchema = z.object({
  query: QuerySchema,
  limit: z.number().int().min(1).max(20).optional(),
  /** Restricts the search to one kind of document. */
  docType: DocTypeSchema.optional(),
});
export type SearchRequest = z.infer<typeof SearchRequestSchema>;

export const SearchResponseSchema = z.object({
  query: z.string(),
  passages: z.array(PassageSchema),
  /**
   * False when nothing cleared the confidence threshold — the corpus does not cover this
   * question. The passage list is empty in that case rather than padded with near misses.
   */
  covered: z.boolean(),
  topScore: z.number().nullable(),
  latencyMs: z.number().int(),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

export { QuerySchema as QuestionSchema };
