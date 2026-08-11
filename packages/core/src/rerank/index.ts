import { getConfig } from "../config";
import { CrossEncoderReranker } from "./cross-encoder";
import type { Reranker } from "./reranker";

export type { Reranker, RerankCandidate, RerankScore } from "./reranker";
export { CrossEncoderReranker } from "./cross-encoder";

let cached: Reranker | undefined;

/**
 * Returns the configured reranker, loading the model at most once per process.
 *
 * As with the embedding provider, the instance holds loaded weights in memory, so it must
 * be shared rather than constructed per request.
 */
export function getReranker(): Reranker {
  cached ??= new CrossEncoderReranker(getConfig().RERANKER_MODEL);
  return cached;
}
