"use client";

import { useCallback, useRef, useState } from "react";

import { streamChat } from "@/lib/chat-stream";
import { Composer } from "./composer";
import { EmptyState } from "./empty-state";
import { TurnView } from "./turn-view";
import type { Turn } from "./types";

/**
 * The chat thread.
 *
 * Conversation state lives here and nowhere else. Each turn owns its own passages and
 * citations, so an answer stays verifiable after the next question is asked.
 *
 * There is no multi-turn memory: each question is answered from the corpus alone, never
 * from what was said earlier. That is a deliberate limit rather than an omission — a
 * follow-up like "and what about the other one?" would have to be resolved by the model
 * from conversation history, and any claim built that way is not grounded in a document.
 */
export function ChatView(): React.JSX.Element {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const updateTurn = useCallback((id: string, patch: Partial<Turn>): void => {
    setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)));
  }, []);

  const ask = useCallback(
    async (question: string): Promise<void> => {
      const trimmed = question.trim();
      if (trimmed.length < 2 || busy) return;

      const id = crypto.randomUUID();
      setTurns((current) => [
        ...current,
        {
          id,
          question: trimmed,
          status: "retrieving",
          passages: [],
          covered: false,
          answer: "",
          answered: false,
          citations: [],
        },
      ]);
      setDraft("");
      setBusy(true);

      // Bring the new question into view. Only here, on submit — scrolling on every token
      // would fight anyone reading a source card while the answer is still being written.
      requestAnimationFrame(() => {
        document.getElementById(`turn-${id}`)?.scrollIntoView({ behavior: "smooth" });
      });

      const controller = new AbortController();
      abort.current = controller;

      // Tokens arrive faster than React should re-render, so they are accumulated locally
      // and the state is updated per event rather than per character.
      let answer = "";

      try {
        for await (const event of streamChat(trimmed, controller.signal)) {
          switch (event.type) {
            case "sources":
              // Retrieval finished before generation started, so the passages can be shown
              // while the answer is still being written. The wait becomes visible progress.
              updateTurn(id, {
                passages: event.passages,
                covered: event.covered,
                status: "streaming",
              });
              break;

            case "token":
              answer += event.text;
              updateTurn(id, { answer });
              break;

            case "done":
              updateTurn(id, {
                answer: event.answer.length > 0 ? event.answer : answer,
                answered: event.answered,
                citations: event.citations,
                latencyMs: event.latencyMs,
                status: "done",
              });
              break;

            case "error":
              updateTurn(id, { status: "error", error: event.message });
              break;
          }
        }
      } catch (caught) {
        // Stopping is a choice, not a failure: the partial answer is kept and marked done
        // rather than replaced with an error the user caused on purpose.
        if (controller.signal.aborted) {
          updateTurn(id, { status: "done", answered: answer.length > 0 });
        } else {
          updateTurn(id, {
            status: "error",
            error: caught instanceof Error ? caught.message : "The answer could not be loaded.",
          });
        }
      } finally {
        abort.current = null;
        setBusy(false);
      }
    },
    [busy, updateTurn],
  );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 sm:px-6">
      <div className="flex-1">
        {turns.length === 0 ? (
          <EmptyState onPick={(question) => void ask(question)} />
        ) : (
          <div className="pb-4">
            {turns.map((turn) => (
              <TurnView key={turn.id} turn={turn} />
            ))}
          </div>
        )}
      </div>

      {/* The composer stays within reach as the thread grows. */}
      <div className="bg-canvas sticky bottom-0 py-4">
        <Composer
          value={draft}
          onChange={setDraft}
          onSubmit={() => void ask(draft)}
          onStop={() => abort.current?.abort()}
          busy={busy}
          disabled={false}
        />
      </div>
    </div>
  );
}
