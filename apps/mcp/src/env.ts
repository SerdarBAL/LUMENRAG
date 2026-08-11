import { resolve } from "node:path";

import { findWorkspaceRoot } from "@lumen/core";
import { config } from "dotenv";

/**
 * Loads the repository's .env before anything reads configuration.
 *
 * The other two apps get their environment from `dotenv -e ../../.env` in a pnpm script,
 * but this server is launched by an MCP client — Claude Desktop, Claude Code — which spawns
 * the command directly, with a working directory we do not control. So it finds the
 * repository root from its own location on disk and loads the file itself.
 *
 * The walk starts at `import.meta.dirname`, not at the process working directory, because
 * this file is the only thing guaranteed to be inside the repository when a client starts
 * the server from somewhere else entirely.
 *
 * Imported for its side effect, before any module that calls `getConfig()`.
 */
config({
  path: resolve(findWorkspaceRoot(import.meta.dirname), ".env"),
  quiet: true,
});
