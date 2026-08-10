/**
 * Database access.
 *
 * Owns the Prisma schema and exports a single shared client, so the API server and the
 * ingestion CLI do not each open their own connection pool.
 *
 * Filled in during stage 2 (schema, migration and seed data).
 */

export const DB_PACKAGE = "@lumen/db" as const;
