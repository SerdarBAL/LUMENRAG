/**
 * The embedding boundary.
 *
 * Everything downstream depends on this interface rather than on a specific model or
 * vendor, so swapping the local model for Ollama with bge-m3, or for a hosted API, means
 * writing one new implementation and changing one environment variable. Nothing in the
 * chunking, storage or retrieval code changes.
 */
export interface EmbeddingProvider {
  /** Human-readable identifier, recorded so it is clear which model built an index. */
  readonly name: string;
  /** Vector length this provider produces; must match the Qdrant collection. */
  readonly dimensions: number;

  /**
   * Embeds documents for storage.
   *
   * Separate from embedQuery because some models expect an instruction prefix on queries
   * but not on passages. Keeping the two apart means adopting such a model later does not
   * require finding every call site.
   */
  embedDocuments(texts: string[]): Promise<number[][]>;

  embedQuery(text: string): Promise<number[]>;
}
