import type { StatsResponse } from "@lumen/shared";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

/**
 * The four numbers worth reading first.
 *
 * These are headline figures, not charts. A single value over time would be a chart; a
 * single value now is a number, and drawing a sparkline under "351 chunks" would add
 * decoration without adding information.
 *
 * Each tile carries a second line that gives the number meaning — a count is rarely
 * interesting on its own, but "351 chunks, 351 vectors" tells an admin the two stores agree.
 */
export function StatTiles({ stats }: { stats: StatsResponse }): React.JSX.Element {
  const { corpus, queries, lastRun } = stats;

  // Postgres and Qdrant are separate stores kept in step by the ingestion pipeline. If they
  // disagree, that is the single most important thing on this page: search results will not
  // match the catalogue and no error will have been raised anywhere.
  const drift = corpus.vectors >= 0 && corpus.vectors !== corpus.chunks;

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Tile
        label="Documents"
        value={corpus.documents}
        detail={
          <>
            {corpus.indexed} indexed
            {corpus.failed > 0 && (
              <>
                {" · "}
                <span className="text-danger">{corpus.failed} failed</span>
              </>
            )}
            {corpus.deprecated > 0 && ` · ${corpus.deprecated} deprecated`}
          </>
        }
      />

      <Tile
        label="Chunks"
        value={corpus.chunks}
        detail={
          corpus.vectors < 0 ? (
            <span className="text-warning">Qdrant unreachable</span>
          ) : drift ? (
            <span className="text-danger">{corpus.vectors} vectors — out of step</span>
          ) : (
            `${corpus.vectors} vectors, in step`
          )
        }
      />

      <Tile
        label="Questions asked"
        value={queries.total}
        detail={
          queries.total === 0 ? (
            "none yet"
          ) : (
            <>
              {queries.answered} answered · {queries.refused} not covered
            </>
          )
        }
      />

      <Tile
        label="Average latency"
        value={queries.averageLatencyMs}
        unit="ms"
        detail={lastRun ? `last index ${relativeTime(lastRun.startedAt)}` : "never indexed"}
      />
    </div>
  );
}

function Tile({
  label,
  value,
  unit,
  detail,
}: {
  label: string;
  value: number;
  unit?: string;
  detail: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="border-border bg-surface rounded-lg border p-4">
      <p className="text-muted text-xs font-medium tracking-wide uppercase">{label}</p>
      <p className="mt-1.5 font-mono text-2xl tabular-nums">
        {value.toLocaleString("en-US")}
        {unit && <span className="text-muted ml-0.5 text-base">{unit}</span>}
      </p>
      <p className="text-muted mt-1 text-xs">{detail}</p>
    </div>
  );
}

/**
 * How often the system says "not covered".
 *
 * Deliberately not drawn in red. A refusal is this system working correctly, and colouring
 * it as a failure would train an admin to treat the honest answer as a bug to be fixed. The
 * number worth watching is the trend, not the value.
 */
export function AnswerRatio({ queries }: { queries: StatsResponse["queries"] }): React.JSX.Element {
  if (queries.total === 0) {
    return (
      <div className="border-border bg-surface rounded-lg border p-4">
        <h2 className="text-sm font-medium">Answered and refused</h2>
        <p className="text-muted mt-2 text-sm">No questions asked yet.</p>
      </div>
    );
  }

  const answeredShare = (queries.answered / queries.total) * 100;

  return (
    <div className="border-border bg-surface rounded-lg border p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium">Answered and refused</h2>
        <Badge tone="neutral">{answeredShare.toFixed(0)}% answered</Badge>
      </div>

      {/* Two parts of a whole: one bar, not a pie. The 2px gap keeps the segments from
          reading as a single shape. */}
      <div className="mt-3 flex h-2 gap-0.5 overflow-hidden">
        <span
          className="bg-accent rounded-l-sm"
          style={{ width: `${answeredShare}%` }}
          aria-hidden
        />
        <span className="bg-muted/40 flex-1 rounded-r-sm" aria-hidden />
      </div>

      <dl className="mt-3 flex gap-6 text-sm">
        <div className="flex items-center gap-2">
          <span className="bg-accent h-2 w-2 rounded-full" aria-hidden />
          <dt className="text-muted">Answered</dt>
          <dd className="font-mono tabular-nums">{queries.answered}</dd>
        </div>
        <div className="flex items-center gap-2">
          <span className="bg-muted/40 h-2 w-2 rounded-full" aria-hidden />
          <dt className="text-muted">Not covered</dt>
          <dd className="font-mono tabular-nums">{queries.refused}</dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * The corpus by document type.
 *
 * One hue, not seven. The category names sit directly on each row, so colour is carrying no
 * information here — giving each type its own hue would be decoration that a reader has to
 * decode against a legend for no gain.
 */
export function DocTypeBars({
  byDocType,
}: {
  byDocType: StatsResponse["corpus"]["byDocType"];
}): React.JSX.Element {
  const sorted = [...byDocType].sort((a, b) => b.count - a.count);
  const max = Math.max(1, ...sorted.map((entry) => entry.count));

  return (
    <div className="border-border bg-surface rounded-lg border p-4">
      <h2 className="text-sm font-medium">Documents by type</h2>

      <dl className="mt-3 flex flex-col gap-2">
        {sorted.map((entry) => (
          <div key={entry.docType} className="grid grid-cols-[9rem_1fr_2.5rem] items-center gap-3">
            <dt className="text-muted truncate text-xs">{humanise(entry.docType)}</dt>
            <dd className="bg-canvas h-2 overflow-hidden rounded-sm">
              <span
                className={cn("bg-accent block h-full rounded-sm")}
                style={{ width: `${(entry.count / max) * 100}%` }}
              />
            </dd>
            <dd className="text-right font-mono text-xs tabular-nums">{entry.count}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function humanise(docType: string): string {
  const lower = docType.toLowerCase().replace(/_/g, " ");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Short relative time. Exact timestamps live in the run history below. */
export function relativeTime(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
