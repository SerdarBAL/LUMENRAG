import Link from "next/link";
import type { ReactNode } from "react";

import { SignOutButton } from "@/components/sign-out-button";
import { requireSession } from "@/lib/server-session";

/**
 * The shell every signed-in page renders inside.
 *
 * A route group — the `(app)` folder does not appear in the URL — so /chat and /dashboard
 * share this header without nesting a path segment. The session is read once here, on the
 * server, and the pages below reuse it rather than each fetching the current user.
 */
export default async function AppLayout({
  children,
}: {
  children: ReactNode;
}): Promise<React.JSX.Element> {
  const session = await requireSession();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-border bg-surface/80 sticky top-0 z-10 border-b backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-4 px-4 sm:px-6">
          <Link href="/chat" className="font-semibold tracking-tight">
            Lumen<span className="text-muted"> RAG</span>
          </Link>

          <nav className="flex items-center gap-1 text-sm">
            <NavLink href="/chat">Chat</NavLink>
            {/* Rendered only for admins as a courtesy. The middleware redirects a regular
                user who types the URL, and the API refuses the data regardless. */}
            {session.role === "ADMIN" && <NavLink href="/dashboard">Dashboard</NavLink>}
          </nav>

          <div className="ml-auto flex items-center gap-3">
            <span className="text-muted hidden text-sm sm:inline">{session.email}</span>
            <SignOutButton />
          </div>
        </div>
      </header>

      <div className="flex-1">{children}</div>
    </div>
  );
}

function NavLink({ href, children }: { href: string; children: ReactNode }): React.JSX.Element {
  return (
    <Link
      href={href}
      className="text-muted hover:text-ink hover:bg-canvas rounded-md px-3 py-1.5 transition"
    >
      {children}
    </Link>
  );
}
