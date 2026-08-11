"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";

/**
 * Signing out has to go through the API, because the API set the cookie and only it can
 * clear it — an httpOnly cookie is invisible to script by design, so there is no way to
 * delete it from here.
 */
export function SignOutButton(): React.JSX.Element {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut(): Promise<void> {
    setPending(true);
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Even if the call failed, sending the user to the login page is the right move: the
      // middleware will decide what they can still reach based on the cookie that is
      // actually there.
    }
    router.replace("/login");
    router.refresh();
  }

  return (
    <Button variant="ghost" size="sm" onClick={() => void signOut()} disabled={pending}>
      {pending ? "Signing out..." : "Sign out"}
    </Button>
  );
}
