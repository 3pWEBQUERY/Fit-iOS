import { createHash, randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import type { User } from "@/generated/prisma/client";
import { hashPassword, verifyAgainstDummy, verifyPassword } from "@/lib/auth/password";
import { createSession, revokeAllSessions } from "@/lib/auth/session";
import { APP_NAME } from "@/lib/brand";
import { db } from "@/lib/db";
import { isMailConfigured, mailer } from "@/lib/mail";
import { consumeRateLimit, resetRateLimit } from "@/lib/rate-limit";

export const USER_PASSWORD_MIN_LENGTH = 8;
export const USER_LOGIN_WINDOW_SECONDS = 15 * 60;
export const USER_LOGIN_MAX_PER_ACCOUNT = 5;
export const USER_LOGIN_MAX_PER_CLIENT = 30;
export const RESET_CODE_MINUTES = 15;
export const RESET_MAX_ATTEMPTS = 5;

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const passwordSchema = z.string().min(USER_PASSWORD_MIN_LENGTH).max(200);
export const credentialsSchema = z.object({ email: emailSchema, password: passwordSchema });

export type UserAuthResult =
  | { ok: true; user: User }
  | { ok: false; reason: "invalid_credentials" }
  | { ok: false; reason: "rate_limited"; retryAfterSeconds: number };

const accountKey = (email: string) => `user-login:account:${email}`;

/**
 * Legt ein Konto mit E-Mail und Passwort an oder hängt die Zugangsdaten an ein
 * bestehendes (anonymes) Konto.
 */
export async function registerUser(input: {
  email: string;
  password: string;
  existingUser?: User;
}): Promise<User | "email_taken" | "already_has_email"> {
  if (input.existingUser?.email) return "already_has_email";
  if (await db.user.findUnique({ where: { email: input.email } })) return "email_taken";
  const data = {
    email: input.email,
    passwordHash: await hashPassword(input.password),
    passwordChangedAt: new Date(),
  };
  try {
    return input.existingUser
      ? await db.user.update({ where: { id: input.existingUser.id }, data })
      : await db.user.create({ data: { id: randomUUID(), ...data } });
  } catch (error) {
    // Gleichzeitige Registrierung mit derselben Adresse.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      return "email_taken";
    }
    throw error;
  }
}

/** Prüft E-Mail und Passwort. Fehlversuche sind pro Konto und pro Client begrenzt. */
export async function authenticateUser(
  email: string,
  password: string,
  client: string,
): Promise<UserAuthResult> {
  const perClient = await consumeRateLimit(
    `user-login:client:${client}`,
    USER_LOGIN_MAX_PER_CLIENT,
    USER_LOGIN_WINDOW_SECONDS,
  );
  if (!perClient.allowed) {
    return { ok: false, reason: "rate_limited", retryAfterSeconds: perClient.retryAfterSeconds };
  }
  const perAccount = await consumeRateLimit(
    accountKey(email),
    USER_LOGIN_MAX_PER_ACCOUNT,
    USER_LOGIN_WINDOW_SECONDS,
  );
  if (!perAccount.allowed) {
    return { ok: false, reason: "rate_limited", retryAfterSeconds: perAccount.retryAfterSeconds };
  }

  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.passwordHash || user.deletedAt) {
    // Gleiche Antwortzeit, damit sich nicht erraten lässt, ob es das Konto gibt.
    await verifyAgainstDummy(password);
    return { ok: false, reason: "invalid_credentials" };
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    return { ok: false, reason: "invalid_credentials" };
  }
  await resetRateLimit(accountKey(email));
  return { ok: true, user };
}

function hashCode(userId: string, code: string): string {
  return createHash("sha256").update(`${userId}:${code}`).digest("hex");
}

/**
 * Sendet einen sechsstelligen Code an die Adresse, falls es dazu ein Konto mit
 * Passwort gibt. Verrät dem Aufrufer nicht, ob das der Fall ist.
 */
export async function requestPasswordReset(email: string): Promise<"sent" | "mail_unavailable"> {
  if (!isMailConfigured()) return "mail_unavailable";
  const user = await db.user.findUnique({ where: { email } });
  if (!user || user.deletedAt) return "sent";

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.$transaction([
    db.passwordReset.deleteMany({ where: { userId: user.id } }),
    db.passwordReset.create({
      data: {
        userId: user.id,
        codeHash: hashCode(user.id, code),
        expiresAt: new Date(Date.now() + RESET_CODE_MINUTES * 60 * 1000),
      },
    }),
  ]);
  await mailer.send({
    to: email,
    subject: `Dein Code für ${APP_NAME}: ${code}`,
    text: [
      `Dein Code zum Zurücksetzen des Passworts lautet: ${code}`,
      "",
      `Er ist ${RESET_CODE_MINUTES} Minuten gültig. Gib ihn in der App ein und wähle ein neues Passwort.`,
      "",
      "Hast du das nicht angefordert, kannst du diese E-Mail ignorieren. Dein Passwort bleibt unverändert.",
    ].join("\n"),
  });
  return "sent";
}

/** Setzt mit gültigem Code ein neues Passwort und beendet alle Sitzungen des Kontos. */
export async function resetPassword(input: {
  email: string;
  code: string;
  password: string;
}): Promise<User | null> {
  const user = await db.user.findUnique({ where: { email: input.email } });
  if (!user || user.deletedAt) return null;
  const reset = await db.passwordReset.findFirst({
    where: { userId: user.id, usedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!reset || reset.expiresAt.getTime() <= Date.now() || reset.attempts >= RESET_MAX_ATTEMPTS) {
    return null;
  }
  if (reset.codeHash !== hashCode(user.id, input.code)) {
    await db.passwordReset.update({
      where: { id: reset.id },
      data: { attempts: { increment: 1 } },
    });
    return null;
  }

  const [updated] = await db.$transaction([
    db.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(input.password), passwordChangedAt: new Date() },
    }),
    db.passwordReset.update({ where: { id: reset.id }, data: { usedAt: new Date() } }),
  ]);
  await revokeAllSessions({ userId: user.id });
  await resetRateLimit(accountKey(input.email));
  return updated;
}

/** Neue Gerätesitzung samt Antwortformat der Anmelde-Endpunkte. */
export async function startUserSession(user: User, userAgent: string | null) {
  return createSession({ kind: "DEVICE", userId: user.id, userAgent });
}
