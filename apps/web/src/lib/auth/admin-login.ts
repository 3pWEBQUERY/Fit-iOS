import type { AdminUser } from "@/generated/prisma/client";
import { verifyAgainstDummy, verifyPassword } from "@/lib/auth/password";
import { db } from "@/lib/db";
import { consumeRateLimit, resetRateLimit } from "@/lib/rate-limit";

export const LOGIN_WINDOW_SECONDS = 15 * 60;
export const LOGIN_MAX_PER_ACCOUNT = 5;
export const LOGIN_MAX_PER_CLIENT = 20;

export type AdminLoginResult =
  | { ok: true; admin: AdminUser }
  | { ok: false; reason: "invalid_credentials" }
  | { ok: false; reason: "rate_limited"; retryAfterSeconds: number };

/**
 * Prüft E-Mail und Passwort eines Admins. Fehlversuche sind pro Konto und pro
 * Client begrenzt; die Antwortzeit verrät nicht, ob ein Konto existiert.
 */
export async function authenticateAdmin(
  emailInput: string,
  password: string,
  client: string,
): Promise<AdminLoginResult> {
  const email = emailInput.trim().toLowerCase();
  const accountKey = `admin-login:account:${email}`;
  const clientLimitKey = `admin-login:client:${client}`;

  const perClient = await consumeRateLimit(clientLimitKey, LOGIN_MAX_PER_CLIENT, LOGIN_WINDOW_SECONDS);
  if (!perClient.allowed) {
    return { ok: false, reason: "rate_limited", retryAfterSeconds: perClient.retryAfterSeconds };
  }
  const perAccount = await consumeRateLimit(accountKey, LOGIN_MAX_PER_ACCOUNT, LOGIN_WINDOW_SECONDS);
  if (!perAccount.allowed) {
    return { ok: false, reason: "rate_limited", retryAfterSeconds: perAccount.retryAfterSeconds };
  }

  const admin = await db.adminUser.findUnique({ where: { email } });
  if (!admin || admin.disabledAt) {
    await verifyAgainstDummy(password);
    return { ok: false, reason: "invalid_credentials" };
  }
  if (!(await verifyPassword(admin.passwordHash, password))) {
    return { ok: false, reason: "invalid_credentials" };
  }

  await resetRateLimit(accountKey);
  await db.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
  return { ok: true, admin };
}
