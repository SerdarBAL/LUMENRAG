import { countPoints } from "@lumen/core";
import { db, DocStatus, IndexState } from "@lumen/db";
import type { StatsResponse } from "@lumen/shared";
import type { FastifyInstance } from "fastify";

import { toIngestionRun } from "../mapping";

const RECENT_RUNS = 10;
const RECENT_QUERIES = 20;

/**
 * Everything the dashboard's overview needs, in one request.
 *
 * Deliberately one endpoint rather than six: the dashboard renders these numbers together,
 * and six round trips to paint one screen is how a fast API produces a slow page.
 */
export async function registerStatsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/stats",
    { onRequest: app.requireAdmin },
    async (request): Promise<StatsResponse> => {
      const [
        documents,
        indexed,
        failed,
        deprecated,
        chunks,
        byDocType,
        queryTotals,
        answeredCount,
        recentRuns,
        recentQueries,
      ] = await Promise.all([
        db.document.count({ where: { indexState: { not: IndexState.REMOVED } } }),
        db.document.count({ where: { indexState: IndexState.INDEXED } }),
        db.document.count({ where: { indexState: IndexState.FAILED } }),
        db.document.count({ where: { status: DocStatus.DEPRECATED } }),
        db.chunk.count(),
        db.document.groupBy({
          by: ["docType"],
          _count: { _all: true },
          where: { indexState: { not: IndexState.REMOVED } },
        }),
        db.queryLog.aggregate({ _count: { _all: true }, _avg: { latencyMs: true } }),
        db.queryLog.count({ where: { answered: true } }),
        db.ingestionRun.findMany({ orderBy: { startedAt: "desc" }, take: RECENT_RUNS }),
        db.queryLog.findMany({
          orderBy: { createdAt: "desc" },
          take: RECENT_QUERIES,
          include: { user: { select: { email: true } } },
        }),
      ]);

      // Qdrant is a separate service and may be down while Postgres is fine. A stats page
      // that 500s because one number is unavailable is worse than one that reports -1 and
      // lets an admin see everything else — including, usefully, that Qdrant is unreachable.
      const vectors = await countPoints().catch((error: unknown) => {
        request.log.warn({ err: error }, "could not count vectors in Qdrant");
        return -1;
      });

      const totalQueries = queryTotals._count._all;

      return {
        corpus: {
          documents,
          indexed,
          failed,
          deprecated,
          chunks,
          vectors,
          byDocType: byDocType.map((group) => ({
            docType: group.docType,
            count: group._count._all,
          })),
        },
        queries: {
          total: totalQueries,
          answered: answeredCount,
          // The number worth watching: how often the system says "not covered". A sudden
          // rise means the corpus stopped matching what people ask of it.
          refused: totalQueries - answeredCount,
          averageLatencyMs: Math.round(queryTotals._avg.latencyMs ?? 0),
        },
        lastRun: recentRuns[0] ? toIngestionRun(recentRuns[0]) : null,
        recentRuns: recentRuns.map(toIngestionRun),
        recentQueries: recentQueries.map((entry) => ({
          id: entry.id,
          question: entry.question,
          userEmail: entry.user?.email ?? null,
          resultCount: entry.resultCount,
          topScore: entry.topScore,
          answered: entry.answered,
          latencyMs: entry.latencyMs,
          createdAt: entry.createdAt.toISOString(),
        })),
      };
    },
  );
}
