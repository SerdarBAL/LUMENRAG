import type { ApiErrorCode } from "@lumen/shared";

/**
 * An error that carries the HTTP status and the code the client will see.
 *
 * Everything thrown deliberately in a route is one of these, so the error handler has a
 * single shape to translate and no route needs to touch `reply.status()` on the way out.
 * Anything else that escapes a route is a bug, and is reported as INTERNAL_ERROR without
 * leaking its message.
 */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: Record<string, string>,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const badRequest = (message: string, details?: Record<string, string>): HttpError =>
  new HttpError(400, "BAD_REQUEST", message, details);

export const unauthorized = (message = "Sign in to continue."): HttpError =>
  new HttpError(401, "UNAUTHORIZED", message);

export const forbidden = (message = "This action requires an admin account."): HttpError =>
  new HttpError(403, "FORBIDDEN", message);

export const notFound = (message = "Not found."): HttpError =>
  new HttpError(404, "NOT_FOUND", message);

export const upstreamError = (message: string): HttpError =>
  new HttpError(502, "UPSTREAM_ERROR", message);
