import { EMBEDDING_DIMENSIONS, getConfig } from "../config";
import { LocalEmbeddingProvider } from "./local";
import type { EmbeddingProvider } from "./provider";

export type { EmbeddingProvider } from "./provider";
export { LocalEmbeddingProvider } from "./local";

let cached: EmbeddingProvider | undefined;

/**
 * Returns the configured embedding provider, loading the model at most once per process.
 *
 * Sharing one instance matters: each provider holds a loaded model in memory, so creating
 * them per request would re-download and re-initialise the weights on every call.
 */
export function getEmbeddingProvider(): EmbeddingProvider {
  if (cached) return cached;

  const config = getConfig();

  switch (config.EMBEDDING_PROVIDER) {
    case "local":
      cached = new LocalEmbeddingProvider(config.EMBEDDING_MODEL, EMBEDDING_DIMENSIONS);
      return cached;
  }
}
