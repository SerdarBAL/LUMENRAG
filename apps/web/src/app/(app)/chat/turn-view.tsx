"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";
import { AnswerText } from "./answer-text";
import { SourceCard } from "./source-card";
import type { Turn } from "./types";

/**
 * One question and everything that came back from it.
 *
 * Sources sit beside their own answer rather than in a single panel shared by the page.
 * Scrolling back to an earlier question then still shows the passages that answer was
 * built from — with a shared panel, history becomes unverifiable the moment a second
 * question is asked, which would undo the point of citing anything.
 */
export function TurnView({ turn }: { turn: Turn }): React.JSX.Element {
  // Which citation is lit. Shared by the answer and the source list, which is what makes
  // the link work in both directions.
  const [active, setActive] = useState<number | null>(null);
  const [showSources, setShowSources] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  function toggleExpanded(index: number): void {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  const citedNumbers = new Set(turn.citations.map((citation) => citation.index));
  const validCitations = new Set(turn.passages.map((_, index) => index + 1));

  /** Following a citation should land on the whole passage, not a clipped preview of it. */
  function revealSource(index: number): void {
    setShowSources(true);
    setActive(index);
    setExpanded((current) => new Set(current).add(index));
    // The element only exists once the mobile disclosure has opened, so the scroll waits a
    // frame for it.
    requestAnimationFrame(() => {
      document.getElementById(`source-${index}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
  }

  return (
    <article
      id={`turn-${turn.id}`}
      className="border-border scroll-mt-16 border-t py-6 first:border-t-0"
    >
      <h2 className="text-base font-medium text-balance">{turn.question}</h2>

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
        <div className="min-w-0">
          {turn.status === "retrieving" && <Retrieving />}

          {turn.status === "error" && (
            <p
              role="alert"
              className="border-danger/40 text-danger rounded-md border px-3 py-2 text-sm"
            >
              {turn.error}
            </p>
          )}

          {turn.answer.length > 0 && (
            <AnswerText
              text={turn.answer}
              validCitations={validCitations}
              activeCitation={active}
              onCitationHover={setActive}
              onCitationClick={revealSource}
              streaming={turn.status === "streaming"}
            />
          )}

          {turn.status === "done" && !turn.answered && <NotCovered />}

          {turn.status === "done" && turn.latencyMs !== undefined && (
            <p className="text-muted mt-4 font-mono text-xs">
              {turn.answered
                ? `${turn.citations.length} of ${turn.passages.length} passages cited · ${(turn.latencyMs / 1000).toFixed(1)}s`
                : `no passage cleared the threshold · ${(turn.latencyMs / 1000).toFixed(1)}s`}
            </p>
          )}
        </div>

        {turn.passages.length > 0 && (
          <aside className="min-w-0">
            {/* Below `lg` the sources fold away, because on a phone a wall of passages
                between two answers buries the thread. */}
            <button
              type="button"
              onClick={() => setShowSources((open) => !open)}
              aria-expanded={showSources}
              className="text-muted hover:text-ink flex w-full items-center justify-between gap-2 text-xs font-medium tracking-wide uppercase lg:pointer-events-none lg:cursor-default"
            >
              <span>
                Sources <span className="font-mono">({turn.passages.length})</span>
              </span>
              <span aria-hidden className="lg:hidden">
                {showSources ? "Hide" : "Show"}
              </span>
            </button>

            <div className={cn("mt-3 flex-col gap-2", showSources ? "flex" : "hidden lg:flex")}>
              {turn.passages.map((passage, index) => (
                <SourceCard
                  key={passage.chunkId}
                  passage={passage}
                  number={index + 1}
                  question={turn.question}
                  active={active === index + 1}
                  cited={citedNumbers.has(index + 1)}
                  expanded={expanded.has(index + 1)}
                  onHover={setActive}
                  onToggle={toggleExpanded}
                />
              ))}
            </div>
          </aside>
        )}
      </div>
    </article>
  );
}

/**
 * The gap between asking and the first token.
 *
 * It names what is happening — searching, then reading — because retrieval genuinely runs
 * before generation here, and saying so is more useful than a spinner that could mean
 * anything.
 */
function Retrieving(): React.JSX.Element {
  return (
    <p className="text-muted flex items-center gap-2 text-sm">
      <span
        aria-hidden
        className="border-muted/40 border-t-accent h-3.5 w-3.5 rounded-full border-2 motion-safe:animate-spin"
      />
      Searching the corpus…
    </p>
  );
}

/**
 * The refusal.
 *
 * Styled as information, not as a failure. Nothing went wrong when the corpus does not
 * cover a question — this is the system doing the single thing it promises — so it gets a
 * neutral border rather than the red one an error would earn.
 */
function NotCovered(): React.JSX.Element {
  return (
    <p className="border-border text-muted mt-3 rounded-md border border-dashed px-3 py-2 text-xs">
      No citations, on purpose. Nothing indexed answered this, so nothing is quoted.
    </p>
  );
}
