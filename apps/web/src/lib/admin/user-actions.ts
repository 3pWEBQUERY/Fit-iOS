"use server";

import { revalidatePath } from "next/cache";
import { deleteUserAccount } from "@/lib/account";
import { adminMutation } from "@/lib/admin/action";
import { writeAudit } from "@/lib/admin/audit";
import type { ActionResult } from "@/lib/admin/resource-actions";
import { requireAdmin } from "@/lib/auth/admin";
import { revokeAllSessions } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

const notFound: ActionResult = { ok: false, message: "Das Konto wurde nicht gefunden." };

/** Sperrt ein Konto: kein Sync, keine Community. Export und Löschung bleiben möglich. */
export async function blockUser(userId: string, formData: FormData): Promise<ActionResult> {
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300);
  if (reason.length < 3) {
    return { ok: false, message: "Bitte gib einen Grund für die Sperre an." };
  }
  const user = isUuid(userId) ? await db.user.findUnique({ where: { id: userId } }) : null;
  if (!user) return notFound;
  await adminMutation({
    action: "user.block",
    entityType: "user",
    lockUserId: userId,
    run: async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { blockedAt: new Date(), blockedReason: reason },
      });
      return {
        result: null,
        entityId: userId,
        targetUserId: userId,
        summary: `Konto gesperrt: ${reason}`,
      };
    },
  });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Konto gesperrt." };
}

export async function unblockUser(userId: string): Promise<ActionResult> {
  const user = isUuid(userId) ? await db.user.findUnique({ where: { id: userId } }) : null;
  if (!user) return notFound;
  await adminMutation({
    action: "user.unblock",
    entityType: "user",
    lockUserId: userId,
    run: async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { blockedAt: null, blockedReason: null } });
      return { result: null, entityId: userId, targetUserId: userId, summary: "Sperre aufgehoben" };
    },
  });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Sperre aufgehoben." };
}

/** Meldet alle Geräte eines Kontos ab (z. B. bei Verdacht auf Missbrauch). */
export async function signOutUserDevices(userId: string): Promise<ActionResult> {
  const { admin } = await requireAdmin();
  const user = isUuid(userId) ? await db.user.findUnique({ where: { id: userId } }) : null;
  if (!user) return notFound;
  await revokeAllSessions({ userId });
  await writeAudit(db, {
    adminUserId: admin.id,
    action: "user.signOutDevices",
    entityType: "user",
    entityId: userId,
    targetUserId: userId,
    summary: "Alle Geräte des Kontos abgemeldet",
  });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Alle Geräte wurden abgemeldet." };
}

/** Löscht ein Konto mit allen Daten und Bildern unwiderruflich. */
export async function deleteUser(userId: string): Promise<ActionResult> {
  const { admin } = await requireAdmin();
  const user = isUuid(userId) ? await db.user.findUnique({ where: { id: userId } }) : null;
  if (!user) return notFound;
  const counts = {
    foodEntries: await db.foodEntry.count({ where: { userId } }),
    workouts: await db.workout.count({ where: { userId } }),
    media: await db.media.count({ where: { userId } }),
  };
  await deleteUserAccount(userId);
  // Der Eintrag bleibt als Nachweis der Löschung, ohne Inhalte des Kontos.
  await writeAudit(db, {
    adminUserId: admin.id,
    action: "user.delete",
    entityType: "user",
    entityId: userId,
    targetUserId: userId,
    summary: `Konto mit allen Daten gelöscht (${counts.foodEntries} Einträge, ${counts.workouts} Workouts, ${counts.media} Bilder)`,
  });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Konto und alle Daten gelöscht." };
}
