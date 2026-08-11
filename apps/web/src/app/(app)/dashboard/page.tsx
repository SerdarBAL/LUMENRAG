import type { Metadata } from "next";

import { requireAdmin } from "@/lib/server-session";

export const metadata: Metadata = {
  title: "Dashboard · Lumen RAG",
};

/**
 * Placeholder until stage 8.
 *
 * `requireAdmin` here is deliberate duplication of what the middleware already did. Route
 * protection that lives only in a matcher pattern is one careless edit away from being
 * gone, and this page states its own requirement.
 */
export default async function DashboardPage(): Promise<React.JSX.Element> {
  const session = await requireAdmin();

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <p className="text-muted mt-2 text-sm">Signed in as {session.email} (admin).</p>
      <p className="text-muted mt-6 text-sm">
        Stat tiles, the document table, ingestion history and the query log arrive in stage 8. The{" "}
        <code className="font-mono text-xs">/api/stats</code>,{" "}
        <code className="font-mono text-xs">/api/documents</code> and{" "}
        <code className="font-mono text-xs">/api/ingest</code> endpoints behind them already work.
      </p>
    </main>
  );
}
