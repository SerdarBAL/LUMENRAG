import { tokenize } from "./tokenize";

/**
 * BM25, written out rather than imported.
 *
 * It is about sixty lines, it has no dependencies, and every ranking decision it makes can
 * be explained line by line — which matters more here than the throughput of a library
 * built for millions of documents. This corpus is a few hundred short chunks, so an
 * in-memory inverted index rebuilt on demand is comfortably the right shape.
 *
 * BM25 is what makes exact identifiers findable. Dense retrieval knows that "how do I start
 * the SDK" means initialisation, but it has no special regard for the literal string
 * `lumen.track`; BM25 has nothing but regard for it. The two are complementary, which is
 * the whole argument for hybrid search.
 */

/** Term-frequency saturation. Above this, repeating a word stops adding much. */
const K1 = 1.2;

/** How strongly to normalise by document length. 0.75 is the standard default. */
const B = 0.75;

export interface Bm25Document {
  id: string;
  text: string;
}

export interface Bm25Hit {
  id: string;
  score: number;
}

export class Bm25Index {
  /** term -> (document id -> how often the term occurs in that document) */
  private readonly postings = new Map<string, Map<string, number>>();
  private readonly documentLengths = new Map<string, number>();
  private averageLength = 0;

  constructor(documents: Bm25Document[]) {
    let totalLength = 0;

    for (const document of documents) {
      const tokens = tokenize(document.text);
      this.documentLengths.set(document.id, tokens.length);
      totalLength += tokens.length;

      for (const token of tokens) {
        let posting = this.postings.get(token);
        if (!posting) {
          posting = new Map<string, number>();
          this.postings.set(token, posting);
        }
        posting.set(document.id, (posting.get(document.id) ?? 0) + 1);
      }
    }

    this.averageLength = documents.length > 0 ? totalLength / documents.length : 0;
  }

  get size(): number {
    return this.documentLengths.size;
  }

  /**
   * Scores every document containing at least one query term and returns the best `limit`.
   *
   * Only documents that appear in a query term's posting list are touched, so the cost is
   * proportional to how many documents contain the query words rather than to the size of
   * the corpus.
   */
  search(query: string, limit: number): Bm25Hit[] {
    if (this.size === 0) return [];

    const scores = new Map<string, number>();

    for (const term of new Set(tokenize(query))) {
      const posting = this.postings.get(term);
      if (!posting) continue;

      const idf = this.inverseDocumentFrequency(posting.size);

      for (const [documentId, frequency] of posting) {
        const length = this.documentLengths.get(documentId) ?? 0;
        const normalisation = 1 - B + (B * length) / (this.averageLength || 1);
        const saturated = (frequency * (K1 + 1)) / (frequency + K1 * normalisation);

        scores.set(documentId, (scores.get(documentId) ?? 0) + idf * saturated);
      }
    }

    return [...scores.entries()]
      .map(([id, score]) => ({ id, score }))
      .sort((left, right) => right.score - left.score)
      .slice(0, limit);
  }

  /**
   * How much a term's presence tells us, given how many documents contain it.
   *
   * This is the probabilistic IDF with the usual `1 +` guard: without it, a term appearing
   * in more than half the corpus scores negative and actively penalises the documents that
   * contain it. In a corpus where ninety delivery reports all say "QA findings", that would
   * matter.
   */
  private inverseDocumentFrequency(documentFrequency: number): number {
    const total = this.size;
    return Math.log(1 + (total - documentFrequency + 0.5) / (documentFrequency + 0.5));
  }
}
