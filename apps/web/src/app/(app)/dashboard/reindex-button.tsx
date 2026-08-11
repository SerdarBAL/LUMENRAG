"use client";

import type { IngestResponse } from "@lumen/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { apiFetch, ApiRequestError } from "@/lib/api";

/**
 * Re-index on demand.
 *
 * The request runs the ingestion inline and can take a couple of minutes on a forced
 * rebuild, so the button reports what it is waiting for rather than spinning silently.
 * Incremental runs finish in under a second because unchanged files are skipped on their
 * content hash — which is worth seeing, since it is the whole argument for hashing.
 */
export function ReindexButton(): React.JSX.Element {
  const router = useRouter();
  const [pending, setPending] = useState<null | "incremental" | "full">(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(force: boolean): Promise<void> {
    setPending(force ? "full" : "incremental");
    setResult(null);
    setError(null);

    try {
      const response = await apiFetch<IngestResponse>("/api/ingest", {
        method: "POST",
        body: JSON.stringify({ force }),
      });

      const { run: ingestion, durationMs, failures } = response;
      setResult(
        `${ingestion.documentsAdded} added · ${ingestion.documentsUpdated} updated · ` +
          `${ingestion.documentsSkipped} unchanged · ${ingestion.documentsRemoved} removed · ` +
          `${(durationMs / 1000).toFixed(1)}s` +
          (failures.length > 0 ? ` · ${failures.length} failed` : ""),
      );

      // Re-runs the server components so every number on the page reflects the run that
      // just finished, rather than leaving a stale page behind a fresh index.
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError
          ? caught.message
          : "The re-index request could not be completed.",
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void run(false)} disabled={pending !== null}>
          {pending === "incremental" ? "Indexing…" : "Re-index"}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void run(true)}
          disabled={pending !== null}
          title="Re-embeds every document, ignoring content hashes"
        >
          {pending === "full" ? "Rebuilding…" : "Full rebuild"}
        </Button>
      </div>

      {pending === "full" && (
        <p className="text-muted text-xs">Re-embedding the whole corpus, this takes a minute.</p>
      )}
      {result && <p className="text-muted font-mono text-xs">{result}</p>}
      {error && (
        <p role="alert" className="text-danger text-xs">
          {error}
        </p>
      )}
    </div>
  );
}
