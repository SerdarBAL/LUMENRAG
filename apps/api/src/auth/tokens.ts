import type { Role } from "@lumen/shared";
import { jwtVerify, SignJWT } from "jose";

import { env } from "../env";

/**
 * Session tokens.
 *
 * Stateless by design: the token carries the user id and role, signed, so verifying a
 * request costs no database round trip. The trade-off is that a role change only takes
 * effect on the next sign-in, which is the right trade for a two-role system.
 *
 * The same secret is verified by the Next.js middleware, so both sides agree on who is
 * signed in without the frontend ever calling the API to ask.
 */
export interface SessionUser {
  id: string;
  email: string;
  role: Role;
}

/** Long enough to demo comfortably, short enough that a leaked token expires. */
const TOKEN_LIFETIME = "12h";

export const SESSION_COOKIE = "lumen_session";

const secret = new TextEncoder().encode(env.JWT_SECRET);

export async function signSession(user: SessionUser): Promise<string> {
  return new SignJWT({ email: user.email, role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(TOKEN_LIFETIME)
    .sign(secret);
}

/** Returns the session, or null for any token that is missing, expired or tampered with. */
export async function verifySession(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, secret);

    const id = payload.sub;
    const email = payload.email;
    const role = payload.role;

    if (typeof id !== "string" || typeof email !== "string") return null;
    if (role !== "USER" && role !== "ADMIN") return null;

    return { id, email, role };
  } catch {
    // Every verification failure is treated identically — expired, wrong signature,
    // malformed. Distinguishing them in the response would tell an attacker which part of
    // a forged token to fix.
    return null;
  }
}

/**
 * Cookie attributes for the session.
 *
 * httpOnly keeps the token out of reach of any script on the page, which is what makes an
 * XSS bug a smaller problem than it would otherwise be. sameSite=lax lets a normal
 * navigation from the app carry the cookie while blocking cross-site form posts.
 */
export function sessionCookieOptions(): {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    sameSite: "lax",
    // Localhost is plain HTTP, so a secure cookie would never be sent back in development.
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 12 * 60 * 60,
  };
}
