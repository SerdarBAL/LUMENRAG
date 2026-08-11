import { existsSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

/**
 * Finds the monorepo root by walking up from the current working directory looking for
 * pnpm-workspace.yaml.
 *
 * Without this, a relative path like CORPUS_PATH="./corpus" means something different
 * depending on which package the command was launched from: the ingestion CLI runs inside
 * packages/core, so "./corpus" would resolve to packages/core/corpus. Anchoring relative
 * paths to the repository root makes one setting work from anywhere.
 */
export function findWorkspaceRoot(startDir: string = process.cwd()): string {
  let current = resolve(startDir);

  for (;;) {
    if (existsSync(resolve(current, "pnpm-workspace.yaml"))) return current;

    const parent = dirname(current);
    // dirname of a filesystem root returns itself, which is how the walk terminates.
    if (parent === current) return resolve(startDir);
    current = parent;
  }
}

/** Resolves a possibly-relative path against the monorepo root. */
export function resolveFromWorkspaceRoot(path: string): string {
  return isAbsolute(path) ? path : resolve(findWorkspaceRoot(), path);
}
