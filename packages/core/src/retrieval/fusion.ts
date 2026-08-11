/**
 * Reciprocal Rank Fusion.
 *
 * Dense search returns cosine similarities, roughly 0.6–0.9 and bunched tightly together.
 * BM25 returns unbounded sums that depend on corpus statistics. Adding those two numbers
 * together is meaningless, and normalising them requires picking a scale factor that has
 * to be re-tuned whenever the corpus changes.
 *
 * RRF sidesteps the problem by throwing the scores away and keeping only the positions:
 * a document scores 1/(k + rank) in each list it appears in, summed across lists. A passage
 * both engines rank highly beats one that only a single engine loves, and no normalisation
 * constant ever needs tuning.
 */

/**
 * The rank-smoothing constant from the original paper.
 *
 * It controls how quickly the contribution decays down a list. At 60, the difference
 * between rank 1 and rank 2 is small — which is the intent, because neither engine's
 * ordering is trustworthy enough to treat a one-position gap as meaningful.
 */
export const RRF_K = 60;

/**
 * Fuses ranked lists of ids into one score per id.
 *
 * Each input list must already be sorted best-first; only the position matters.
 */
export function reciprocalRankFusion(lists: string[][], k: number = RRF_K): Map<string, number> {
  const fused = new Map<string, number>();

  for (const list of lists) {
    list.forEach((id, index) => {
      fused.set(id, (fused.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }

  return fused;
}
