import type { DocumentSummary, IngestionRunSummary, QueryLogEntry } from "@lumen/shared";

import { Badge } from "@/components/ui/badge";
import { relativeTime } from "./stat-tiles";

/**
 * The three tables the dashboard is mostly made of.
 *
 * All three scroll horizontally inside their own container rather than forcing the page to.
 * A table is the one element that genuinely cannot always fit a phone, and a page that
 * scrolls sideways as a whole is worse than a table that does.
 */

const INDEX_STATE_TONE = {
  INDEXED: "success",
  PENDING: "warning",
  FAILED: "danger",
  REMOVED: "neutral",
} as const;

export function DocumentsTable({
  documents,
  total,
}: {
  documents: DocumentSummary[];
  total: number;
}): React.JSX.Element {
  return (
    <section className="border-border bg-surface rounded-lg border">
      <header className="border-border flex items-baseline justify-between border-b px-4 py-3">
        <h2 className="text-sm font-medium">Documents</h2>
        <p className="text-muted font-mono text-xs">
          {documents.length} of {total}
        </p>
      </header>

      {documents.length === 0 ? (
        <p className="text-muted px-4 py-6 text-sm">No documents match this filter.</p>
      ) : (
        // The corpus is 142 documents and will only grow. Left to its own height this table
        // buries the ingestion history and the query log under a page of rows, so it scrolls
        // inside itself and keeps its header in view while it does.
        <div className="max-h-[30rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface sticky top-0 z-10">
              <tr className="text-muted border-border border-b text-left text-xs">
                <Th>Path</Th>
                <Th>Type</Th>
                <Th>Status</Th>
                <Th className="text-right">Chunks</Th>
                <Th className="text-right">Size</Th>
                <Th>Indexed</Th>
              </tr>
            </thead>
            <tbody>
              {documents.map((document) => (
                <tr key={document.id} className="border-border/60 border-b last:border-0">
                  <Td>
                    <span className="font-mono text-xs">{document.sourcePath}</span>
                    <span className="text-muted block truncate text-xs">{document.title}</span>
                    {document.indexError && (
                      <span className="text-danger block text-xs">{document.indexError}</span>
                    )}
                  </Td>
                  <Td className="text-muted text-xs whitespace-nowrap">
                    {document.docType.toLowerCase().replace(/_/g, " ")}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={INDEX_STATE_TONE[document.indexState]}>
                        {document.indexState.toLowerCase()}
                      </Badge>
                      {document.status === "DEPRECATED" && (
                        <Badge tone="warning" className="max-w-[14rem] truncate">
                          deprecated
                          {document.supersededBy ? ` → ${document.supersededBy}` : ""}
                        </Badge>
                      )}
                    </div>
                  </Td>
                  <Td className="text-right font-mono text-xs tabular-nums">
                    {document.chunkCount}
                  </Td>
                  <Td className="text-muted text-right font-mono text-xs tabular-nums">
                    {formatBytes(document.byteSize)}
                  </Td>
                  <Td className="text-muted text-xs whitespace-nowrap">
                    {document.indexedAt ? relativeTime(document.indexedAt) : "never"}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const RUN_STATUS_TONE = {
  SUCCEEDED: "success",
  RUNNING: "accent",
  FAILED: "danger",
} as const;

export function RunsTable({ runs }: { runs: IngestionRunSummary[] }): React.JSX.Element {
  return (
    <section className="border-border bg-surface rounded-lg border">
      <header className="border-border border-b px-4 py-3">
        <h2 className="text-sm font-medium">Ingestion runs</h2>
        <p className="text-muted mt-0.5 text-xs">
          Every run is recorded, so it is always clear what was indexed and whether it worked.
        </p>
      </header>

      {runs.length === 0 ? (
        <p className="text-muted px-4 py-6 text-sm">Nothing indexed yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted border-border border-b text-left text-xs">
                <Th>Started</Th>
                <Th>Trigger</Th>
                <Th>Status</Th>
                <Th className="text-right">Scanned</Th>
                <Th className="text-right">Added</Th>
                <Th className="text-right">Updated</Th>
                <Th className="text-right">Unchanged</Th>
                <Th className="text-right">Chunks</Th>
                <Th className="text-right">Took</Th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id} className="border-border/60 border-b last:border-0">
                  <Td className="text-muted text-xs whitespace-nowrap">
                    {relativeTime(run.startedAt)}
                  </Td>
                  <Td className="text-muted text-xs">{run.trigger.toLowerCase()}</Td>
                  <Td>
                    <Badge tone={RUN_STATUS_TONE[run.status]}>{run.status.toLowerCase()}</Badge>
                    {run.error && <span className="text-danger block text-xs">{run.error}</span>}
                  </Td>
                  <Num>{run.filesScanned}</Num>
                  <Num>{run.documentsAdded}</Num>
                  <Num>{run.documentsUpdated}</Num>
                  {/* The skip count is the incremental pipeline showing its work: these are
                      the documents whose content hash was unchanged and cost nothing. */}
                  <Num>{run.documentsSkipped}</Num>
                  <Num>{run.chunksIndexed}</Num>
                  <Td className="text-muted text-right font-mono text-xs tabular-nums">
                    {run.finishedAt ? formatDuration(run.startedAt, run.finishedAt) : "—"}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function QueryLogTable({ queries }: { queries: QueryLogEntry[] }): React.JSX.Element {
  return (
    <section className="border-border bg-surface rounded-lg border">
      <header className="border-border border-b px-4 py-3">
        <h2 className="text-sm font-medium">Recent questions</h2>
        <p className="text-muted mt-0.5 text-xs">
          Including the ones the system refused, which is the more interesting half.
        </p>
      </header>

      {queries.length === 0 ? (
        <p className="text-muted px-4 py-6 text-sm">No questions asked yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted border-border border-b text-left text-xs">
                <Th>Question</Th>
                <Th>Result</Th>
                <Th className="text-right">Top score</Th>
                <Th className="text-right">Latency</Th>
                <Th>Asked</Th>
              </tr>
            </thead>
            <tbody>
              {queries.map((entry) => (
                <tr key={entry.id} className="border-border/60 border-b last:border-0">
                  <Td>
                    <span className="line-clamp-2">{entry.question}</span>
                    {entry.userEmail && (
                      <span className="text-muted block font-mono text-xs">{entry.userEmail}</span>
                    )}
                  </Td>
                  <Td>
                    {entry.answered ? (
                      <Badge tone="accent">answered</Badge>
                    ) : (
                      // Not a failure state, so not a failure colour.
                      <Badge tone="neutral">not covered</Badge>
                    )}
                  </Td>
                  <Td className="text-muted text-right font-mono text-xs tabular-nums">
                    {entry.topScore === null ? "—" : entry.topScore.toFixed(2)}
                  </Td>
                  <Td className="text-muted text-right font-mono text-xs tabular-nums">
                    {entry.latencyMs}ms
                  </Td>
                  <Td className="text-muted text-xs whitespace-nowrap">
                    {relativeTime(entry.createdAt)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Th({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return <th className={`px-4 py-2 font-medium ${className ?? ""}`}>{children}</th>;
}

function Td({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return <td className={`px-4 py-2 align-top ${className ?? ""}`}>{children}</td>;
}

function Num({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <Td className="text-right font-mono text-xs tabular-nums">{children}</Td>;
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`;
}

function formatDuration(startedAt: string, finishedAt: string): string {
  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}
