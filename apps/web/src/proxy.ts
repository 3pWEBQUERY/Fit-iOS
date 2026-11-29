import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const ADMIN_COOKIE = "fit_admin";

/**
 * Optimistische Weiterleitung: Ohne Sitzungs-Cookie geht es direkt zum Login.
 * Die eigentliche Prüfung (Sitzung gültig, Admin aktiv) passiert in jeder
 * Seite und jeder Server Action über `requireAdmin()`.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasCookie = request.cookies.has(ADMIN_COOKIE);
  if (pathname === "/admin/login") {
    return NextResponse.next();
  }
  if (!hasCookie) {
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*"],
};
