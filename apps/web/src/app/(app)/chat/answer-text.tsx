"use client";

import { Fragment } from "react";

import { cn } from "@/lib/cn";

/**
 * The answer, with its citation markers turned into controls.
 *
 * A citation is the whole point of this system, so `[2]` is not left as literal text. It
 * becomes a button that lights up the source it refers to — the one interaction on this
 * page worth building properly, because it is what lets a reader check a claim instead of
 * trusting it.
 *
 * Formatting is handled here rather than with a markdown library. The model produces
 * paragraphs, short lists and inline code and nothing more exotic, and rendering those four
 * cases directly keeps the output as React elements. A markdown renderer would mean either
 * a dependency or `dangerouslySetInnerHTML`, and no answer built from retrieved text is
 * worth that.
 */
export interface AnswerTextProps {
  text: string;
  /** Citation numbers that map to a real source; anything else stays plain text. */
  validCitations: Set<number>;
  activeCitation: number | null;
  onCitationHover: (index: number | null) => void;
  onCitationClick: (index: number) => void;
  /** Draws the caret while tokens are still arriving. */
  streaming?: boolean;
}

export function AnswerText({
  text,
  validCitations,
  activeCitation,
  onCitationHover,
  onCitationClick,
  streaming = false,
}: AnswerTextProps): React.JSX.Element {
  const blocks = toBlocks(text);

  return (
    <div className="flex flex-col gap-3 text-[0.9375rem] leading-relaxed">
      {blocks.map((block, blockIndex) => {
        const isLast = blockIndex === blocks.length - 1;

        if (block.type === "list") {
          return (
            <ul key={blockIndex} className="flex list-disc flex-col gap-1.5 pl-5">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inline
                    text={item}
                    validCitations={validCitations}
                    activeCitation={activeCitation}
                    onCitationHover={onCitationHover}
                    onCitationClick={onCitationClick}
                  />
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={blockIndex}>
            <Inline
              text={block.text}
              validCitations={validCitations}
              activeCitation={activeCitation}
              onCitationHover={onCitationHover}
              onCitationClick={onCitationClick}
            />
            {streaming && isLast && (
              <span
                aria-hidden
                className="bg-accent ml-0.5 inline-block h-[1em] w-[2px] translate-y-[0.15em] motion-safe:animate-pulse"
              />
            )}
          </p>
        );
      })}
    </div>
  );
}

type Block = { type: "paragraph"; text: string } | { type: "list"; items: string[] };

function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let listItems: string[] = [];

  const flushList = (): void => {
    if (listItems.length > 0) {
      blocks.push({ type: "list", items: listItems });
      listItems = [];
    }
  };

  for (const chunk of text.split(/\n\s*\n/)) {
    const lines = chunk.split("\n");

    for (const line of lines) {
      const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
      if (bullet?.[1]) {
        listItems.push(bullet[1]);
        continue;
      }

      flushList();
      if (line.trim().length > 0) blocks.push({ type: "paragraph", text: line.trim() });
    }
  }

  flushList();
  return blocks.length > 0 ? blocks : [{ type: "paragraph", text }];
}

/** Splits a line into text, `code` spans and citation markers. */
function Inline({
  text,
  validCitations,
  activeCitation,
  onCitationHover,
  onCitationClick,
}: Omit<AnswerTextProps, "streaming">): React.JSX.Element {
  const parts = text.split(/(\[\d{1,2}\]|`[^`]+`)/g);

  return (
    <>
      {parts.map((part, index) => {
        const citation = /^\[(\d{1,2})\]$/.exec(part);
        if (citation?.[1]) {
          const number = Number(citation[1]);
          // A marker pointing at a source that does not exist is left as plain text rather
          // than rendered as a control that goes nowhere.
          if (!validCitations.has(number)) return <Fragment key={index}>{part}</Fragment>;

          return (
            <CitationMarker
              key={index}
              number={number}
              active={activeCitation === number}
              onHover={onCitationHover}
              onClick={onCitationClick}
            />
          );
        }

        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code
              key={index}
              className="bg-canvas border-border rounded border px-1 py-0.5 font-mono text-[0.85em]"
            >
              {part.slice(1, -1)}
            </code>
          );
        }

        return <Fragment key={index}>{part}</Fragment>;
      })}
    </>
  );
}

function CitationMarker({
  number,
  active,
  onHover,
  onClick,
}: {
  number: number;
  active: boolean;
  onHover: (index: number | null) => void;
  onClick: (index: number) => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      onMouseEnter={() => onHover(number)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(number)}
      onBlur={() => onHover(null)}
      onClick={() => onClick(number)}
      aria-label={`Show source ${number}`}
      className={cn(
        "mx-0.5 inline-flex h-[1.15em] min-w-[1.15em] translate-y-[-0.15em] items-center",
        "justify-center rounded-[0.25em] px-[0.3em] align-middle font-mono text-[0.7em]",
        "focus-visible:ring-accent transition focus-visible:ring-2 focus-visible:outline-none",
        active
          ? "bg-accent text-accent-ink"
          : "bg-accent/12 text-accent hover:bg-accent/25 border-accent/25 border",
      )}
    >
      {number}
    </button>
  );
}
