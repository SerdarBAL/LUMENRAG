import type { Metadata } from "next";

import { requireSession } from "@/lib/server-session";
import { ChatView } from "./chat-view";

export const metadata: Metadata = {
  title: "Chat · Lumen RAG",
};

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}): Promise<React.JSX.Element> {
  // The middleware already redirected anyone without a session; this restates the
  // requirement locally so the page does not depend on a matcher pattern staying correct.
  await requireSession();
  const { denied } = await searchParams;

  return (
    <main className="flex min-h-[calc(100dvh-3.5rem)] flex-col">
      {denied === "dashboard" && (
        <div className="mx-auto w-full max-w-5xl px-4 pt-6 sm:px-6">
          <p role="status" className="border-warning/40 rounded-md border px-3 py-2 text-sm">
            The dashboard is available to admin accounts only. Sign in as{" "}
            <code className="font-mono text-xs">admin@lumen.dev</code> to see it.
          </p>
        </div>
      )}

      <ChatView />
    </main>
  );
}
