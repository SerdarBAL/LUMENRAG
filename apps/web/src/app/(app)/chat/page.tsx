import type { Metadata } from "next";

import { requireSession } from "@/lib/server-session";

export const metadata: Metadata = {
  title: "Chat · Lumen RAG",
};

/**
 * Placeholder until stage 7 builds the streaming chat interface. It exists now so the
 * authentication flow can be exercised end to end: sign in, land here, sign out.
 */
export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}): Promise<React.JSX.Element> {
  const session = await requireSession();
  const { denied } = await searchParams;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      {denied === "dashboard" && (
        <p role="status" className="border-warning/40 mb-6 rounded-md border px-3 py-2 text-sm">
          The dashboard is available to admin accounts only. Sign in as{" "}
          <code className="font-mono text-xs">admin@lumen.dev</code> to see it.
        </p>
      )}

      <h1 className="text-2xl font-semibold tracking-tight">Chat</h1>
      <p className="text-muted mt-2 text-sm">
        Signed in as {session.email} ({session.role.toLowerCase()}).
      </p>
      <p className="text-muted mt-6 text-sm">
        The streaming answer view arrives in stage 7. The retrieval engine and the{" "}
        <code className="font-mono text-xs">/api/chat</code> endpoint behind it already work.
      </p>
    </main>
  );
}
