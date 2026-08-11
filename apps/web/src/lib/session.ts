import type { Role } from "@lumen/shared";
import { jwtVerify } from "jose";

/**
 * Reading the session on the Next.js side.
 *
 * The API issues the token and this verifies it, using the same secret. That is the whole
 * trick behind server-side route protection here: the middleware can decide whether to
 * render or redirect without calling the API at all, so a protected page never flashes
 * before an auth check comes back.
 *
 * Verification is the important word. Decoding a JWT without checking the signature would
 * mean anyone could hand-craft a cookie claiming `role: ADMIN`, and the dashboard would
 * open for them.
 */
export interface Session {
  id: string;
  email: string;
  role: Role;
}

export const SESSION_COOKIE = "lumen_session";

/**
 * Runs in the Edge runtime, where `process.env` is inlined at build time rather than read
 * at startup, so this is deliberately read lazily inside the function.
 */
function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is not set for the web app, so sessions cannot be verified.");
  }
  return new TextEncoder().encode(secret);
}

export async function verifySessionToken(token: string | undefined): Promise<Session | null> {
  if (!token) return null;

  // Read the secret before the try, so a missing one fails loudly. Inside it, the throw
  // would be caught below and reported as "not signed in" — and a misconfigured server
  // would present as an infinite login loop: the API sets a valid cookie, the middleware
  // decides nobody is signed in, and the user is bounced back to /login forever with no
  // error anywhere to explain it.
  const secret = getSecret();

  try {
    const { payload } = await jwtVerify(token, secret);

    const id = payload.sub;
    const email = payload.email;
    const role = payload.role;

    if (typeof id !== "string" || typeof email !== "string") return null;
    if (role !== "USER" && role !== "ADMIN") return null;

    return { id, email, role };
  } catch {
    // Expired, forged, or malformed — all the same answer: not signed in.
    return null;
  }
}
