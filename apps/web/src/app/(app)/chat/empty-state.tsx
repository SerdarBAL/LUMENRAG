"use client";

import { cn } from "@/lib/cn";

/**
 * What the page says before anyone has asked anything.
 *
 * An empty screen is an invitation to act, so these are real questions against the real
 * corpus rather than decoration. The last one is deliberately unanswerable: the honest
 * refusal is a feature of this system, and the fastest way to show that is to let someone
 * trigger it on purpose in one click.
 */
const EXAMPLES = [
  {
    question: "What is the maximum file size for an AppLovin playable, and how does it ship?",
    note: "A specific fact with a number",
  },
  {
    question: "How do I initialize the current Lumen SDK, and what happened to lumen.track?",
    note: "Two documents compete here — one is deprecated",
  },
  {
    question: "What caused the March 2026 AppLovin rejections and what was fixed?",
    note: "An incident, spread across a postmortem and a sync",
  },
  {
    question: "What is the vacation policy and how much do engineers get paid?",
    note: "Not in the corpus — this one should be refused",
  },
];

export function EmptyState({ onPick }: { onPick: (question: string) => void }): React.JSX.Element {
  return (
    <div className="flex flex-col gap-6 py-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Ask the corpus</h1>
        <p className="text-muted mt-1.5 max-w-prose text-sm">
          Answers are built only from indexed documents, and every claim is numbered back to the
          passage it came from. When nothing in the corpus answers a question, this says so instead
          of guessing.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="text-muted text-xs font-medium tracking-wide uppercase">Try one</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {EXAMPLES.map((example) => (
            <li key={example.question}>
              <button
                type="button"
                onClick={() => onPick(example.question)}
                className={cn(
                  "border-border bg-surface hover:border-accent/50 h-full w-full rounded-lg",
                  "border p-3 text-left transition",
                  "focus-visible:ring-accent focus-visible:ring-2 focus-visible:outline-none",
                )}
              >
                <span className="block text-sm">{example.question}</span>
                <span className="text-muted mt-1.5 block text-xs">{example.note}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
