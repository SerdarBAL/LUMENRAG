import { db } from "@lumen/db";

import { retrieve, type RetrievedPassage } from "../retrieval/retriever";
import { getAnswerGenerator } from "./generator";
import { buildUserMessage, NOT_COVERED_ANSWER, SYSTEM_PROMPT } from "./prompt";

/**
 * Retrieval-augmented answering, end to end.
 *
 * The shape here is a generator rather than a function returning a string, because the
 * chat page streams and the MCP server does not. Writing it once as a stream and draining
 * it for the non-streaming caller means both surfaces run identical logic — the same
 * prompt, the same refusal rule, the same citations — instead of two implementations that
 * agree only until someone edits one of them.
 */

/** How many passages are given to the model as context. */
const CONTEXT_PASSAGES = 5;

export interface Citation {
  index: number;
  passage: RetrievedPassage;
}

export type AnswerEvent =
  | { type: "sources"; passages: RetrievedPassage[]; covered: boolean }
  | { type: "token"; text: string }
  | {
      type: "done";
      answer: string;
      answered: boolean;
      citations: Citation[];
      passages: RetrievedPassage[];
      topScore: number | null;
      latencyMs: number;
    };

export interface AnswerOptions {
  question: string;
  /** Attributed in the query log when the caller is an authenticated user. */
  userId?: string;
  limit?: number;
}

export async function* streamAnswer(options: AnswerOptions): AsyncGenerator<AnswerEvent> {
  const startedAt = Date.now();
  const question = options.question.trim();

  const retrieval = await retrieve({
    query: question,
    limit: options.limit ?? CONTEXT_PASSAGES,
  });

  yield { type: "sources", passages: retrieval.passages, covered: retrieval.confident };

  // The refusal path never reaches the model. This is the cheapest and most reliable
  // defence against an invented citation: a model that is not called cannot invent one.
  if (!retrieval.confident || retrieval.passages.length === 0) {
    const latencyMs = Date.now() - startedAt;

    await logQuery({
      question,
      userId: options.userId,
      resultCount: 0,
      topScore: retrieval.topScore,
      answered: false,
      latencyMs,
    });

    yield {
      type: "done",
      answer: NOT_COVERED_ANSWER,
      answered: false,
      citations: [],
      passages: [],
      topScore: retrieval.topScore,
      latencyMs,
    };
    return;
  }

  const generator = getAnswerGenerator();
  let answer = "";

  for await (const token of generator.stream(
    SYSTEM_PROMPT,
    buildUserMessage(question, retrieval.passages),
  )) {
    answer += token;
    yield { type: "token", text: token };
  }

  const latencyMs = Date.now() - startedAt;

  await logQuery({
    question,
    userId: options.userId,
    resultCount: retrieval.passages.length,
    topScore: retrieval.topScore,
    answered: true,
    latencyMs,
  });

  yield {
    type: "done",
    answer,
    answered: true,
    citations: extractCitations(answer, retrieval.passages),
    passages: retrieval.passages,
    topScore: retrieval.topScore,
    latencyMs,
  };
}

export interface AnswerResult {
  question: string;
  answer: string;
  answered: boolean;
  citations: Citation[];
  passages: RetrievedPassage[];
  topScore: number | null;
  latencyMs: number;
}

/** Drains the stream into one result, for callers that do not stream (MCP, the eval harness). */
export async function answerQuestion(options: AnswerOptions): Promise<AnswerResult> {
  for await (const event of streamAnswer(options)) {
    if (event.type === "done") {
      return {
        question: options.question.trim(),
        answer: event.answer,
        answered: event.answered,
        citations: event.citations,
        passages: event.passages,
        topScore: event.topScore,
        latencyMs: event.latencyMs,
      };
    }
  }

  // Unreachable: the generator always ends with a `done` event.
  throw new Error("Answer stream finished without producing a result");
}

/**
 * Turns the `[n]` markers the model wrote into citations.
 *
 * Derived from the answer text rather than from the retrieval list on purpose. Five
 * passages go into the prompt and the model typically uses two; listing all five as
 * "sources" would attach the answer to documents it never read. Markers pointing at a
 * number that was never offered are dropped rather than trusted.
 */
export function extractCitations(answer: string, passages: RetrievedPassage[]): Citation[] {
  const cited = new Set<number>();

  for (const match of answer.matchAll(/\[(\d{1,2})\]/g)) {
    const index = Number(match[1]);
    if (index >= 1 && index <= passages.length) cited.add(index);
  }

  return [...cited]
    .sort((left, right) => left - right)
    .map((index): Citation | null => {
      const passage = passages[index - 1];
      return passage ? { index, passage } : null;
    })
    .filter((citation): citation is Citation => citation !== null);
}

interface QueryLogInput {
  question: string;
  userId: string | undefined;
  resultCount: number;
  topScore: number | null;
  answered: boolean;
  latencyMs: number;
}

/**
 * Records the question for the dashboard.
 *
 * Logged in core rather than in the API route so that every surface is covered: a question
 * asked through MCP shows up in the analytics exactly like one asked in the chat page.
 * A logging failure must never fail the answer, so it is swallowed and reported.
 */
async function logQuery(input: QueryLogInput): Promise<void> {
  try {
    await db.queryLog.create({
      data: {
        question: input.question,
        userId: input.userId ?? null,
        resultCount: input.resultCount,
        topScore: input.topScore,
        answered: input.answered,
        latencyMs: input.latencyMs,
      },
    });
  } catch (error) {
    console.error("Failed to write query log:", error instanceof Error ? error.message : error);
  }
}
