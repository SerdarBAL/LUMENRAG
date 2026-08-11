/**
 * The retrieval engine.
 *
 * Every piece of RAG logic lives here: chunking, embedding, keyword search, fusion,
 * reranking and answer generation. The API server, the MCP server and the ingestion CLI
 * all import from this package, so there is exactly one implementation of "search the
 * corpus" rather than three that drift apart.
 */

export { EMBEDDING_DIMENSIONS, getConfig, type CoreConfig } from "./config";

export { findWorkspaceRoot, resolveFromWorkspaceRoot } from "./paths";

export { readCorpus, type CorpusFile } from "./corpus/reader";
export { extractMetadata, type DocumentMetadata } from "./corpus/metadata";
export { chunkDocument, type Chunk } from "./chunking/chunker";

export { getEmbeddingProvider, LocalEmbeddingProvider, type EmbeddingProvider } from "./embedding";

export {
  countPoints,
  deletePointsByDocument,
  ensureCollection,
  getQdrantClient,
  searchVectors,
  upsertPoints,
  type ChunkPayload,
  type VectorPoint,
  type VectorSearchHit,
} from "./vector/qdrant";

export { runIngestion, type IngestionOptions, type IngestionSummary } from "./ingest/pipeline";

export { getReranker, CrossEncoderReranker, type Reranker } from "./rerank";

export { Bm25Index, type Bm25Document, type Bm25Hit } from "./retrieval/bm25";
export { reciprocalRankFusion, RRF_K } from "./retrieval/fusion";
export { invalidateKeywordIndex, searchKeywords } from "./retrieval/keyword-index";
export {
  answerQuestion,
  extractCitations,
  streamAnswer,
  type AnswerEvent,
  type AnswerOptions,
  type AnswerResult,
  type Citation,
} from "./rag/answer";
export { getAnswerGenerator, GroqAnswerGenerator, type AnswerGenerator } from "./rag/generator";
export { buildContext, NOT_COVERED_ANSWER, SYSTEM_PROMPT } from "./rag/prompt";

export {
  retrieve,
  type RetrievalOptions,
  type RetrievalResult,
  type RetrievalStrategy,
  type RetrievedPassage,
} from "./retrieval/retriever";
