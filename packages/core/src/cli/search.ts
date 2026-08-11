import { db } from "@lumen/db";

import { retrieve, type RetrievalStrategy } from "../retrieval/retriever";

/**
 * Command line entry point: `pnpm retrieve "how do I initialise the SDK?" [--strategy hybrid]`.
 *
 * Named `retrieve` rather than `search` because pnpm has a built-in `search` command that
 * would shadow it.
 *
 * Retrieval is the part of this system most worth looking at directly. Printing each
 * passage with its dense rank, keyword rank and rerank score makes it visible *why* a
 * passage came back — whether it was meaning, exact words, or both — which is far more
 * useful when tuning than an opaque ordered list.
 */
const STRATEGIES: RetrievalStrategy[] = ["dense", "hybrid", "reranked"];

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const query = args.filter((arg) => !arg.startsWith("--") && !isFlagValue(args, arg)).join(" ");

  if (query.length === 0) {
    console.error(
      'Usage: pnpm retrieve "your question" ' +
        "[--strategy dense|hybrid|reranked] [--limit 5] [--all]",
    );
    process.exitCode = 1;
    return;
  }

  const strategy = readOption(args, "--strategy");
  const limit = readOption(args, "--limit");

  if (strategy && !STRATEGIES.includes(strategy as RetrievalStrategy)) {
    console.error(`Unknown strategy "${strategy}". Expected one of: ${STRATEGIES.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  const result = await retrieve({
    query,
    strategy: strategy as RetrievalStrategy | undefined,
    limit: limit ? Number(limit) : undefined,
    // Showing the passages that failed the gate is the point of a debugging CLI: seeing
    // *what* was rejected and by how much is how the threshold gets tuned.
    includeBelowThreshold: args.includes("--all"),
  });

  console.warn("");
  console.warn(`Query      ${query}`);
  console.warn(`Strategy   ${result.strategy}`);
  console.warn(`Candidates ${result.candidateCount}`);
  console.warn(
    `Timing     embed ${result.timings.embedMs}ms · dense ${result.timings.denseMs}ms · ` +
      `bm25 ${result.timings.keywordMs}ms · rerank ${result.timings.rerankMs}ms · ` +
      `total ${result.timings.totalMs}ms`,
  );
  console.warn("");

  if (!result.confident) {
    console.warn(
      `NOT COVERED — best score ${result.topScore?.toFixed(3) ?? "n/a"} is below the ` +
        `confidence threshold. The API would refuse this question instead of answering it.`,
    );
    console.warn("");
  }

  if (result.passages.length === 0) {
    console.warn("No passages retrieved.");
    return;
  }

  result.passages.forEach((passage, index) => {
    const provenance = [
      passage.denseRank !== null ? `dense #${passage.denseRank}` : null,
      passage.keywordRank !== null ? `bm25 #${passage.keywordRank}` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(", ");

    console.warn(
      `${index + 1}. [${passage.score.toFixed(3)}] ${passage.sourcePath}` +
        `${passage.status === "DEPRECATED" ? "  (DEPRECATED)" : ""}`,
    );
    console.warn(`   ${passage.title}${passage.heading ? ` — ${passage.heading}` : ""}`);
    console.warn(`   found by: ${provenance || "fusion only"}`);
    console.warn(`   ${preview(passage.content)}`);
    console.warn("");
  });
}

function readOption(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

/** True when this argument is the value of a preceding `--flag`, not part of the question. */
function isFlagValue(args: string[], arg: string): boolean {
  const index = args.indexOf(arg);
  return index > 0 && (args[index - 1]?.startsWith("--") ?? false);
}

function preview(content: string): string {
  const collapsed = content.replace(/\s+/g, " ").trim();
  return collapsed.length > 160 ? `${collapsed.slice(0, 160)}...` : collapsed;
}

main()
  .catch((error: unknown) => {
    console.error("Search failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => {
    void db.$disconnect();
  });
