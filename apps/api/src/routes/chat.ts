import { streamAnswer } from "@lumen/core";
import {
  ChatRequestSchema,
  type ChatResponse,
  type ChatStreamEvent,
  type Citation,
  type Passage,
} from "@lumen/shared";
import type { FastifyInstance, FastifyReply } from "fastify";

import { toCitation, toPassage } from "../mapping";

/**
 * Ask a question, get a grounded answer.
 *
 * Streams by default over server-sent events, because the first token arriving in under a
 * second is the difference between a system that feels alive and one that feels broken —
 * generation takes several seconds and there is no honest way to make that instant.
 *
 * A client that sends `Accept: application/json` gets the whole answer in one response
 * instead. That is what curl and the smoke tests use, and it keeps the endpoint usable
 * from anything that cannot consume a stream.
 */
export async function registerChatRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/api/chat",
    {
      onRequest: app.requireUser,
      // Tighter than search: every one of these calls the LLM.
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const { question } = ChatRequestSchema.parse(request.body);
      const userId = request.user?.id;

      const wantsJson = (request.headers.accept ?? "").includes("application/json");
      if (wantsJson) return collectAnswer(question, userId);

      return streamSse(question, userId, reply, app);
    },
  );
}

async function collectAnswer(question: string, userId: string | undefined): Promise<ChatResponse> {
  let passages: Passage[] = [];
  let citations: Citation[] = [];
  let answer = "";
  let answered = false;
  let topScore: number | null = null;
  let latencyMs = 0;

  for await (const event of streamAnswer({ question, userId })) {
    if (event.type === "done") {
      answer = event.answer;
      answered = event.answered;
      citations = event.citations.map(toCitation);
      passages = event.passages.map(toPassage);
      topScore = event.topScore;
      latencyMs = event.latencyMs;
    }
  }

  return { question, answer, answered, citations, passages, topScore, latencyMs };
}

async function streamSse(
  question: string,
  userId: string | undefined,
  reply: FastifyReply,
  app: FastifyInstance,
): Promise<void> {
  // Fastify must be told to stop managing this response before anything is written to the
  // raw socket, or it will try to send a second one.
  reply.hijack();

  // The headers CORS and friends already put on the reply are copied across by hand:
  // hijacking skips the hooks that would normally flush them, and without them the browser
  // rejects the whole stream as a cross-origin violation.
  for (const [name, value] of Object.entries(reply.getHeaders())) {
    if (value !== undefined) reply.raw.setHeader(name, value);
  }

  reply.raw.setHeader("content-type", "text/event-stream; charset=utf-8");
  reply.raw.setHeader("cache-control", "no-cache, no-transform");
  reply.raw.setHeader("connection", "keep-alive");
  // Tells nginx and similar not to buffer, which would defeat the point of streaming.
  reply.raw.setHeader("x-accel-buffering", "no");
  reply.raw.writeHead(200);

  const send = (event: ChatStreamEvent): void => {
    if (reply.raw.writableEnded) return;
    reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    for await (const event of streamAnswer({ question, userId })) {
      // The user navigated away or hit stop. Abandoning the loop stops the work rather
      // than writing tokens into a closed socket for another five seconds.
      if (reply.raw.destroyed) return;

      switch (event.type) {
        case "sources":
          send({
            type: "sources",
            passages: event.passages.map(toPassage),
            covered: event.covered,
          });
          break;
        case "token":
          send({ type: "token", text: event.text });
          break;
        case "done":
          send({
            type: "done",
            answer: event.answer,
            answered: event.answered,
            citations: event.citations.map(toCitation),
            latencyMs: event.latencyMs,
          });
          break;
      }
    }
  } catch (error) {
    // The status line went out as 200 long before this failed, so the error cannot travel
    // as an HTTP status. It goes down the stream instead, and the client renders it in the
    // message it was already showing.
    app.log.error({ err: error }, "chat stream failed");

    send({
      type: "error",
      message:
        error instanceof Error && error.message.includes("GROQ_API_KEY")
          ? "Answer generation is not configured on the server."
          : "The answer could not be completed. Please try again.",
    });
  } finally {
    if (!reply.raw.writableEnded) reply.raw.end();
  }
}
