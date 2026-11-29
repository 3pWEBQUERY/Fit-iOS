import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { AdminUser, Session } from "@/generated/prisma/client";
import {
  ADMIN_SESSION_HOURS,
  createSession,
  findValidSession,
  revokeSession,
} from "@/lib/auth/session";
import { opaqueKey } from "@/lib/auth/tokens";

export const ADMIN_COOKIE = "fit_admin";

export type AdminContext = { admin: AdminUser; session: Session };

function toContext(
  session: Awaited<ReturnType<typeof findValidSession>>,
): AdminContext | null {
  if (!session?.adminUser || session.adminUser.disabledAt) return null;
  return { admin: session.adminUser, session };
}

/** Aktuelle Admin-Sitzung aus dem Cookie (Server Components und Actions). */
export async function getAdmin(): Promise<AdminContext | null> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  return toContext(await findValidSession(token, "ADMIN"));
}

/** Wie `getAdmin`, leitet ohne gültige Sitzung zum Login um. */
export async function requireAdmin(): Promise<AdminContext> {
  const context = await getAdmin();
  if (!context) redirect("/admin/login");
  return context;
}

/** Admin-Sitzung aus dem Cookie-Header einer Anfrage (Route Handler). */
export async function adminFromRequest(request: Request): Promise<AdminContext | null> {
  const header = request.headers.get("cookie");
  if (!header) return null;
  const match = header
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${ADMIN_COOKIE}=`));
  if (!match) return null;
  const token = decodeURIComponent(match.slice(ADMIN_COOKIE.length + 1));
  return toContext(await findValidSession(token, "ADMIN"));
}

export async function startAdminSession(admin: AdminUser): Promise<void> {
  const requestHeaders = await headers();
  const { token } = await createSession({
    kind: "ADMIN",
    adminUserId: admin.id,
    userAgent: requestHeaders.get("user-agent"),
  });
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ADMIN_SESSION_HOURS * 60 * 60,
  });
}

export async function endAdminSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE)?.value;
  if (token) {
    const session = await findValidSession(token, "ADMIN");
    if (session) await revokeSession(session.id);
  }
  store.delete(ADMIN_COOKIE);
}

/** Nicht umkehrbarer Schlüssel des anfragenden Clients (für Rate-Limits). */
export async function requestClientKey(): Promise<string> {
  const requestHeaders = await headers();
  const forwarded = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim();
  return opaqueKey(forwarded || requestHeaders.get("x-real-ip") || "unknown");
}
