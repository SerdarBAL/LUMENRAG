import { z } from "zod";

import { PassageSchema } from "./corpus";
import { QuestionSchema } from "./search";

export const ChatRequestSchema = z.object({
  question: QuestionSchema,
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

/**
 * A source the answer actually referenced.
 *
 * Citations are derived from the `[n]` markers the model wrote, not from the retrieval
 * list: a passage that was retrieved but never used is not a citation, and listing it as
 * one would be its own small dishonesty.
 */
export const CitationSchema = z.object({
  /** The number that appears in the answer text as `[1]`. */
  index: z.number().int().positive(),
  chunkId: z.string(),
  sourcePath: z.string(),
  title: z.string(),
  heading: z.string().nullable(),
  /** Present so the UI can warn that a cited document is out of date. */
  deprecated: z.boolean(),
  supersededBy: z.string().nullable(),
  /** The passage text, so a citation can expand in place without another request. */
  excerpt: z.string(),
});
export type Citation = z.infer<typeof CitationSchema>;

export const ChatResponseSchema = z.object({
  question: z.string(),
  answer: z.string(),
  /**
   * False when the corpus does not cover the question. The answer is then a plain
   * statement to that effect and the citation list is empty — never a guess.
   */
  answered: z.boolean(),
  citations: z.array(CitationSchema),
  passages: z.array(PassageSchema),
  topScore: z.number().nullable(),
  latencyMs: z.number().int(),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

/**
 * Server-sent events for a streaming answer.
 *
 * `sources` arrives first, before the model has written a word: retrieval has already
 * finished by then, so the UI can render the passages it is about to answer from while the
 * tokens are still coming. That makes the wait feel like work being shown rather than a
 * spinner.
 */
export const ChatStreamEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("sources"),
    passages: z.array(PassageSchema),
    covered: z.boolean(),
  }),
  z.object({ type: z.literal("token"), text: z.string() }),
  z.object({
    type: z.literal("done"),
    answer: z.string(),
    answered: z.boolean(),
    citations: z.array(CitationSchema),
    latencyMs: z.number().int(),
  }),
  /** A failure mid-stream. The HTTP status was already 200, so errors travel in-band. */
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type ChatStreamEvent = z.infer<typeof ChatStreamEventSchema>;
