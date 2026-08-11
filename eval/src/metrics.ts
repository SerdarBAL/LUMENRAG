/**
 * The two ranking measures, kept apart from the runner so they can be read on their own.
 *
 * Both take the retrieved source paths in rank order and the set that counts as correct.
 * A question can list more than one acceptable document, in which case the best rank wins —
 * "the March incident" is genuinely answered by either the postmortem or the sync note that
 * followed it, and scoring that as a miss would measure our taste rather than the system.
 */

/** Was an expected document retrieved at all, within the first k results? */
export function hitAt(retrieved: string[], expected: string[], k: number): boolean {
  return retrieved.slice(0, k).some((path) => expected.includes(path));
}

/**
 * Reciprocal rank: 1 for first place, 0.5 for second, 0 when it never appears.
 *
 * Averaged over the question set this becomes MRR. It is the more honest of the two
 * measures here, because hit@5 treats "first result" and "fifth result" as the same success
 * while the model only reliably reads the top of the context.
 */
export function reciprocalRank(retrieved: string[], expected: string[]): number {
  const rank = retrieved.findIndex((path) => expected.includes(path));
  return rank === -1 ? 0 : 1 / (rank + 1);
}

export function mean(values: number[]): number {
  return values.length === 0
    ? 0
    : values.reduce((total, value) => total + value, 0) / values.length;
}

/** Formats a 0–1 figure as a percentage with one decimal, so columns line up. */
export function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}
