import Link from "next/link";

/**
 * A 404 that offers the way back rather than a dead end.
 *
 * `/chat` is the safe destination for everyone: a regular user belongs there, and an admin
 * has the dashboard one click away in the header. Sending everyone to `/dashboard` would
 * bounce most users straight back through the middleware.
 */
export default function NotFound(): React.JSX.Element {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-4 px-6">
      <p className="text-muted font-mono text-sm">404</p>
      <h1 className="text-xl font-semibold tracking-tight">That page does not exist</h1>
      <p className="text-muted text-sm">The link may be out of date, or the page may have moved.</p>
      <div>
        <Link
          href="/chat"
          className="bg-accent text-accent-ink focus-visible:ring-accent inline-flex h-9 items-center rounded-md px-4 text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          Back to chat
        </Link>
      </div>
    </main>
  );
}
