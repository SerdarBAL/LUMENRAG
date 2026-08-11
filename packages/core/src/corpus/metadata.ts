import { DocStatus, DocType } from "@lumen/db";

import type { CorpusFile } from "./reader";

export interface DocumentMetadata {
  title: string;
  docType: DocType;
  /** Client slug, e.g. "bubble-bakery". Null for documents not tied to one client. */
  client: string | null;
  /** Reporting period as YYYY-MM. Null for documents with no date in the filename. */
  period: string | null;
  status: DocStatus;
  /** Name of the document that replaces this one, when the text says so. */
  supersededBy: string | null;
}

/**
 * The corpus encodes document type in its folder structure, so the folder is the most
 * reliable signal available. Files at the root are general reference material.
 */
const FOLDER_TO_DOC_TYPE: Record<string, DocType> = {
  changelogs: DocType.CHANGELOG,
  "client-briefs": DocType.CLIENT_BRIEF,
  "delivery-reports": DocType.DELIVERY_REPORT,
  guides: DocType.GUIDE,
  "meeting-notes": DocType.MEETING_NOTE,
  postmortems: DocType.POSTMORTEM,
};

/** "2025-05-bubble-bakery.md" -> period "2025-05", slug "bubble-bakery". */
const DATED_FILENAME = /^(\d{4})-(\d{2})(?:-(\d{2}))?-(.+)$/;

/**
 * Phrases the corpus actually uses to mark a document as no longer current. Matched
 * against the opening of the document, where status is always declared, rather than the
 * whole text — a passing mention of the word "deprecated" further down should not retire
 * an otherwise current document.
 */
const DEPRECATION_PATTERNS = [
  /\bdeprecated\b/i,
  /\bsuperseded\b/i,
  /\bno longer (?:current|maintained|supported)\b/i,
  /\bretired\b/i,
];

/** Phrases that name the replacement, e.g. `See "Lumen SDK v3" for current guidance.` */
const SUPERSEDED_BY_PATTERNS = [
  /superseded by ["“]?([^".”\n]+)["”]?/i,
  /see ["“]([^"”\n]+)["”] for current/i,
  /use ["“]?([^".”\n]+)["”]? instead/i,
];

const STATUS_SCAN_CHARS = 400;

export function extractMetadata(file: CorpusFile): DocumentMetadata {
  const folder = file.relativePath.includes("/") ? file.relativePath.split("/")[0] : "";
  const filename = file.relativePath.split("/").pop() ?? file.relativePath;
  const slug = filename.replace(/\.md$/i, "");

  const docType = FOLDER_TO_DOC_TYPE[folder] ?? DocType.REFERENCE;
  const { client, period } = parseFilename(slug, docType);
  const opening = file.content.slice(0, STATUS_SCAN_CHARS);

  return {
    title: extractTitle(file.content, slug),
    docType,
    client,
    period,
    status: DEPRECATION_PATTERNS.some((pattern) => pattern.test(opening))
      ? DocStatus.DEPRECATED
      : DocStatus.CURRENT,
    supersededBy: extractSupersededBy(opening),
  };
}

/** The first `# ` heading is the document title; fall back to a readable form of the slug. */
function extractTitle(content: string, slug: string): string {
  const match = /^#\s+(.+)$/m.exec(content);
  if (match?.[1]) return match[1].trim();
  return slug.replace(/[-_]/g, " ");
}

function parseFilename(
  slug: string,
  docType: DocType,
): { client: string | null; period: string | null } {
  const dated = DATED_FILENAME.exec(slug);

  if (dated) {
    const [, year, month, , rest] = dated;
    const period = `${year}-${month}`;

    // Delivery reports are the only place where the trailing segment is a client. In
    // meeting notes and postmortems it is a topic ("production-sync", "analytics-leak"),
    // and treating that as a client name would pollute the metadata.
    const client = docType === DocType.DELIVERY_REPORT ? (rest ?? null) : null;
    return { client, period };
  }

  // Client briefs are named after the client itself, e.g. "orbit-golf.md".
  if (docType === DocType.CLIENT_BRIEF) {
    return { client: slug, period: null };
  }

  return { client: null, period: null };
}

function extractSupersededBy(opening: string): string | null {
  for (const pattern of SUPERSEDED_BY_PATTERNS) {
    const match = pattern.exec(opening);
    const captured = match?.[1]?.trim();
    if (captured) return captured;
  }
  return null;
}
