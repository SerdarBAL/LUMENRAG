// Side-effect import: the environment has to be loaded before anything reads config.
import "./env";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { db } from "@lumen/db";

import { registerTools } from "./tools";

/**
 * The corpus, exposed to any MCP client.
 *
 * The whole point of this server is that it is thin. Retrieval and answering come from
 * @lumen/core — the same functions the API and the chat page call — so a question asked
 * from Claude Desktop and the same question asked in the browser cannot return different
 * documents. If this file contained any ranking logic of its own, that guarantee would be
 * gone.
 *
 * The transport is stdio, which imposes one rule on everything downstream: **stdout belongs
 * to the protocol**. A stray `console.log` anywhere in the process corrupts the JSON-RPC
 * stream and the client disconnects with a parse error. That is why the codebase logs with
 * `console.warn` and `console.error`, which Node writes to stderr — including the
 * "Loading embedding model…" line that appears on the first search.
 */
async function main(): Promise<void> {
  const server = new McpServer(
    { name: "lumen-rag", version: "0.1.0" },
    {
      instructions:
        "Search Lumen's internal document corpus. Use search_documents to find passages " +
        "and quote them yourself; use answer_question for a written answer with citations. " +
        "Both report honestly when the corpus does not cover a question — treat that as the " +
        "answer rather than filling the gap from your own knowledge.",
    },
  );

  registerTools(server);

  await server.connect(new StdioServerTransport());

  // stderr, so it cannot end up inside the protocol stream.
  console.error("lumen-rag MCP server ready on stdio");
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void db.$disconnect().then(() => process.exit(0));
  });
}

main().catch((error: unknown) => {
  console.error("lumen-rag MCP server failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
