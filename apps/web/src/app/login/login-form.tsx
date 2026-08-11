"use client";

import { LoginResponseSchema } from "@lumen/shared";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiFetch, ApiRequestError } from "@/lib/api";

/**
 * The sign-in form.
 *
 * It posts straight to the API rather than through a Next route handler, because the API
 * is what issues the session cookie — and since both servers are on the same host, the
 * browser stores that cookie once and sends it to both. That is what lets the Next
 * middleware verify the session locally without ever calling the API.
 */
export function LoginForm({ next }: { next: string | null }): React.JSX.Element {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPending(true);
    setError(null);
    setFieldErrors({});

    const form = new FormData(event.currentTarget);

    try {
      const { user } = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: String(form.get("email") ?? ""),
          password: String(form.get("password") ?? ""),
        }),
        schema: LoginResponseSchema,
      });

      // Where to land, in order of preference: where they were originally headed, then the
      // home page for their role. A regular user is never sent to /dashboard, since the
      // middleware would only bounce them straight back here.
      const home = user.role === "ADMIN" ? "/dashboard" : "/chat";
      const destination =
        next && !(next.startsWith("/dashboard") && user.role !== "ADMIN") ? next : home;

      // refresh() re-runs the server components with the new cookie in place; without it
      // the shell would still render as signed out until a hard reload.
      router.replace(destination);
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError) {
        setError(caught.message);
        setFieldErrors(caught.details ?? {});
      } else {
        setError("Something went wrong. Please try again.");
      }
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className="text-sm font-medium">
          Email
        </label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          placeholder="you@lumen.dev"
          required
          invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? "email-error" : undefined}
        />
        {fieldErrors.email && (
          <p id="email-error" className="text-danger text-sm">
            {fieldErrors.email}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm font-medium">
          Password
        </label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          invalid={Boolean(fieldErrors.password)}
          aria-describedby={fieldErrors.password ? "password-error" : undefined}
        />
        {fieldErrors.password && (
          <p id="password-error" className="text-danger text-sm">
            {fieldErrors.password}
          </p>
        )}
      </div>

      {error && (
        // role="alert" so the failure is announced rather than only shown.
        <p
          role="alert"
          className="border-danger/40 text-danger rounded-md border px-3 py-2 text-sm"
        >
          {error}
        </p>
      )}

      <Button type="submit" disabled={pending} className="mt-1 w-full">
        {pending ? "Signing in..." : "Sign in"}
      </Button>
    </form>
  );
}
