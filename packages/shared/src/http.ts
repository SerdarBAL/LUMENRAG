import { z } from "zod";

/**
 * Every failed API response uses this shape, so the frontend has exactly one error
 * format to handle rather than guessing per endpoint.
 */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.enum([
      "BAD_REQUEST",
      "UNAUTHORIZED",
      "FORBIDDEN",
      "NOT_FOUND",
      "RATE_LIMITED",
      "UPSTREAM_ERROR",
      "INTERNAL_ERROR",
    ]),
    message: z.string(),
    /** Field-level validation problems, keyed by field name. */
    details: z.record(z.string(), z.string()).optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
export type ApiErrorCode = ApiError["error"]["code"];

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  version: z.string(),
  uptimeSeconds: z.number(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
