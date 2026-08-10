import { HealthResponseSchema } from "@lumen/shared";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type ApiStatus = { reachable: true; uptimeSeconds: number } | { reachable: false; reason: string };

/**
 * Server-side check that the API is up. This exists mainly to prove the wiring works:
 * the response is validated with a schema imported from @lumen/shared, the same schema
 * the API used to build it.
 */
async function checkApi(): Promise<ApiStatus> {
  try {
    const response = await fetch(`${API_URL}/health`, { cache: "no-store" });
    if (!response.ok) {
      return { reachable: false, reason: `API responded with ${response.status}` };
    }
    const parsed = HealthResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      return { reachable: false, reason: "API response did not match the expected shape" };
    }
    return { reachable: true, uptimeSeconds: parsed.data.uptimeSeconds };
  } catch {
    return { reachable: false, reason: `Could not reach the API at ${API_URL}` };
  }
}

export default async function HomePage() {
  const status = await checkApi();

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-6 px-6 py-16">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Lumen RAG</h1>
        <p className="mt-2 text-muted">
          Grounded answers over the Lumen document corpus, with citations back to the source.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">API status</h2>
        {status.reachable ? (
          <p className="mt-1 text-sm text-muted">Connected. Up for {status.uptimeSeconds}s.</p>
        ) : (
          <p className="mt-1 text-sm text-muted">
            {status.reason}. Start it with <code className="font-mono">pnpm dev</code>.
          </p>
        )}
      </div>

      <p className="text-sm text-muted">
        Scaffold only — the chat page and dashboard arrive in later stages.
      </p>
    </main>
  );
}
