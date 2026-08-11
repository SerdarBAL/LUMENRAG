"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";

/**
 * The question input.
 *
 * A textarea rather than a single-line input, because the questions this system answers
 * well are specific ones — "what caused the March 2026 AppLovin rejections and what was
 * fixed" — and a field that visibly cannot hold a sentence encourages people to type three
 * words instead.
 */
export interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  busy: boolean;
  disabled: boolean;
}

const MAX_HEIGHT = 160;

export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  busy,
  disabled,
}: ComposerProps): React.JSX.Element {
  const textarea = useRef<HTMLTextAreaElement>(null);

  // Grow with the content up to a limit, then scroll. Reset to `auto` first, otherwise the
  // box can only ever get taller.
  useEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    // Enter sends, Shift+Enter breaks the line — the convention every chat interface uses,
    // so it needs no explaining.
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!busy && value.trim().length > 1) onSubmit();
    }
  }

  return (
    <div className="border-border bg-surface focus-within:border-accent/60 rounded-xl border p-2 shadow-sm transition">
      <label htmlFor="question" className="sr-only">
        Your question
      </label>
      <textarea
        id="question"
        ref={textarea}
        rows={1}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Ask about the corpus — SDK usage, network specs, a delivery report…"
        maxLength={500}
        className="text-ink placeholder:text-muted max-h-40 w-full resize-none bg-transparent px-2 py-1.5 text-[0.9375rem] focus:outline-none"
      />

      <div className="flex items-center justify-between gap-3 px-2 pt-1">
        <p className="text-muted text-xs">
          {busy ? "Answering…" : "Enter to send · Shift+Enter for a new line"}
        </p>

        {busy ? (
          <Button variant="secondary" size="sm" onClick={onStop}>
            Stop
          </Button>
        ) : (
          <Button size="sm" onClick={onSubmit} disabled={disabled || value.trim().length < 2}>
            Ask
          </Button>
        )}
      </div>
    </div>
  );
}
