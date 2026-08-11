import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";

import { SESSION_COOKIE, verifySession, type SessionUser } from "../auth/tokens";
import { forbidden, unauthorized } from "../errors";

declare module "fastify" {
  interface FastifyRequest {
    /** The signed-in user, or undefined on a public route. */
    user?: SessionUser;
  }
}

/**
 * Reads the session cookie on every request and exposes two guards.
 *
 * The guards are the security boundary. The dashboard hides its admin links from a regular
 * user, but hiding a link is a courtesy, not authorization — anyone can call the endpoint
 * directly. So every admin route re-checks the role here, server-side, independently of
 * whatever the UI chose to render.
 */
async function authPlugin(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;

    const session = await verifySession(token);
    if (session) request.user = session;
  });

  app.decorate("requireUser", async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!request.user) throw unauthorized();
  });

  app.decorate("requireAdmin", async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!request.user) throw unauthorized();
    if (request.user.role !== "ADMIN") throw forbidden();
  });
}

declare module "fastify" {
  interface FastifyInstance {
    requireUser: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

// fastify-plugin stops Fastify from scoping the decorators to this plugin's own context,
// which is what makes `app.requireAdmin` visible to the routes registered alongside it.
export const registerAuth = fp(authPlugin);
