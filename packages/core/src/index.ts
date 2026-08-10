/**
 * The retrieval engine.
 *
 * This package holds every piece of RAG logic: chunking, embedding, keyword search,
 * fusion, reranking and answer generation. The API server, the MCP server and the
 * ingestion CLI all import from here, so there is exactly one implementation of
 * "search the corpus" in the system rather than three that drift apart.
 *
 * Filled in during stage 3 (ingestion) and stage 4 (retrieval).
 */

export const CORE_PACKAGE = "@lumen/core" as const;
