import cors from "@fastify/cors";
import type { HealthResponse } from "@lumen/shared";
import Fastify, { type FastifyInstance } from "fastify";

import { env } from "./env";

const startedAt = Date.now();

/**
 * Builds the Fastify instance without starting it.
 *
 * Keeping construction separate from listening means tests can build a server and fire
 * requests at it in memory, with no port and no cleanup.
 */
export function buildServer(): FastifyInstance {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
    },
  });

  app.register(cors, {
    origin: env.WEB_ORIGIN,
    credentials: true,
  });

  app.get("/health", (): HealthResponse => {
    return {
      status: "ok",
      service: "@lumen/api",
      version: "0.1.0",
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    };
  });

  return app;
}
