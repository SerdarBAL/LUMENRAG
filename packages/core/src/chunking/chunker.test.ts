import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { DocumentMetadata } from "../corpus/metadata";
import { chunkDocument } from "./chunker";

const metadata: DocumentMetadata = {
  title: "Delivery Report: Bubble Bakery, 2025-05",
  docType: "DELIVERY_REPORT",
  client: "bubble-bakery",
  period: "2025-05",
  status: "CURRENT",
  supersededBy: null,
};

describe("chunkDocument", () => {
  it("leaves a small document whole", () => {
    // These documents are 500-1000 bytes. Splitting them would cut complete thoughts in
    // half for no gain, so anything that already fits stays in one piece.
    const chunks = chunkDocument("# Title\n\nOne short paragraph about the SDK.", metadata);

    assert.equal(chunks.length, 1);
    assert.ok(chunks[0]?.content.includes("One short paragraph"));
  });

  it("splits on headings and records each one", () => {
    const document = [
      "# Delivery Report",
      "",
      "## QA findings and fixes",
      "- ".concat("Cta contrast fell below 4.5:1 on the light background. ".repeat(6)),
      "",
      "## Observations",
      "- ".concat("Fail-to-retry conversion held above 80 percent everywhere. ".repeat(6)),
    ].join("\n");

    const chunks = chunkDocument(document, metadata);
    const headings = chunks.map((chunk) => chunk.heading);

    assert.ok(headings.includes("QA findings and fixes"));
    assert.ok(headings.includes("Observations"));
  });

  it("merges a section too small to stand on its own", () => {
    const document = [
      "# Delivery Report",
      "",
      "## QA findings",
      "- ".concat("A finding that is long enough to be its own chunk. ".repeat(8)),
      "",
      "## Sign-off",
      "Checklist attached.",
    ].join("\n");

    const chunks = chunkDocument(document, metadata);

    // "Sign-off" is two lines; alone it would be a near-meaningless chunk, so it joins its
    // neighbour and the heading is kept inline.
    assert.ok(!chunks.some((chunk) => chunk.heading === "Sign-off"));
    assert.ok(chunks.some((chunk) => chunk.content.includes("Checklist attached")));
  });

  it("strips the title from the body but keeps it in the embedding text", () => {
    const chunks = chunkDocument("# Delivery Report\n\nThe body.", metadata);

    assert.ok(!chunks[0]?.content.includes("# Delivery Report"));
    assert.ok(chunks[0]?.embeddingText.includes("Delivery Report: Bubble Bakery"));
  });

  it("prefixes provenance onto the embedding text and not onto the content", () => {
    // This is the fix for ninety near-identical delivery reports: the client and period are
    // only in the filename, so without them in the embedded text the vectors are almost
    // indistinguishable. The user still sees the passage, not the bookkeeping.
    const [chunk] = chunkDocument("# Delivery Report\n\nCta contrast fell below 4.5:1.", metadata);

    assert.ok(chunk?.embeddingText.includes("client: bubble-bakery"));
    assert.ok(chunk?.embeddingText.includes("period: 2025-05"));
    assert.ok(!chunk?.content.includes("client: bubble-bakery"));
  });

  it("marks a deprecated document in the embedding text", () => {
    const [chunk] = chunkDocument("# SDK v2\n\nUse lumen.start(config).", {
      ...metadata,
      title: "Lumen SDK v2",
      status: "DEPRECATED",
      client: null,
      period: null,
    });

    assert.ok(chunk?.embeddingText.includes("status: deprecated"));
  });

  it("still produces a chunk for a document that is nothing but a title", () => {
    // A document that vanished from the index entirely would be invisible to search with no
    // error anywhere to explain it.
    const chunks = chunkDocument("# Just a title", metadata);

    assert.equal(chunks.length, 1);
    assert.ok(chunks[0]?.content.length > 0);
  });

  it("numbers chunks in reading order", () => {
    const document = [
      "# Report",
      "",
      "## One",
      "A ".repeat(200),
      "",
      "## Two",
      "B ".repeat(200),
    ].join("\n");

    const ordinals = chunkDocument(document, metadata).map((chunk) => chunk.ordinal);
    assert.deepEqual(
      ordinals,
      [...ordinals].sort((a, b) => a - b),
    );
  });
});
