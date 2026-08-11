"use client";

import type { Passage } from "@lumen/shared";

import { cn } from "@/lib/cn";
import { highlightTerms } from "@/lib/highlight";

/**
 * One retrieved passage.
 *
 * The number in the corner is the same number the answer cites, which is what makes the
 * link between claim and evidence something you can follow in either direction.
 *
 * Provenance is set in monospace throughout — paths, periods, scores. That is the
 * vernacular of this corpus rather than a stylistic tic: `2026-03-tidal-tycoon.md` reads as
 * an identifier, and setting it in the same face as the prose would invite reading it as
 * prose.
 */
export interface SourceCardProps {
  passage: Passage;
  number: number;
  question: string;
  active: boolean;
  /** True when the answer actually cited this passage. */
  cited: boolean;
  expanded: boolean;
  onHover: (index: number | null) => void;
  onToggle: (index: number) => void;
}

export function SourceCard({
  passage,
  number,
  question,
  active,
  cited,
  expanded,
  onHover,
  onToggle,
}: SourceCardProps): React.JSX.Element {
  const deprecated = passage.status === "DEPRECATED";
  // Roughly the point where a passage stops fitting in a clamped card. Below it the
  // control would toggle between two identical states.
  const clampable = passage.content.length > 320;

  return (
    <article
      id={`source-${number}`}
      onMouseEnter={() => onHover(number)}
      onMouseLeave={() => onHover(null)}
      className={cn(
        "border-border bg-surface scroll-mt-20 rounded-lg border p-3 transition",
        active ? "border-accent ring-accent/30 ring-2" : "hover:border-muted/40",
        // An uncited passage was retrieved but unused. Dimming it says so without hiding
        // it: what the system considered is as interesting as what it quoted.
        !cited && !active && "opacity-70",
      )}
    >
      <header className="flex items-start gap-2">
        <span
          className={cn(
            "mt-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded px-1",
            "font-mono text-xs",
            active ? "bg-accent text-accent-ink" : "bg-accent/12 text-accent",
          )}
        >
          {number}
        </span>

        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium">{passage.title}</h3>
          <p className="text-muted truncate font-mono text-xs" title={passage.sourcePath}>
            {passage.sourcePath}
          </p>
        </div>

        <ScoreBadge score={passage.score} />
      </header>

      {deprecated && (
        <p className="text-warning mt-2 text-xs">
          Deprecated
          {passage.supersededBy ? ` — replaced by ${passage.supersededBy}` : ""}
        </p>
      )}

      {passage.heading && <p className="text-muted mt-2 text-xs font-medium">{passage.heading}</p>}

      {/* Collapsed by default. Five full passages beside a three-paragraph answer turns the
          page into a wall of source text and buries the answer it is meant to support —
          the evidence should be one click away, not the loudest thing on screen. */}
      <p
        className={cn(
          "mt-1.5 text-sm leading-relaxed whitespace-pre-line",
          !expanded && clampable && "line-clamp-4",
        )}
      >
        {highlightTerms(passage.content, question).map((segment, index) =>
          segment.match ? (
            <mark key={index} className="bg-highlight text-ink rounded-[2px] px-0.5">
              {segment.text}
            </mark>
          ) : (
            <span key={index}>{segment.text}</span>
          ),
        )}
      </p>

      {clampable && (
        <button
          type="button"
          onClick={() => onToggle(number)}
          aria-expanded={expanded}
          className="text-accent focus-visible:ring-accent mt-1.5 rounded text-xs focus-visible:ring-2 focus-visible:outline-none"
        >
          {expanded ? "Show less" : "Show full passage"}
        </button>
      )}
    </article>
  );
}

/**
 * The rerank score, as a number and as a bar.
 *
 * Shown because it is the number the confidence gate acts on, so a reader can see how close
 * an answer came to being refused. The bar is there to make a column of scores comparable
 * at a glance; the digits are there because the bar alone is not a fact.
 */
function ScoreBadge({ score }: { score: number }): React.JSX.Element {
  return (
    <div className="flex w-12 shrink-0 flex-col items-end gap-1">
      <span className="text-muted font-mono text-xs tabular-nums">{score.toFixed(2)}</span>
      <span className="bg-border h-1 w-full overflow-hidden rounded-full">
        <span
          className="bg-accent block h-full rounded-full"
          style={{ width: `${Math.max(2, Math.min(100, score * 100))}%` }}
        />
      </span>
    </div>
  );
}
