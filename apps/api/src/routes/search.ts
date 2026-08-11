import { retrieve } from "@lumen/core";
import type { DocType } from "@lumen/db";
import { SearchRequestSchema, type SearchResponse } from "@lumen/shared";
import type { FastifyInstance } from "fastify";

import { toPassage } from "../mapping";

/**
 * Retrieval without generation.
 *
 * Separate from /api/chat because the two answer different needs: this one is for finding
 * the passage, the other for reading an answer. It is also the cheaper of the two — no LLM
 * call — so the UI can use it for exploration, and the eval harness can measure retrieval
 * in isolation.
 */
export async function registerSearchRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/api/search",
    {
      onRequest: app.requireUser,
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
    },
    async (request): Promise<SearchResponse> => {
      const { query, limit, docType } = SearchRequestSchema.parse(request.body);

      const result = await retrieve({
        query,
        limit,
        docType: docType as DocType | undefined,
      });

      return {
        query,
        passages: result.passages.map(toPassage),
        covered: result.confident,
        topScore: result.topScore,
        latencyMs: result.timings.totalMs,
      };
    },
  );
}
