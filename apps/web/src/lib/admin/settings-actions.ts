"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminMutation } from "@/lib/admin/action";
import { writeAudit } from "@/lib/admin/audit";
import type { ActionResult } from "@/lib/admin/resource-actions";
import { requireAdmin } from "@/lib/auth/admin";
import { MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from "@/lib/auth/password";
import { db } from "@/lib/db";
import { SITE_SETTING_KEYS } from "@/lib/site-settings-keys";

const settingsSchema = z.object({
  appStoreUrl: z
    .string()
    .trim()
    .max(300)
    .refine((value) => {
      if (value === "") return true;
      try {
        const url = new URL(value);
        return url.protocol === "https:" && url.hostname === "apps.apple.com";
      } catch {
        return false;
      }
    }, "Der App-Store-Link muss mit https://apps.apple.com/ beginnen."),
  contactEmail: z
    .string()
    .trim()
    .max(254)
    .refine((value) => value === "" || z.email().safeParse(value).success, "Die Kontaktadresse ist keine gültige E-Mail-Adresse."),
  operatorName: z.string().trim().max(200),
  operatorAddress: z.string().trim().max(500),
});

/** Speichert die Site-Einstellungen (App-Store-Link, Kontakt, Betreiberangaben). */
export async function saveSettings(formData: FormData): Promise<ActionResult> {
  const parsed = settingsSchema.safeParse({
    appStoreUrl: formData.get("appStoreUrl") ?? "",
    contactEmail: formData.get("contactEmail") ?? "",
    operatorName: formData.get("operatorName") ?? "",
    operatorAddress: formData.get("operatorAddress") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Ungültige Eingabe." };
  }

  await adminMutation({
    action: "siteSetting.update",
    entityType: "siteSetting",
    run: async (tx, admin) => {
      const before = await tx.siteSetting.findMany();
      for (const key of Object.values(SITE_SETTING_KEYS)) {
        const value = parsed.data[key];
        await tx.siteSetting.upsert({
          where: { key },
          create: { key, value, updatedByAdminId: admin.admin.id },
          update: { value, updatedByAdminId: admin.admin.id },
        });
      }
      return {
        result: null,
        summary: "Site-Einstellungen geändert",
        before: Object.fromEntries(before.map((row) => [row.key, row.value])),
        after: parsed.data,
      };
    },
  });
  revalidatePath("/", "layout");
  return { ok: true, message: "Einstellungen gespeichert." };
}

const passwordSchema = z
  .object({
    current: z.string().min(1, "Bitte gib dein aktuelles Passwort ein."),
    next: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Das neue Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`)
      .max(200),
    repeat: z.string(),
  })
  .refine((value) => value.next === value.repeat, "Die beiden neuen Passwörter stimmen nicht überein.");

/** Ändert das eigene Passwort und meldet alle anderen Admin-Sitzungen ab. */
export async function changePassword(formData: FormData): Promise<ActionResult> {
  const { admin, session } = await requireAdmin();
  const parsed = passwordSchema.safeParse({
    current: formData.get("current") ?? "",
    next: formData.get("next") ?? "",
    repeat: formData.get("repeat") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Ungültige Eingabe." };
  }
  if (!(await verifyPassword(admin.passwordHash, parsed.data.current))) {
    return { ok: false, message: "Das aktuelle Passwort ist falsch." };
  }

  await db.adminUser.update({
    where: { id: admin.id },
    data: { passwordHash: await hashPassword(parsed.data.next) },
  });
  await db.session.updateMany({
    where: { adminUserId: admin.id, revokedAt: null, id: { not: session.id } },
    data: { revokedAt: new Date() },
  });
  await writeAudit(db, {
    adminUserId: admin.id,
    action: "auth.passwordChange",
    entityType: "adminUser",
    entityId: admin.id,
    summary: "Admin-Passwort geändert",
  });
  return { ok: true, message: "Passwort geändert. Andere Sitzungen wurden abgemeldet." };
}
