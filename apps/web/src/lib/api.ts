import { ApiErrorSchema, type ApiErrorCode } from "@lumen/shared";

/**
 * The single place the frontend talks to the API.
 *
 * Two things it guarantees. First, `credentials: "include"` on every call — without it the
 * browser silently omits the session cookie on a cross-origin request and the API sees an
 * anonymous user, which presents as a mystifying 401 while you are demonstrably signed in.
 * Second, every failure arrives as an ApiError, so callers handle one error type rather
 * than checking `response.ok` and guessing at the body.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiRequestError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: Record<string, string>,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit & { schema?: { parse: (value: unknown) => T } } = {},
): Promise<T> {
  const { schema, ...requestInit } = init;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...requestInit,
      credentials: "include",
      headers: {
        accept: "application/json",
        ...(requestInit.body ? { "content-type": "application/json" } : {}),
        ...requestInit.headers,
      },
    });
  } catch {
    // A network-level failure, which for a reviewer running this locally almost always
    // means the API process is not running. Say that instead of "Failed to fetch".
    throw new ApiRequestError(
      "UPSTREAM_ERROR",
      `Could not reach the API at ${API_URL}. Is it running? Start everything with \`pnpm dev\`.`,
    );
  }

  if (!response.ok) throw await toApiError(response);

  const body: unknown = await response.json();
  // Parsing the response against the same schema the API built it from turns a contract
  // drift into a clear error here rather than an undefined field three components deep.
  return schema ? schema.parse(body) : (body as T);
}

async function toApiError(response: Response): Promise<ApiRequestError> {
  const body: unknown = await response.json().catch(() => null);
  const parsed = ApiErrorSchema.safeParse(body);

  if (parsed.success) {
    const { code, message, details } = parsed.data.error;
    return new ApiRequestError(code, message, details, response.status);
  }

  return new ApiRequestError(
    "INTERNAL_ERROR",
    `The API returned an unexpected ${response.status} response.`,
    undefined,
    response.status,
  );
}
