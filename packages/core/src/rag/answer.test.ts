import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { RetrievedPassage } from "../retrieval/retriever";
import { extractCitations } from "./answer";

function passage(sourcePath: string): RetrievedPassage {
  return {
    chunkId: sourcePath,
    documentId: sourcePath,
    sourcePath,
    title: sourcePath,
    docType: "REFERENCE",
    status: "CURRENT",
    supersededBy: null,
    client: null,
    period: null,
    heading: null,
    ordinal: 0,
    content: "",
    score: 1,
    denseRank: 1,
    keywordRank: null,
    rerankScore: 1,
  };
}

const passages = [passage("one.md"), passage("two.md"), passage("three.md")];

/**
 * Citations are derived from what the model wrote, not from what retrieval returned. These
 * tests pin that distinction, because the failure it prevents — attaching an answer to
 * documents it never used — is the exact dishonesty this system exists to avoid.
 */
describe("extractCitations", () => {
  it("returns only the passages the answer actually cited", () => {
    const citations = extractCitations("The limit is 5 MB [1]. It ships inline [3].", passages);

    assert.deepEqual(
      citations.map((citation) => citation.index),
      [1, 3],
    );
    assert.equal(citations[1]?.passage.sourcePath, "three.md");
  });

  it("returns nothing when the answer cites nothing", () => {
    assert.deepEqual(extractCitations("The corpus does not cover this.", passages), []);
  });

  it("counts a repeated marker once", () => {
    const citations = extractCitations("First [1]. Second [1]. Third [1].", passages);
    assert.equal(citations.length, 1);
  });

  it("drops a marker pointing past the passages that were offered", () => {
    // A model that invents [9] must not produce a citation, and must not crash the request.
    assert.deepEqual(extractCitations("As stated [9].", passages), []);
  });

  it("ignores a zero marker", () => {
    assert.deepEqual(extractCitations("See [0].", passages), []);
  });

  it("sorts citations by number regardless of the order they appear in", () => {
    const citations = extractCitations("Later [3], earlier [1].", passages);

    assert.deepEqual(
      citations.map((citation) => citation.index),
      [1, 3],
    );
  });

  it("handles adjacent markers", () => {
    const citations = extractCitations("Both agree [1][2].", passages);

    assert.deepEqual(
      citations.map((citation) => citation.index),
      [1, 2],
    );
  });

  it("returns nothing when there are no passages to cite", () => {
    assert.deepEqual(extractCitations("Something [1].", []), []);
  });
});
