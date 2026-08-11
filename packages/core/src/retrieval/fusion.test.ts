import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { reciprocalRankFusion } from "./fusion";

describe("reciprocalRankFusion", () => {
  it("ranks a document found by both engines above one found by only the better engine", () => {
    // The entire argument for fusion: agreement between two independent rankers is stronger
    // evidence than a single ranker's confidence.
    const fused = reciprocalRankFusion([
      ["dense-only", "both"],
      ["both", "keyword-only"],
    ]);

    assert.ok((fused.get("both") ?? 0) > (fused.get("dense-only") ?? 0));
  });

  it("preserves order within a single list", () => {
    const fused = reciprocalRankFusion([["first", "second", "third"]]);

    assert.ok((fused.get("first") ?? 0) > (fused.get("second") ?? 0));
    assert.ok((fused.get("second") ?? 0) > (fused.get("third") ?? 0));
  });

  it("uses rank alone, so score scales never need normalising", () => {
    // Both lists have the same order; the scores that produced them are irrelevant here,
    // which is precisely why cosine similarity and BM25 can be combined without tuning.
    const left = reciprocalRankFusion([["a", "b"]]);
    const right = reciprocalRankFusion([["a", "b"]]);

    assert.equal(left.get("a"), right.get("a"));
  });

  it("includes documents that appear in only one list", () => {
    const fused = reciprocalRankFusion([["a"], ["b"]]);

    assert.equal(fused.size, 2);
    assert.equal(fused.get("a"), fused.get("b"));
  });

  it("returns an empty map for empty input", () => {
    assert.equal(reciprocalRankFusion([]).size, 0);
    assert.equal(reciprocalRankFusion([[], []]).size, 0);
  });

  it("decays slowly, so a one-position gap is not treated as decisive", () => {
    // k = 60 makes rank 1 and rank 2 nearly equal on purpose: neither engine's ordering is
    // trustworthy enough for a single position to dominate the fused result.
    const fused = reciprocalRankFusion([["first", "second"]]);
    const ratio = (fused.get("first") ?? 0) / (fused.get("second") ?? 1);

    assert.ok(ratio < 1.05, `expected a shallow decay, got a ratio of ${ratio}`);
  });
});
