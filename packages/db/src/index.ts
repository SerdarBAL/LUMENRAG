import { PrismaClient } from "../generated/client/index.js";

export * from "../generated/client/index.js";

/**
 * A single shared Prisma client.
 *
 * Each PrismaClient opens its own connection pool, so creating one per import would
 * exhaust Postgres connections. In development the instance is cached on globalThis
 * because hot reload re-evaluates modules on every file change, which would otherwise
 * leak a new pool per save.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
