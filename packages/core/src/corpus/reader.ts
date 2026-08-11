import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";

/** A markdown file found in the corpus, with the hash used to detect changes. */
export interface CorpusFile {
  /** Path relative to the corpus root, always with forward slashes. */
  relativePath: string;
  absolutePath: string;
  content: string;
  /** SHA-256 of the file contents; unchanged hash means ingestion can skip the file. */
  contentHash: string;
  byteSize: number;
}

const MARKDOWN_EXTENSION = ".md";

/**
 * Recursively collects every markdown file under `root`.
 *
 * Reading the whole corpus into memory is fine here (roughly 100 KB) and keeps the
 * pipeline simple. A corpus large enough to matter would stream instead, which is the
 * obvious first change if this ever pointed at something bigger.
 */
export async function readCorpus(root: string): Promise<CorpusFile[]> {
  const rootStat = await stat(root).catch(() => null);
  if (!rootStat?.isDirectory()) {
    throw new Error(`Corpus path is not a directory: ${root}`);
  }

  const files: CorpusFile[] = [];
  await walk(root, root, files);

  // Stable ordering keeps ingestion logs and run counts reproducible between runs.
  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return files;
}

async function walk(root: string, dir: string, out: CorpusFile[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const absolutePath = join(dir, entry.name);

    if (entry.isDirectory()) {
      await walk(root, absolutePath, out);
      continue;
    }

    if (!entry.name.toLowerCase().endsWith(MARKDOWN_EXTENSION)) continue;

    const content = await readFile(absolutePath, "utf8");

    out.push({
      // Normalised to forward slashes so a path stored on Windows matches the same
      // document ingested on Linux.
      relativePath: relative(root, absolutePath).split(sep).join("/"),
      absolutePath,
      content,
      contentHash: createHash("sha256").update(content, "utf8").digest("hex"),
      byteSize: Buffer.byteLength(content, "utf8"),
    });
  }
}
