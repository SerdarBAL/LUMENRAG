import { db } from "@lumen/db";

import { runIngestion } from "../ingest/pipeline";
import { countPoints } from "../vector/qdrant";

/**
 * Command line entry point: `pnpm ingest [--force] [--path ./some/corpus]`.
 *
 * Pointing this at a different corpus is a single flag (or the CORPUS_PATH variable),
 * which is what the case asks for when it says ingestion should be easy to aim at the
 * real dataset.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const pathIndex = args.indexOf("--path");
  const corpusPath = pathIndex >= 0 ? args[pathIndex + 1] : undefined;

  const summary = await runIngestion({
    trigger: "CLI",
    force,
    corpusPath,
    onProgress: (message) => console.warn(message),
  });

  const indexedVectors = await countPoints();

  console.warn("");
  console.warn("Ingestion complete");
  console.warn(`  run id           ${summary.runId}`);
  console.warn(`  files scanned    ${summary.filesScanned}`);
  console.warn(`  added            ${summary.added}`);
  console.warn(`  updated          ${summary.updated}`);
  console.warn(`  skipped          ${summary.skipped}`);
  console.warn(`  removed          ${summary.removed}`);
  console.warn(`  chunks indexed   ${summary.chunksIndexed}`);
  console.warn(`  vectors in store ${indexedVectors}`);
  console.warn(`  duration         ${(summary.durationMs / 1000).toFixed(1)}s`);

  if (summary.failures.length > 0) {
    console.error("");
    console.error(`${summary.failures.length} document(s) failed:`);
    for (const failure of summary.failures) {
      console.error(`  ${failure.sourcePath}: ${failure.error}`);
    }
    process.exitCode = 1;
  }
}

main()
  .catch((error: unknown) => {
    console.error("Ingestion failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => {
    void db.$disconnect();
  });
