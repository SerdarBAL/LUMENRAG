import { z } from "zod";

/**
 * Configuration for the retrieval engine.
 *
 * Parsed once and shared by every consumer (API, MCP server, ingestion CLI) so all three
 * are guaranteed to talk to the same Qdrant collection with the same embedding model. A
 * mismatch there would silently produce garbage results rather than an error.
 */
const ConfigSchema = z.object({
  QDRANT_URL: z.url().default("http://localhost:6333"),
  QDRANT_COLLECTION: z.string().min(1).default("lumen_chunks"),

  EMBEDDING_PROVIDER: z.enum(["local"]).default("local"),
  EMBEDDING_MODEL: z.string().min(1).default("Xenova/bge-base-en-v1.5"),

  RERANKER_MODEL: z.string().min(1).default("Xenova/ms-marco-MiniLM-L-6-v2"),

  /**
   * Rerank score below which the system refuses to answer rather than calling the LLM.
   * Exposed as a variable so the evaluation harness can sweep it without a code change.
   */
  RETRIEVAL_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.12),

  /**
   * Groq generates the answers. Optional so that ingestion, retrieval and the evaluation
   * harness all run without a key — only answer generation needs one, and it fails with a
   * readable message at that point rather than blocking startup.
   */
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().min(1).default("llama-3.3-70b-versatile"),

  CORPUS_PATH: z.string().min(1).default("./corpus"),

  /** Where Transformers.js caches downloaded model weights. */
  MODEL_CACHE_DIR: z.string().min(1).default("./.cache/models"),
});

export type CoreConfig = z.infer<typeof ConfigSchema>;

let cached: CoreConfig | undefined;

export function getConfig(): CoreConfig {
  if (cached) return cached;

  const parsed = ConfigSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid retrieval configuration:\n${issues}`);
  }

  cached = parsed.data;
  return cached;
}

/**
 * Dimensionality of the embedding vectors, which Qdrant needs when creating the
 * collection. bge-base produces 768 numbers per chunk.
 *
 * Changing the embedding model almost always changes this number, and a collection
 * created with the wrong size rejects every insert — so it is asserted at ingest time
 * rather than left to fail later.
 */
export const EMBEDDING_DIMENSIONS = 768;
