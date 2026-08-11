import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

/**
 * Route protection, decided before a page renders.
 *
 * Middleware runs on the server for every matching request, so an unauthenticated visitor
 * to /dashboard is redirected before any of that page's code executes. The alternative —
 * checking inside the component and redirecting from an effect — briefly renders the
 * protected page in the browser, which is both a flicker and a leak.
 *
 * This is convenience and not the security boundary. The API re-checks the role on every
 * admin route independently, because anyone can call the API directly without ever loading
 * this app.
 */
const ADMIN_ROUTES = ["/dashboard"];
const SIGNED_IN_ROUTES = ["/chat", "/dashboard"];

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  const session = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);

  // Someone already signed in has no use for the login page.
  if (pathname === "/login" && session) {
    return NextResponse.redirect(
      new URL(session.role === "ADMIN" ? "/dashboard" : "/chat", request.url),
    );
  }

  // The root would otherwise bounce signed-out visitors through /chat on its way to the
  // login page. Two redirects where one will do.
  if (pathname === "/" && !session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const needsSession = SIGNED_IN_ROUTES.some((route) => pathname.startsWith(route));
  if (needsSession && !session) {
    const login = new URL("/login", request.url);
    // Remembered so the user lands where they were going rather than on a generic page.
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }

  const needsAdmin = ADMIN_ROUTES.some((route) => pathname.startsWith(route));
  if (needsAdmin && session?.role !== "ADMIN") {
    // Sent to the page they *can* use rather than shown a dead end. The API would refuse
    // the underlying data anyway.
    return NextResponse.redirect(new URL("/chat?denied=dashboard", request.url));
  }

  return NextResponse.next();
}

export const config = {
  // Static assets and Next's own internals never need an auth decision, and excluding them
  // keeps the middleware off the hot path for every image and script the page loads.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
