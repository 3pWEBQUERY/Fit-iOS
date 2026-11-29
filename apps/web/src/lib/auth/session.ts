import type { AdminUser, Session, SessionKind, User } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { generateToken, hashToken } from "@/lib/auth/tokens";

export const DEVICE_SESSION_DAYS = 365;
export const ADMIN_SESSION_HOURS = 12;

/** `lastUsedAt` wird höchstens alle paar Minuten geschrieben. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export type SessionWithOwner = Session & { user: User | null; adminUser: AdminUser | null };

export async function createSession(input: {
  kind: SessionKind;
  userId?: string;
  adminUserId?: string;
  userAgent?: string | null;
}): Promise<{ token: string; session: Session }> {
  const token = generateToken();
  const lifetimeMs =
    input.kind === "ADMIN"
      ? ADMIN_SESSION_HOURS * 60 * 60 * 1000
      : DEVICE_SESSION_DAYS * 24 * 60 * 60 * 1000;
  const session = await db.session.create({
    data: {
      kind: input.kind,
      tokenHash: hashToken(token),
      userId: input.userId,
      adminUserId: input.adminUserId,
      userAgent: input.userAgent?.slice(0, 300) ?? null,
      expiresAt: new Date(Date.now() + lifetimeMs),
    },
  });
  return { token, session };
}

/** Sucht eine gültige Sitzung zum Token. Abgelaufene oder widerrufene zählen nicht. */
export async function findValidSession(
  token: string,
  kind: SessionKind,
): Promise<SessionWithOwner | null> {
  if (!token || token.length > 200) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true, adminUser: true },
  });
  if (!session || session.kind !== kind) return null;
  const now = Date.now();
  if (session.revokedAt || session.expiresAt.getTime() <= now) return null;

  if (now - session.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
    // Gleitende Verlängerung für App-Sitzungen, damit aktive Geräte nie ablaufen.
    const expiresAt =
      kind === "DEVICE"
        ? new Date(now + DEVICE_SESSION_DAYS * 24 * 60 * 60 * 1000)
        : session.expiresAt;
    await db.session
      .update({ where: { id: session.id }, data: { lastUsedAt: new Date(now), expiresAt } })
      .catch(() => undefined);
  }
  return session;
}

export async function revokeSession(sessionId: string): Promise<void> {
  await db.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** So lange bleiben abgelaufene oder widerrufene Sitzungen noch nachvollziehbar. */
export const STALE_SESSION_DAYS = 30;

/**
 * Entfernt Sitzungen, die seit über 30 Tagen abgelaufen oder widerrufen sind.
 * Läuft im Pre-Deploy-Schritt, damit die Tabelle nicht unbegrenzt wächst.
 */
export async function purgeStaleSessions(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_SESSION_DAYS * 24 * 60 * 60 * 1000);
  const result = await db.session.deleteMany({
    where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
  });
  return result.count;
}

export async function revokeAllSessions(owner: {
  userId?: string;
  adminUserId?: string;
}): Promise<void> {
  await db.session.updateMany({
    where: { ...owner, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  // Abgemeldete Geräte erhalten keine Push-Mitteilungen mehr; die App
  // registriert sich nach der nächsten Anmeldung neu.
  if (owner.userId) await db.pushDevice.deleteMany({ where: { userId: owner.userId } });
}
