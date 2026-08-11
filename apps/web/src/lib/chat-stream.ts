import { ChatStreamEventSchema, type ChatStreamEvent } from "@lumen/shared";

import { API_URL } from "./api";

/**
 * Reads the answer stream.
 *
 * Server-sent events, but not `EventSource` — that can only issue GET requests, and the
 * question travels in a POST body. So this reads the response body directly and parses the
 * wire format, which is two newlines between events and a `data: ` prefix on each.
 *
 * Every event is validated with the same schema the API used to write it. A malformed
 * event is skipped rather than crashing the page mid-answer.
 */
export async function* streamChat(
  question: string,
  signal: AbortSignal,
): AsyncGenerator<ChatStreamEvent> {
  const response = await fetch(`${API_URL}/api/chat`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ question }),
    signal,
  });

  if (!response.ok || !response.body) {
    // Failures before the stream opens still arrive as an ordinary JSON error envelope,
    // because the status line has not been sent yet.
    const body: unknown = await response.json().catch(() => null);
    const message =
      typeof body === "object" && body !== null && "error" in body
        ? ((body as { error: { message?: string } }).error.message ?? "The request was rejected.")
        : `The API returned ${response.status}.`;
    throw new Error(message);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // A chunk can split an event in half, so only whole events are taken and the
      // remainder stays in the buffer for the next read.
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";

      for (const raw of events) {
        const parsed = parseEvent(raw);
        if (parsed) yield parsed;
      }
    }
  } finally {
    // Releasing the lock matters when the user stops a generation: without it the
    // connection stays half-open until the tab is closed.
    reader.releaseLock();
  }
}

function parseEvent(raw: string): ChatStreamEvent | null {
  const line = raw.split("\n").find((part) => part.startsWith("data: "));
  if (!line) return null;

  try {
    const parsed = ChatStreamEventSchema.safeParse(JSON.parse(line.slice(6)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
