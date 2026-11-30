import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { revokeAllSessions } from "@/lib/auth/session";
import type { Db } from "@/lib/db";
import { resetRateLimit } from "@/lib/rate-limit";

export type BootstrapAdminResult = "skipped" | "created" | "password_reset" | "unchanged";

/**
 * Hält das Admin-Konto aus `ADMIN_EMAIL` und `ADMIN_PASSWORD` mit den
 * Variablen im Einklang. Läuft im Pre-Deploy-Schritt.
 *
 * - Gibt es das Konto nicht, wird es angelegt.
 * - Wurde `ADMIN_PASSWORD` seit der letzten Übernahme geändert, gilt das neue
 *   Passwort: So lässt sich ein vergessenes Passwort über Railway zurücksetzen.
 *   Bestehende Sitzungen und die Anmeldesperre dieses Kontos werden aufgehoben.
 * - Ist die Variable unverändert, bleibt ein im Admin geändertes Passwort
 *   bestehen. Ein Deployment allein setzt nie etwas zurück.
 */
export async function syncBootstrapAdmin(
  db: Db,
  input: { email?: string; password?: string },
): Promise<BootstrapAdminResult> {
  if (!input.email || !input.password) return "skipped";
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  const admin = await db.adminUser.findUnique({ where: { email } });
  if (!admin) {
    const passwordHash = await hashPassword(password);
    await db.adminUser.create({
      data: { email, name: "Administrator", passwordHash, envPasswordHash: passwordHash },
    });
    return "created";
  }

  // Variable seit der letzten Übernahme unverändert: nichts anfassen.
  if (admin.envPasswordHash && (await verifyPassword(admin.envPasswordHash, password))) {
    return "unchanged";
  }

  const passwordHash = await hashPassword(password);
  if (await verifyPassword(admin.passwordHash, password)) {
    // Das Passwort stimmt bereits; nur merken, welcher Wert übernommen ist.
    await db.adminUser.update({ where: { id: admin.id }, data: { envPasswordHash: passwordHash } });
    return "unchanged";
  }

  await db.adminUser.update({
    where: { id: admin.id },
    data: { passwordHash, envPasswordHash: passwordHash, disabledAt: null },
  });
  await revokeAllSessions({ adminUserId: admin.id });
  await resetRateLimit(`admin-login:account:${email}`);
  await db.auditLog.create({
    data: {
      adminUserId: admin.id,
      action: "auth.password_reset",
      entityType: "adminUser",
      entityId: admin.id,
      summary: "Passwort aus der Variable ADMIN_PASSWORD übernommen (Pre-Deploy)",
    },
  });
  return "password_reset";
}
