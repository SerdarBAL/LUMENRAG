import type { DocumentMetadata } from "../corpus/metadata";

export interface Chunk {
  ordinal: number;
  /** The markdown heading this chunk came from, used as a citation label. */
  heading: string | null;
  /** The text shown to the user and scored by BM25 — no provenance prefix. */
  content: string;
  /**
   * What actually gets embedded: the content with a provenance header prepended. See
   * buildEmbeddingText for why the two differ.
   */
  embeddingText: string;
  tokenCount: number;
}

/**
 * Sizing, chosen for this corpus specifically.
 *
 * Documents here are 500–1000 bytes, which is already smaller than a conventional chunk.
 * Splitting them aggressively would cut complete thoughts in half and hurt retrieval, so
 * the chunker only splits when a section is genuinely large.
 */
const MAX_CHUNK_CHARS = 1200;
const MIN_CHUNK_CHARS = 200;

/**
 * Splits a document into chunks along its markdown structure.
 *
 * 1. Sections are delimited by `##` headings, because the author already grouped related
 *    ideas that way — it is free structure and better than an arbitrary character count.
 * 2. Sections shorter than MIN_CHUNK_CHARS are merged into the previous one, so a
 *    two-line "Sign-off" heading does not become its own near-meaningless chunk.
 * 3. A section longer than MAX_CHUNK_CHARS is split on paragraph boundaries.
 * 4. A document with no `##` headings stays whole if it fits.
 */
export function chunkDocument(content: string, metadata: DocumentMetadata): Chunk[] {
  const body = stripTitle(content);
  const sections = splitIntoSections(body);
  const merged = mergeSmallSections(sections);

  const chunks: Chunk[] = [];

  for (const section of merged) {
    for (const piece of splitLongSection(section.text)) {
      const trimmed = piece.trim();
      if (trimmed.length === 0) continue;

      chunks.push({
        ordinal: chunks.length,
        heading: section.heading,
        content: trimmed,
        embeddingText: buildEmbeddingText(trimmed, section.heading, metadata),
        tokenCount: estimateTokens(trimmed),
      });
    }
  }

  // A document that is nothing but a title still deserves one chunk, otherwise it becomes
  // invisible to search.
  if (chunks.length === 0) {
    const fallback = content.trim();
    chunks.push({
      ordinal: 0,
      heading: null,
      content: fallback,
      embeddingText: buildEmbeddingText(fallback, null, metadata),
      tokenCount: estimateTokens(fallback),
    });
  }

  return chunks;
}

/**
 * Builds the text that is actually embedded.
 *
 * This is the single most important line of the ingestion pipeline for this corpus. Around
 * ninety delivery reports share the same headings and the same vocabulary — "QA findings",
 * "CTA contrast", "fail-to-retry conversion". Embedded bare, their vectors are nearly
 * identical and a question about one client retrieves five others.
 *
 * Prefixing the title, client, period and type puts the distinguishing facts inside the
 * embedded text, so the vector encodes *which* report this is. The prefix is deliberately
 * not stored as chunk content: users should see the passage, not our bookkeeping.
 */
function buildEmbeddingText(
  content: string,
  heading: string | null,
  metadata: DocumentMetadata,
): string {
  const facts = [
    metadata.title,
    `type: ${metadata.docType.toLowerCase().replace(/_/g, " ")}`,
    metadata.client ? `client: ${metadata.client}` : null,
    metadata.period ? `period: ${metadata.period}` : null,
    metadata.status === "DEPRECATED" ? "status: deprecated" : null,
    heading,
  ].filter((part): part is string => part !== null);

  return `${facts.join(" | ")}\n\n${content}`;
}

interface Section {
  heading: string | null;
  text: string;
}

/** Removes the leading `# Title` line; it is carried in metadata and re-added by the prefix. */
function stripTitle(content: string): string {
  return content.replace(/^#\s+.+$/m, "").trim();
}

function splitIntoSections(body: string): Section[] {
  const lines = body.split(/\r?\n/);
  const sections: Section[] = [];
  let heading: string | null = null;
  let buffer: string[] = [];

  const flush = (): void => {
    const text = buffer.join("\n").trim();
    if (text.length > 0) sections.push({ heading, text });
    buffer = [];
  };

  for (const line of lines) {
    const match = /^#{2,}\s+(.+)$/.exec(line);
    if (match) {
      flush();
      heading = match[1]?.trim() ?? null;
      continue;
    }
    buffer.push(line);
  }
  flush();

  return sections;
}

function mergeSmallSections(sections: Section[]): Section[] {
  const merged: Section[] = [];

  for (const section of sections) {
    const previous = merged[merged.length - 1];

    if (previous && section.text.length < MIN_CHUNK_CHARS) {
      // Keep the heading inline so the merged text still says where it came from.
      previous.text = section.heading
        ? `${previous.text}\n\n${section.heading}\n${section.text}`
        : `${previous.text}\n\n${section.text}`;
      continue;
    }

    merged.push({ ...section });
  }

  return merged;
}

/** Splits on blank lines, packing paragraphs until the size limit is reached. */
function splitLongSection(text: string): string[] {
  if (text.length <= MAX_CHUNK_CHARS) return [text];

  const paragraphs = text.split(/\n\s*\n/);
  const pieces: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    if (current.length > 0 && current.length + paragraph.length > MAX_CHUNK_CHARS) {
      pieces.push(current);
      current = paragraph;
      continue;
    }
    current = current.length > 0 ? `${current}\n\n${paragraph}` : paragraph;
  }

  if (current.trim().length > 0) pieces.push(current);
  return pieces;
}

/**
 * Rough token estimate at roughly four characters per token.
 *
 * Only used to budget how much context is sent to the LLM, where being within ten percent
 * is fine. Loading a real tokenizer for this would add a dependency and startup cost for
 * no practical gain.
 */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
