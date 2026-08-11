import { verify } from "@node-rs/argon2";
import { db } from "@lumen/db";
import { LoginRequestSchema, type LoginResponse, type User } from "@lumen/shared";
import type { FastifyInstance } from "fastify";

import { SESSION_COOKIE, sessionCookieOptions, signSession } from "../auth/tokens";
import { HttpError, unauthorized } from "../errors";

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Sign in.
   *
   * Rate limited harder than anything else on the server: a login endpoint is the one
   * place where an attacker can make unlimited cheap guesses, and argon2 makes each guess
   * expensive for us too.
   */
  app.post(
    "/api/auth/login",
    {
      config: { rateLimit: { max: 8, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const { email, password } = LoginRequestSchema.parse(request.body);

      const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });

      // The same message and the same work whether the email exists or not. Returning
      // "no such user" would turn this endpoint into a way to enumerate accounts, and
      // returning early would leak the same fact through response time.
      const passwordMatches = user
        ? await verify(user.passwordHash, password)
        : await wasteTimeLikeAVerify();

      if (!user || !passwordMatches) {
        throw new HttpError(401, "UNAUTHORIZED", "That email and password do not match.");
      }

      const token = await signSession({ id: user.id, email: user.email, role: user.role });
      reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions());

      const response: LoginResponse = { user: toPublicUser(user) };
      return response;
    },
  );

  app.post("/api/auth/logout", async (_request, reply) => {
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  /** Who am I? Used by the frontend to render the header and by the login page to redirect. */
  app.get("/api/auth/me", async (request) => {
    if (!request.user) throw unauthorized();

    const user = await db.user.findUnique({ where: { id: request.user.id } });
    if (!user) throw unauthorized("Your account no longer exists.");

    return { user: toPublicUser(user) };
  });
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: "USER" | "ADMIN";
  createdAt: Date;
}

/** Strips the password hash. The only shape a user ever leaves this server in. */
function toPublicUser(user: UserRow): User {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

/**
 * Burns roughly one argon2 verification's worth of time for an unknown email.
 *
 * Hashing a throwaway password against a real hash keeps the timing of "no such user" and
 * "wrong password" indistinguishable.
 */
const DUMMY_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$5MOJ0nWjLZ1O5xM2kZBFPqRDyLRDNAKZP7NCM7Wt6qE";

async function wasteTimeLikeAVerify(): Promise<boolean> {
  await verify(DUMMY_HASH, "not-the-password").catch(() => false);
  return false;
}
