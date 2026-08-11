import type { Metadata } from "next";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in · Lumen RAG",
};

/**
 * The only unauthenticated page in the app.
 *
 * The demo accounts are printed on it deliberately. This is a case study meant to be
 * opened by a reviewer who has never seen it before, and making them hunt through a README
 * for a password is friction with no upside — the data is fictional and the deployment is
 * local.
 */
const DEMO_ACCOUNTS = [
  { role: "Admin", email: "admin@lumen.dev", password: "admin1234", note: "chat + dashboard" },
  { role: "User", email: "user@lumen.dev", password: "user1234", note: "chat only" },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}): Promise<React.JSX.Element> {
  const { next } = await searchParams;

  // Only in-app paths are honoured. Reflecting an arbitrary `next` value into a redirect is
  // how an open redirect gets built by accident: `?next=https://evil.example` would send a
  // freshly authenticated user off-site. Anything else is discarded and the form falls back
  // to the landing page for whatever role signed in.
  const destination = next?.startsWith("/") && !next.startsWith("//") ? next : null;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 px-6 py-12">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Lumen RAG</h1>
        <p className="text-muted mt-1 text-sm">
          Sign in to ask questions about the Lumen document corpus.
        </p>
      </div>

      <div className="border-border bg-surface rounded-lg border p-6 shadow-sm">
        <LoginForm next={destination} />
      </div>

      <div className="border-border rounded-lg border border-dashed p-4">
        <h2 className="text-muted text-xs font-medium tracking-wide uppercase">Demo accounts</h2>
        <ul className="mt-3 flex flex-col gap-2">
          {DEMO_ACCOUNTS.map((account) => (
            <li key={account.email} className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-medium">{account.role}</span>
              <code className="font-mono text-xs">{account.email}</code>
              <code className="font-mono text-xs">{account.password}</code>
              <span className="text-muted text-xs">{account.note}</span>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
