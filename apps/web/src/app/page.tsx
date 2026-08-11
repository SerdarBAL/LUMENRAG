import { redirect } from "next/navigation";

import { getSession } from "@/lib/server-session";

/**
 * The root has nothing of its own to show. Where you land depends only on who you are, so
 * it forwards: admins to the dashboard, everyone else to chat, signed-out visitors to the
 * login page (via the middleware, which owns that redirect).
 */
export default async function HomePage(): Promise<never> {
  const session = await getSession();
  redirect(session?.role === "ADMIN" ? "/dashboard" : "/chat");
}
