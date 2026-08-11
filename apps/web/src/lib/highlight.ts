/**
 * Marks the question's own words inside a retrieved passage.
 *
 * This answers "why did this passage come back?" in the most direct way available: the
 * reader sees their own terms sitting in the source text. It deliberately mirrors how BM25
 * tokenizes on the server — identifiers like `lumen.track` are kept whole — so the
 * highlighting corresponds to something the retrieval engine actually did, rather than
 * being a cosmetic effect invented in the browser.
 */

/**
 * Words too common to carry meaning. Kept short on purpose: a long stop list starts
 * removing terms that matter in this corpus ("size", "set", "pass").
 */
const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "are",
  "but",
  "not",
  "you",
  "all",
  "can",
  "her",
  "was",
  "one",
  "our",
  "out",
  "his",
  "has",
  "how",
  "its",
  "who",
  "did",
  "yes",
  "what",
  "when",
  "where",
  "which",
  "with",
  "that",
  "this",
  "from",
  "have",
  "does",
  "were",
  "been",
  "into",
  "than",
  "then",
  "them",
  "they",
  "will",
  "would",
  "should",
  "could",
  "about",
  "there",
  "their",
  "your",
  "must",
  "every",
  "each",
  "some",
  "any",
  "also",
  "only",
  "just",
  "more",
  "most",
  "much",
  "many",
  "such",
  "very",
  "over",
  "under",
]);

const MIN_TERM_LENGTH = 3;

export interface HighlightSegment {
  text: string;
  match: boolean;
}

/** Splits `text` into alternating plain and matched segments, ready to render. */
export function highlightTerms(text: string, question: string): HighlightSegment[] {
  const terms = extractTerms(question);
  if (terms.length === 0) return [{ text, match: false }];

  // Longest first, so "localization" wins over "local" where both would match.
  const pattern = new RegExp(
    `(${terms
      .sort((a, b) => b.length - a.length)
      .map(escapeRegExp)
      .join("|")})`,
    "gi",
  );

  const segments: HighlightSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    if (start > lastIndex) segments.push({ text: text.slice(lastIndex, start), match: false });
    segments.push({ text: match[0], match: true });
    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) segments.push({ text: text.slice(lastIndex), match: false });
  return segments;
}

function extractTerms(question: string): string[] {
  const terms = new Set<string>();

  for (const match of question.toLowerCase().matchAll(/[a-z0-9]+(?:[._-][a-z0-9]+)*/g)) {
    const token = match[0];
    if (token.length >= MIN_TERM_LENGTH && !STOP_WORDS.has(token)) terms.add(token);
  }

  return [...terms];
}

/** The terms are user input, so they are escaped before becoming part of a pattern. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
