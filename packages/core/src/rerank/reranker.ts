/**
 * The reranking boundary.
 *
 * Same reasoning as EmbeddingProvider: retrieval depends on this interface, not on a
 * particular cross-encoder, so replacing the local MiniLM with Cohere Rerank or a hosted
 * endpoint is one new implementation and one environment variable.
 */
export interface RerankCandidate {
  id: string;
  text: string;
}

export interface RerankScore {
  id: string;
  /** Relevance in 0–1, comparable across queries, so it can drive a confidence gate. */
  score: number;
}

export interface Reranker {
  /** Recorded alongside results so it is clear which model produced a ranking. */
  readonly name: string;

  /**
   * Scores each candidate against the query, best first.
   *
   * Unlike embedding similarity — which compares two vectors computed in ignorance of each
   * other — a cross-encoder reads the question and the passage together, so it can tell
   * that a passage mentions the right client but answers the wrong question. That accuracy
   * costs a full model pass per candidate, which is why only the top of the fused list is
   * ever passed in.
   */
  rerank(query: string, candidates: RerankCandidate[]): Promise<RerankScore[]>;
}
