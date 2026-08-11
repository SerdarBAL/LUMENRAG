import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Bm25Index } from "./bm25";
import { tokenize } from "./tokenize";

/**
 * BM25 is written by hand in this repository, so it is the one ranking function whose
 * behaviour has to be demonstrable rather than assumed. These tests pin the properties the
 * retrieval design actually relies on — not the exact scores, which are free to change.
 */
describe("tokenize", () => {
  it("keeps a dotted identifier whole and also emits its parts", () => {
    const tokens = tokenize("lumen.track");

    // Whole, so a query for the identifier matches exactly; parts, so "track" matches too.
    assert.ok(tokens.includes("lumen.track"));
    assert.ok(tokens.includes("lumen"));
    assert.ok(tokens.includes("track"));
  });

  it("lowercases and drops punctuation", () => {
    assert.deepEqual(tokenize("AppLovin, 5 MB!"), ["applovin", "5", "mb"]);
  });

  it("returns nothing for text with no word characters", () => {
    assert.deepEqual(tokenize("--- ??? ---"), []);
  });
});

describe("Bm25Index", () => {
  const documents = [
    { id: "sdk-v3", text: "Call LumenSDK.init(config) before any game code runs." },
    { id: "sdk-v2", text: "In v2 a playable calls lumen.start(config) and lumen.track(name)." },
    { id: "applovin", text: "AppLovin playables ship as a single HTML file under 5 MB." },
    { id: "localization", text: "Every playable ships with English, Spanish and Korean." },
  ];

  it("ranks the document containing an exact identifier first", () => {
    const index = new Bm25Index(documents);
    const [best] = index.search("lumen.track", 5);

    // This is the case dense retrieval is weakest at, and the whole reason BM25 is here.
    assert.equal(best?.id, "sdk-v2");
  });

  it("returns nothing when no query term appears in the corpus", () => {
    const index = new Bm25Index(documents);
    assert.deepEqual(index.search("vacation policy salary", 5), []);
  });

  it("respects the limit", () => {
    const index = new Bm25Index(documents);
    assert.equal(index.search("playable", 2).length, 2);
  });

  it("orders results by descending score", () => {
    const index = new Bm25Index(documents);
    const scores = index.search("playable ships", 5).map((hit) => hit.score);

    for (let i = 1; i < scores.length; i += 1) {
      assert.ok((scores[i - 1] ?? 0) >= (scores[i] ?? 0), "scores must not increase");
    }
  });

  it("never scores a term negatively when it appears in every document", () => {
    // The `1 +` guard in the IDF exists for this: without it a term common to the whole
    // corpus scores below zero and penalises the documents that contain it. In this corpus
    // ninety delivery reports share most of their vocabulary, so it matters.
    const everywhere = [
      { id: "a", text: "delivery report qa findings" },
      { id: "b", text: "delivery report qa findings" },
      { id: "c", text: "delivery report qa findings" },
    ];

    for (const hit of new Bm25Index(everywhere).search("delivery report", 5)) {
      assert.ok(hit.score > 0, `expected a positive score, got ${hit.score}`);
    }
  });

  it("prefers the shorter document when term frequency is equal", () => {
    // Length normalisation: a term in a short document is stronger evidence than the same
    // term buried in a long one.
    const index = new Bm25Index([
      { id: "short", text: "korean fallback" },
      { id: "long", text: `korean fallback ${"filler words here ".repeat(40)}` },
    ]);

    assert.equal(index.search("korean fallback", 2)[0]?.id, "short");
  });

  it("reports an empty corpus rather than throwing", () => {
    const index = new Bm25Index([]);
    assert.equal(index.size, 0);
    assert.deepEqual(index.search("anything", 5), []);
  });
});
