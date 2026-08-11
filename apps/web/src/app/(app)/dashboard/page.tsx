import { DocumentsResponseSchema, StatsResponseSchema } from "@lumen/shared";
import type { Metadata } from "next";

import { ApiRequestError } from "@/lib/api";
import { requireAdmin } from "@/lib/server-session";
import { serverApiFetch } from "@/lib/server-api";
import { DocumentFilters } from "./filters";
import { ReindexButton } from "./reindex-button";
import { AnswerRatio, DocTypeBars, StatTiles } from "./stat-tiles";
import { DocumentsTable, QueryLogTable, RunsTable } from "./tables";

export const metadata: Metadata = {
  title: "Dashboard · Lumen RAG",
};

/**
 * The admin view of the index.
 *
 * Rendered on the server, which is what lets it call the API with the session cookie and
 * hand the browser finished HTML — no loading spinners, no client-side fetch waterfall, and
 * no admin-only data sitting in a JavaScript bundle.
 *
 * `requireAdmin` restates the role requirement that the middleware already enforced, and
 * the API enforces it a third time. Only the API's check is a security boundary; the other
 * two exist so that removing one does not silently open the page.
 */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}): Promise<React.JSX.Element> {
  await requireAdmin();

  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["docType", "indexState", "search"] as const) {
    if (params[key]) query.set(key, params[key]);
  }

  try {
    // Independent requests, so they run together rather than in sequence.
    const [stats, documents] = await Promise.all([
      serverApiFetch("/api/stats", StatsResponseSchema),
      serverApiFetch(`/api/documents?${query.toString()}`, DocumentsResponseSchema),
    ]);

    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
            <p className="text-muted mt-1 text-sm">
              What is indexed, when it was indexed, and what people have been asking.
            </p>
          </div>
          <ReindexButton />
        </div>

        <div className="mt-6 flex flex-col gap-6">
          <StatTiles stats={stats} />

          <div className="grid gap-3 lg:grid-cols-2">
            <DocTypeBars byDocType={stats.corpus.byDocType} />
            <AnswerRatio queries={stats.queries} />
          </div>

          <div className="flex flex-col gap-3">
            <DocumentFilters />
            <DocumentsTable documents={documents.documents} total={documents.total} />
          </div>

          <RunsTable runs={stats.recentRuns} />
          <QueryLogTable queries={stats.recentQueries} />
        </div>
      </main>
    );
  } catch (error) {
    // The dashboard depends on a second process being up. Saying so plainly beats a stack
    // trace or, worse, an empty page that looks like an empty corpus.
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p
          role="alert"
          className="border-danger/40 text-danger mt-4 rounded-md border px-3 py-2 text-sm"
        >
          {error instanceof ApiRequestError
            ? error.message
            : "The dashboard data could not be loaded."}
        </p>
      </main>
    );
  }
}
