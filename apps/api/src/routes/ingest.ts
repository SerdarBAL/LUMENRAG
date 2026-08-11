import { runIngestion } from "@lumen/core";
import { db, RunStatus } from "@lumen/db";
import { IngestRequestSchema, type IngestResponse } from "@lumen/shared";
import type { FastifyInstance } from "fastify";

import { HttpError } from "../errors";
import { toIngestionRun } from "../mapping";

/**
 * Re-index the corpus from the dashboard.
 *
 * Runs inline rather than on a queue. Ingestion of this corpus takes seconds when nothing
 * changed and a couple of minutes on a forced rebuild, and a job queue would be
 * infrastructure with nothing to do — the incremental hashing already made the common case
 * cheap. The run row is written before the work starts, so the dashboard can show progress
 * by polling even while this request is still open.
 */
export async function registerIngestRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/api/ingest",
    { onRequest: app.requireAdmin },
    async (request): Promise<IngestResponse> => {
      const { force } = IngestRequestSchema.parse(request.body ?? {});

      // Two concurrent runs would fight over the same rows and both write nonsense into the
      // index. One at a time, rejected loudly rather than silently queued.
      const running = await db.ingestionRun.findFirst({ where: { status: RunStatus.RUNNING } });
      if (running) {
        throw new HttpError(
          409,
          "BAD_REQUEST",
          "An ingestion run is already in progress. Wait for it to finish.",
        );
      }

      const summary = await runIngestion({
        trigger: "DASHBOARD",
        force,
        onProgress: (message) => request.log.info({ ingestion: true }, message),
      });

      const run = await db.ingestionRun.findUnique({ where: { id: summary.runId } });
      if (!run)
        throw new HttpError(500, "INTERNAL_ERROR", "The ingestion run could not be read back.");

      return {
        run: toIngestionRun(run),
        durationMs: summary.durationMs,
        failures: summary.failures,
      };
    },
  );
}
