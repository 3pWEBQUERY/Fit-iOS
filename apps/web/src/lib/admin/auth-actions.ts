"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { writeAudit } from "@/lib/admin/audit";
import { endAdminSession, getAdmin, requestClientKey, startAdminSession } from "@/lib/auth/admin";
import { authenticateAdmin } from "@/lib/auth/admin-login";
import { db } from "@/lib/db";

export type LoginState = { error: string | null; email: string };

const schema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(500),
});

export async function loginAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "");
  const parsed = schema.safeParse({ email, password: formData.get("password") ?? "" });
  if (!parsed.success) {
    return { error: "Bitte gib E-Mail-Adresse und Passwort ein.", email };
  }

  const result = await authenticateAdmin(
    parsed.data.email,
    parsed.data.password,
    await requestClientKey(),
  );
  if (!result.ok) {
    if (result.reason === "rate_limited") {
      const minutes = Math.max(1, Math.ceil(result.retryAfterSeconds / 60));
      return {
        error: `Zu viele Anmeldeversuche. Bitte versuche es in ${minutes} Minute${minutes === 1 ? "" : "n"} erneut.`,
        email,
      };
    }
    return { error: "E-Mail-Adresse oder Passwort ist falsch.", email };
  }

  await startAdminSession(result.admin);
  await writeAudit(db, {
    adminUserId: result.admin.id,
    action: "auth.login",
    entityType: "adminUser",
    entityId: result.admin.id,
    summary: "Anmeldung im Admin",
  });
  redirect("/admin");
}

export async function logoutAction(): Promise<void> {
  const context = await getAdmin();
  if (context) {
    await writeAudit(db, {
      adminUserId: context.admin.id,
      action: "auth.logout",
      entityType: "adminUser",
      entityId: context.admin.id,
      summary: "Abmeldung im Admin",
    });
  }
  await endAdminSession();
  redirect("/admin/login");
}
