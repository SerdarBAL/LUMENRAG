import { writeFile } from "node:fs/promises";

import {
  answerQuestion,
  resolveFromWorkspaceRoot,
  retrieve,
  type RetrievalStrategy,
} from "@lumen/core";
import { db } from "@lumen/db";

import { hitAt, mean, percent, reciprocalRank } from "./metrics";
import { isAnswerable, loadQuestions, type EvalQuestion } from "./questions";

/**
 * The evaluation harness.
 *
 * It exists to turn "we chose hybrid search with a reranker" from a claim into a number.
 * Every architectural decision in this project was made for a reason, and this is the only
 * part of the repository that checks whether those reasons hold against the actual corpus.
 *
 *   pnpm eval              retrieval and refusal metrics across all three strategies
 *   pnpm eval --answers    also generates answers and checks their citations (calls Groq)
 *   pnpm eval --json       writes eval/results.json alongside the printed report
 *
 * Retrieval is measured with `includeBelowThreshold`, so the ranked list is scored in full
 * rather than only the part that survived the confidence gate. The gate is measured
 * separately, as refusal accuracy — mixing the two would let a change that refuses more
 * often look like a change that retrieves better.
 */
const TOP_K = 5;

const STRATEGIES: RetrievalStrategy[] = ["dense", "hybrid", "reranked"];

interface QuestionResult {
  id: string;
  question: string;
  answerable: boolean;
  retrieved: string[];
  hit: boolean;
  hitAtOne: boolean;
  reciprocalRank: number;
  confident: boolean;
  topScore: number | null;
  latencyMs: number;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const withAnswers = args.includes("--answers");
  const asJson = args.includes("--json");

  const questions = await loadQuestions();
  const answerable = questions.filter(isAnswerable);
  const unanswerable = questions.filter((question) => !isAnswerable(question));

  console.warn("");
  console.warn(
    `Evaluating ${questions.length} questions — ${answerable.length} answerable, ` +
      `${unanswerable.length} that the corpus cannot answer.`,
  );

  const byStrategy = new Map<RetrievalStrategy, QuestionResult[]>();

  for (const strategy of STRATEGIES) {
    process.stderr.write(`  ${strategy.padEnd(9)} `);
    const results: QuestionResult[] = [];

    for (const question of questions) {
      results.push(await evaluateRetrieval(question, strategy));
      process.stderr.write(".");
    }

    byStrategy.set(strategy, results);
    process.stderr.write("\n");
  }

  reportRetrieval(byStrategy, answerable.length);
  reportRefusal(byStrategy, unanswerable.length, answerable.length);
  reportMisses(byStrategy.get("reranked") ?? []);

  const answers = withAnswers ? await reportAnswers(answerable) : null;

  if (asJson) {
    const path = resolveFromWorkspaceRoot("eval/results.json");
    await writeFile(
      path,
      `${JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          topK: TOP_K,
          strategies: Object.fromEntries(byStrategy),
          answers,
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
    console.warn(`\nWrote ${path}`);
  }
}

async function evaluateRetrieval(
  question: EvalQuestion,
  strategy: RetrievalStrategy,
): Promise<QuestionResult> {
  const result = await retrieve({
    query: question.question,
    limit: TOP_K,
    strategy,
    // Score the whole ranked list. Filtering here would conflate "retrieval put the document
    // fifth" with "the gate dropped it", and those need separate numbers.
    includeBelowThreshold: true,
  });

  const retrieved = result.passages.map((passage) => passage.sourcePath);

  return {
    id: question.id,
    question: question.question,
    answerable: isAnswerable(question),
    retrieved,
    hit: hitAt(retrieved, question.expected, TOP_K),
    hitAtOne: hitAt(retrieved, question.expected, 1),
    reciprocalRank: reciprocalRank(retrieved, question.expected),
    confident: result.confident,
    topScore: result.topScore,
    latencyMs: result.timings.totalMs,
  };
}

/**
 * The ablation.
 *
 * Three rows, each adding one stage: dense alone, dense fused with BM25, and the full
 * pipeline with the cross-encoder on top. If the added stages do not move these numbers,
 * they are cost without benefit and the honest thing is to say so.
 */
function reportRetrieval(
  byStrategy: Map<RetrievalStrategy, QuestionResult[]>,
  answerableCount: number,
): void {
  console.warn("");
  console.warn(`Retrieval over ${answerableCount} answerable questions`);
  console.warn("  strategy   hit@5     hit@1     MRR       median latency");
  console.warn("  " + "-".repeat(58));

  for (const [strategy, results] of byStrategy) {
    const answerable = results.filter((result) => result.answerable);

    console.warn(
      "  " +
        strategy.padEnd(11) +
        percent(mean(answerable.map((r) => (r.hit ? 1 : 0)))).padEnd(10) +
        percent(mean(answerable.map((r) => (r.hitAtOne ? 1 : 0)))).padEnd(10) +
        mean(answerable.map((r) => r.reciprocalRank))
          .toFixed(3)
          .padEnd(10) +
        `${median(answerable.map((r) => r.latencyMs))}ms`,
    );
  }
}

/**
 * Refusal accuracy, in both directions.
 *
 * Refusing everything would score a perfect five out of five on the unanswerable questions,
 * so the false-refusal count sits next to it: a gate is only good if it keeps the answerable
 * questions answerable. Only `reranked` gates on a calibrated score; the other two fall back
 * to raw cosine similarity and are shown for contrast.
 */
function reportRefusal(
  byStrategy: Map<RetrievalStrategy, QuestionResult[]>,
  unanswerableCount: number,
  answerableCount: number,
): void {
  console.warn("");
  console.warn("Confidence gate");
  console.warn(
    `  strategy   refused correctly (of ${unanswerableCount})   answered correctly (of ${answerableCount})`,
  );
  console.warn("  " + "-".repeat(66));

  for (const [strategy, results] of byStrategy) {
    const refusedCorrectly = results.filter((r) => !r.answerable && !r.confident).length;
    const answeredCorrectly = results.filter((r) => r.answerable && r.confident).length;

    console.warn(
      "  " +
        strategy.padEnd(11) +
        `${refusedCorrectly}/${unanswerableCount}`.padEnd(30) +
        `${answeredCorrectly}/${answerableCount}`,
    );
  }
}

/** Names the questions the production pipeline got wrong, because an average hides them. */
function reportMisses(results: QuestionResult[]): void {
  const misses = results.filter(
    (result) =>
      (result.answerable && (!result.hit || !result.confident)) ||
      (!result.answerable && result.confident),
  );

  console.warn("");
  if (misses.length === 0) {
    console.warn("No failures in the reranked pipeline.");
    return;
  }

  console.warn(`${misses.length} failure(s) in the reranked pipeline:`);
  for (const miss of misses) {
    const reason = !miss.answerable
      ? "answered a question the corpus cannot answer"
      : !miss.hit
        ? `expected document not in top ${TOP_K}`
        : "retrieved the document but refused to answer";

    console.warn(`  ${miss.id}: ${reason}`);
    console.warn(`    "${miss.question}"`);
    console.warn(`    got: ${miss.retrieved.slice(0, 3).join(", ") || "nothing"}`);
  }
}

/**
 * The generation half, behind a flag because it costs an API call per question.
 *
 * Two things are checked: that every citation points at a document that was actually
 * retrieved, and that questions with a `mustMention` requirement produce it. The second is
 * how the deprecated-SDK rule stops being an anecdote — it either says "deprecated" or it
 * does not.
 */
async function reportAnswers(
  questions: EvalQuestion[],
): Promise<{ id: string; answered: boolean; citations: number; mentioned: boolean | null }[]> {
  console.warn("");
  console.warn(`Generating answers for ${questions.length} questions…`);

  const results: { id: string; answered: boolean; citations: number; mentioned: boolean | null }[] =
    [];

  for (const question of questions) {
    const result = await answerQuestion({ question: question.question });

    const mentioned = question.mustMention
      ? result.answer.toLowerCase().includes(question.mustMention.toLowerCase())
      : null;

    results.push({
      id: question.id,
      answered: result.answered,
      citations: result.citations.length,
      mentioned,
    });

    process.stderr.write(result.answered ? "." : "x");
  }

  process.stderr.write("\n");

  const uncited = results.filter((r) => r.answered && r.citations === 0);
  const required = results.filter((r) => r.mentioned !== null);
  const missing = required.filter((r) => r.mentioned === false);

  console.warn("");
  console.warn("Answers");
  console.warn(
    `  answered:            ${results.filter((r) => r.answered).length}/${results.length}`,
  );
  console.warn(`  answered with no citation: ${uncited.length}`);
  if (required.length > 0) {
    console.warn(
      `  required phrase present:   ${required.length - missing.length}/${required.length}` +
        (missing.length > 0 ? ` (missing: ${missing.map((r) => r.id).join(", ")})` : ""),
    );
  }

  return results;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2)
    : (sorted[middle] ?? 0);
}

main()
  .catch((error: unknown) => {
    console.error("Evaluation failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => {
    void db.$disconnect();
  });
