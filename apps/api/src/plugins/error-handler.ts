import type { ApiError } from "@lumen/shared";
import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";

import { env } from "../env";
import { HttpError } from "../errors";

/**
 * One place where every failure becomes an ApiError.
 *
 * The frontend then has exactly one error shape to handle: `error.code` decides the
 * behaviour (redirect on UNAUTHORIZED, retry on RATE_LIMITED) and `error.message` is safe
 * to display. Without this, each route invents its own error body and the client accretes
 * a special case per endpoint.
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      request.log.info({ code: error.code, path: request.url }, error.message);
      return reply
        .status(error.statusCode)
        .send(envelope(error.code, error.message, error.details));
    }

    // A body that failed validation. Reported field by field so a form can mark the
    // offending input rather than showing one generic message.
    if (error instanceof ZodError) {
      return reply
        .status(400)
        .send(envelope("BAD_REQUEST", "Some fields need attention.", fieldErrors(error)));
    }

    const failure = describe(error);

    // Fastify's own rate limiter throws with this status.
    if (failure.statusCode === 429) {
      return reply
        .status(429)
        .send(envelope("RATE_LIMITED", "Too many requests. Wait a moment and try again."));
    }

    if (failure.statusCode === 400 && failure.code === "FST_ERR_CTP_EMPTY_JSON_BODY") {
      return reply.status(400).send(envelope("BAD_REQUEST", "A JSON body is required."));
    }

    // Anything reaching here is unplanned. Log it in full, but tell the client nothing:
    // stack traces and driver messages are exactly what an attacker wants to read back.
    request.log.error({ err: error, path: request.url }, "unhandled error");

    return reply
      .status(500)
      .send(
        envelope(
          "INTERNAL_ERROR",
          env.NODE_ENV === "development" ? failure.message : "Something went wrong on our side.",
        ),
      );
  });

  app.setNotFoundHandler((request, reply) => {
    return reply
      .status(404)
      .send(envelope("NOT_FOUND", `No route for ${request.method} ${request.url}.`));
  });
}

function envelope(
  code: ApiError["error"]["code"],
  message: string,
  details?: Record<string, string>,
): ApiError {
  return { error: { code, message, ...(details ? { details } : {}) } };
}

/**
 * Reads the fields Fastify's own errors carry, without trusting that they are there.
 *
 * Anything can be thrown in JavaScript — a string, a number, an object from a library that
 * does not extend Error — so the handler narrows rather than assuming a shape.
 */
function describe(error: unknown): { statusCode?: number; code?: string; message: string } {
  if (typeof error !== "object" || error === null) return { message: String(error) };

  const candidate = error as { statusCode?: unknown; code?: unknown; message?: unknown };

  return {
    statusCode: typeof candidate.statusCode === "number" ? candidate.statusCode : undefined,
    code: typeof candidate.code === "string" ? candidate.code : undefined,
    message: typeof candidate.message === "string" ? candidate.message : "Unknown error",
  };
}

/** Flattens a ZodError into `field -> first problem`, which is what a form can render. */
function fieldErrors(error: ZodError): Record<string, string> {
  const details: Record<string, string> = {};

  for (const issue of error.issues) {
    const field = issue.path.join(".") || "body";
    details[field] ??= issue.message;
  }

  return details;
}
