import { cookies } from "next/headers";

import { API_URL, ApiRequestError } from "./api";
import { SESSION_COOKIE } from "./session";

/**
 * Calling the API from a server component.
 *
 * Separate from `apiFetch` because `credentials: "include"` means nothing here — that
 * instructs a *browser* to attach its cookie jar, and there is no browser in this process.
 * The session cookie has to be read from the incoming request and forwarded by hand, or the
 * API sees an anonymous caller and returns 401 on every dashboard request.
 */
export async function serverApiFetch<T>(
  path: string,
  schema: { parse: (value: unknown) => T },
): Promise<T> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      headers: {
        accept: "application/json",
        ...(token ? { cookie: `${SESSION_COOKIE}=${token}` } : {}),
      },
      // Dashboard numbers are live state. Caching them would show an admin an index that
      // was accurate a minute ago, which is worse than useless on a page whose job is to
      // report what the system is doing right now.
      cache: "no-store",
    });
  } catch {
    throw new ApiRequestError(
      "UPSTREAM_ERROR",
      `Could not reach the API at ${API_URL}. Is it running?`,
    );
  }

  if (!response.ok) {
    throw new ApiRequestError(
      response.status === 403 ? "FORBIDDEN" : "UPSTREAM_ERROR",
      `The API returned ${response.status} for ${path}.`,
      undefined,
      response.status,
    );
  }

  return schema.parse(await response.json());
}
