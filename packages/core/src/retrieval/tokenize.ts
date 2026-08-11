/**
 * The tokenizer BM25 scores against.
 *
 * Written for this corpus specifically. A naive `split(/\W+/)` would shred the identifiers
 * that keyword search exists to find: `lumen.track` would become "lumen" and "track", and
 * a question asking about `lumen.track` would match every document mentioning tracking.
 *
 * So identifiers are kept whole *and* their parts are indexed as well. A query for
 * `lumen.track` scores an exact hit on the identifier; a query for "track" still matches
 * the passage through the part. Both work, and the exact match scores higher because it
 * additionally hits the rarer full token.
 */
const TOKEN_PATTERN = /[a-z0-9]+(?:[._-][a-z0-9]+)*/g;

/** Splits a dotted or underscored identifier back into its words. */
const IDENTIFIER_SEPARATOR = /[._-]/;

export function tokenize(text: string): string[] {
  const tokens: string[] = [];

  for (const match of text.toLowerCase().matchAll(TOKEN_PATTERN)) {
    const token = match[0];
    tokens.push(token);

    if (IDENTIFIER_SEPARATOR.test(token)) {
      for (const part of token.split(IDENTIFIER_SEPARATOR)) {
        // Single characters carry no signal and only inflate document length.
        if (part.length > 1) tokens.push(part);
      }
    }
  }

  return tokens;
}
