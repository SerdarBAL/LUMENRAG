import { readFile } from "node:fs/promises";

import { resolveFromWorkspaceRoot } from "@lumen/core";
import { z } from "zod";

/**
 * The question set, validated on load.
 *
 * Parsed with a schema like every other external input in this project: a typo in a source
 * path would otherwise show up as a silently failing question and drag the measured hit
 * rate down for a reason nobody would think to look for.
 */
const QuestionSchema = z.object({
  id: z.string(),
  origin: z.string(),
  question: z.string().min(2),
  /** Source paths that count as a correct retrieval. Empty means the system must refuse. */
  expected: z.array(z.string()),
  /** Documents that add context but are not required for a hit. Reported, not scored. */
  alsoUseful: z.array(z.string()).optional(),
  /** A substring the generated answer must contain, checked case-insensitively. */
  mustMention: z.string().optional(),
});

const QuestionFileSchema = z.object({
  $comment: z.array(z.string()).optional(),
  questions: z.array(QuestionSchema).min(1),
});

export type EvalQuestion = z.infer<typeof QuestionSchema>;

export async function loadQuestions(): Promise<EvalQuestion[]> {
  const path = resolveFromWorkspaceRoot("eval/questions.json");
  const parsed = QuestionFileSchema.parse(JSON.parse(await readFile(path, "utf8")));
  return parsed.questions;
}

export const isAnswerable = (question: EvalQuestion): boolean => question.expected.length > 0;
