import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { SESSION_COOKIE, verifySessionToken, type Session } from "./session";

/**
 * The session, read inside a server component.
 *
 * Separate from `session.ts` because that file is imported by the middleware, which runs in
 * the Edge runtime and cannot use `next/headers`. Keeping the verification logic in one
 * place and the two entry points apart avoids dragging Node-only APIs into the middleware
 * bundle.
 */
export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

/**
 * Re-checks the session inside the page itself.
 *
 * The middleware already redirected anyone without a session, so in normal operation this
 * never fires. It exists because "a page is protected by a matcher pattern somewhere else"
 * is a fragile thing to rely on — an edit to that pattern would silently expose the page,
 * and this makes the requirement local and visible.
 */
export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export async function requireAdmin(): Promise<Session> {
  const session = await requireSession();
  if (session.role !== "ADMIN") redirect("/chat?denied=dashboard");
  return session;
}
