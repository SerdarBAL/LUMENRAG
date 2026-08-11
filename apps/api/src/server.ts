import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import type { HealthResponse } from "@lumen/shared";
import Fastify, { type FastifyInstance } from "fastify";

import { env } from "./env";
import { registerAuth } from "./plugins/auth";
import { registerErrorHandler } from "./plugins/error-handler";
import { registerAuthRoutes } from "./routes/auth";
import { registerChatRoutes } from "./routes/chat";
import { registerDocumentRoutes } from "./routes/documents";
import { registerIngestRoutes } from "./routes/ingest";
import { registerSearchRoutes } from "./routes/search";
import { registerStatsRoutes } from "./routes/stats";

const startedAt = Date.now();

/**
 * Builds the Fastify instance without starting it.
 *
 * Keeping construction separate from listening means tests can build a server and fire
 * requests at it in memory, with no port and no cleanup.
 */
export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
      // The password is in the login body and the session token is in the cookie header.
      // Neither should ever reach a log file, on any level, in any environment.
      redact: ["req.headers.cookie", "req.headers.authorization", "body.password"],
    },
    // Ingestion runs inline on the request thread and a forced rebuild of the whole corpus
    // takes minutes, so the default 30-second timeout would cut it off mid-run.
    requestTimeout: 10 * 60 * 1000,
  });

  registerErrorHandler(app);

  await app.register(cors, {
    origin: env.WEB_ORIGIN,
    // Without this the browser will not send the session cookie cross-origin, and the API
    // sees every request as anonymous.
    credentials: true,
  });

  await app.register(cookie);

  await app.register(rateLimit, {
    // A generous default for ordinary traffic; the endpoints that deserve stricter limits
    // set their own in their route config.
    max: 120,
    timeWindow: "1 minute",
  });

  await app.register(registerAuth);

  app.get("/health", (): HealthResponse => {
    return {
      status: "ok",
      service: "@lumen/api",
      version: "0.1.0",
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    };
  });

  await app.register(registerAuthRoutes);
  await app.register(registerSearchRoutes);
  await app.register(registerChatRoutes);
  await app.register(registerDocumentRoutes);
  await app.register(registerIngestRoutes);
  await app.register(registerStatsRoutes);

  return app;
}
