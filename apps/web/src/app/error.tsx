"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";

/**
 * The last line of defence for a render that threw.
 *
 * Without this file a thrown error reaches Next's default handler, which in production is a
 * blank page with no way forward. The error itself is deliberately not printed: it can carry
 * a stack trace or a database message, and neither belongs in front of a user. It goes to
 * the console for whoever is debugging, and the user gets a sentence and a way out.
 */
export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.JSX.Element {
  useEffect(() => {
    console.error("Unhandled error:", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-4 px-6">
      <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-muted text-sm">
        The page could not be rendered. Trying again is usually enough; if it keeps happening, check
        that the API and the database are running.
      </p>

      {/* The digest is the one safe identifier: it points at a server log entry without
          revealing what the entry says. */}
      {error.digest && <p className="text-muted font-mono text-xs">Reference: {error.digest}</p>}

      <div>
        <Button onClick={reset}>Try again</Button>
      </div>
    </main>
  );
}
