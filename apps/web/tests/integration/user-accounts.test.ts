import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest, readBody, signUp } from "../support/api";
import { resetDatabase } from "../support/db";
import { POST as login } from "@/app/api/v1/auth/login/route";
import { POST as forgot } from "@/app/api/v1/auth/password/forgot/route";
import { POST as reset } from "@/app/api/v1/auth/password/reset/route";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { GET as getMe } from "@/app/api/v1/me/route";
import { findValidSession } from "@/lib/auth/session";
import { RESET_MAX_ATTEMPTS, USER_LOGIN_MAX_PER_ACCOUNT } from "@/lib/auth/user-accounts";
import { db, disconnectDb } from "@/lib/db";
import * as mail from "@/lib/mail";

const none = undefined as never;
const email = "lena@example.ch";
const password = "ein-gutes-passwort";

type Session = { token: string; profile: { id: string; email: string | null; hasPassword: boolean } };
type Failure = { error: { code: string; message: string } };

const post = (
  handler: (request: Request, context: never) => Promise<Response>,
  path: string,
  body: unknown,
  options: { token?: string; ip?: string } = {},
) => handler(apiRequest("POST", path, { body, ...options }), none);

const signIn = (body: unknown, ip?: string) => post(login, "/api/v1/auth/login", body, { ip });

/** Fängt versendete E-Mails ab und liefert den Code aus der letzten. */
function captureMail() {
  const sent: mail.Mail[] = [];
  vi.spyOn(mail, "isMailConfigured").mockReturnValue(true);
  vi.spyOn(mail.mailer, "send").mockImplementation(async (message) => {
    sent.push(message);
  });
  return { sent, code: () => /\b(\d{6})\b/.exec(sent.at(-1)?.text ?? "")?.[1] ?? "" };
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetDatabase();
});

afterAll(async () => {
  await disconnectDb();
});

describe("Registrieren mit E-Mail und Passwort", () => {
  it("legt ein Konto an, speichert nur den Hash und meldet das Gerät an", async () => {
    const response = await post(register, "/api/v1/auth/register", {
      email: "  Lena@Example.CH ",
      password,
    });
    expect(response.status).toBe(201);
    const body = await readBody<Session>(response);
    expect(body.profile.email).toBe(email);
    expect(body.profile.hasPassword).toBe(true);
    expect(await findValidSession(body.token, "DEVICE")).not.toBeNull();

    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.passwordHash).not.toContain(password);
    expect((await getMe(apiRequest("GET", "/api/v1/me", { token: body.token }), none)).status).toBe(200);
  });

  it("lehnt vergebene Adressen, ungültige Adressen und kurze Passwörter ab", async () => {
    await post(register, "/api/v1/auth/register", { email, password });
    const taken = await post(register, "/api/v1/auth/register", { email: "LENA@example.ch", password });
    expect(taken.status).toBe(409);
    expect((await readBody<Failure>(taken)).error.code).toBe("email_taken");

    expect((await post(register, "/api/v1/auth/register", { email: "keine-adresse", password })).status).toBe(422);
    expect((await post(register, "/api/v1/auth/register", { email: "neu@example.ch", password: "kurz" })).status).toBe(422);
    expect(await db.user.count()).toBe(1);
  });

  it("hängt die Zugangsdaten an ein bestehendes anonymes Konto", async () => {
    const anonymous = await signUp();
    const response = await post(register, "/api/v1/auth/register", { email, password }, { token: anonymous.token });
    expect(response.status).toBe(200);
    const body = await readBody<Session>(response);
    expect(body.profile.id).toBe(anonymous.userId);
    expect(body.profile.email).toBe(email);
    expect(await db.user.count()).toBe(1);

    const second = await post(register, "/api/v1/auth/register", { email: "andere@example.ch", password }, { token: anonymous.token });
    expect((await readBody<Failure>(second)).error.code).toBe("already_has_email");
  });
});

describe("Anmelden mit E-Mail und Passwort", () => {
  beforeEach(async () => {
    await post(register, "/api/v1/auth/register", { email, password });
  });

  it("gibt für gültige Zugangsdaten ein neues Token für dasselbe Konto zurück", async () => {
    const response = await signIn({ email: "Lena@example.ch", password });
    expect(response.status).toBe(200);
    const body = await readBody<Session>(response);
    expect(body.profile.email).toBe(email);
    expect(await findValidSession(body.token, "DEVICE")).not.toBeNull();
  });

  it("verrät nicht, ob ein Konto existiert", async () => {
    const wrong = await signIn({ email, password: "falsches-passwort" });
    const unknown = await signIn({ email: "niemand@example.ch", password });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await readBody<Failure>(wrong)).toEqual(await readBody<Failure>(unknown));
  });

  it("sperrt nach zu vielen Fehlversuchen, auch mit richtigem Passwort", async () => {
    for (let attempt = 0; attempt < USER_LOGIN_MAX_PER_ACCOUNT; attempt += 1) {
      await signIn({ email, password: "falsches-passwort" });
    }
    const locked = await signIn({ email, password });
    expect(locked.status).toBe(429);
    expect(locked.headers.get("retry-after")).toMatch(/^\d+$/);
  });

  it("lässt anonyme Konten und Apple-Konten ohne Passwort nicht per E-Mail herein", async () => {
    const anonymous = await signUp();
    await db.user.update({ where: { id: anonymous.userId }, data: { email: "ohne@example.ch" } });
    expect((await signIn({ email: "ohne@example.ch", password })).status).toBe(401);
  });
});

describe("Passwort vergessen", () => {
  beforeEach(async () => {
    await post(register, "/api/v1/auth/register", { email, password });
  });

  it("meldet ehrlich, wenn kein E-Mail-Versand eingerichtet ist", async () => {
    const response = await post(forgot, "/api/v1/auth/password/forgot", { email });
    expect(response.status).toBe(503);
    expect((await readBody<Failure>(response)).error.code).toBe("mail_unavailable");
  });

  it("sendet einen Code, setzt das Passwort und beendet alte Sitzungen", async () => {
    const outbox = captureMail();
    const before = await readBody<Session>(await signIn({ email, password }));

    const requested = await post(forgot, "/api/v1/auth/password/forgot", { email });
    expect(requested.status).toBe(200);
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0].to).toBe(email);
    expect(outbox.code()).toMatch(/^\d{6}$/);
    // Der Code liegt nur als Hash in der Datenbank.
    expect((await db.passwordReset.findFirstOrThrow()).codeHash).not.toContain(outbox.code());

    const done = await post(reset, "/api/v1/auth/password/reset", {
      email,
      code: outbox.code(),
      password: "neues-passwort-2026",
    });
    expect(done.status).toBe(200);
    const after = await readBody<Session>(done);
    expect(await findValidSession(after.token, "DEVICE")).not.toBeNull();
    expect(await findValidSession(before.token, "DEVICE")).toBeNull();

    expect((await signIn({ email, password })).status).toBe(401);
    expect((await signIn({ email, password: "neues-passwort-2026" })).status).toBe(200);
    // Ein Code gilt nur einmal.
    const reused = await post(reset, "/api/v1/auth/password/reset", {
      email,
      code: outbox.code(),
      password: "noch-ein-passwort",
    });
    expect(reused.status).toBe(400);
  });

  it("antwortet für unbekannte Adressen gleich und sendet nichts", async () => {
    const outbox = captureMail();
    const response = await post(forgot, "/api/v1/auth/password/forgot", { email: "niemand@example.ch" });
    expect(response.status).toBe(200);
    expect(outbox.sent).toHaveLength(0);
  });

  it("lehnt falsche und abgelaufene Codes ab und sperrt nach zu vielen Versuchen", async () => {
    const outbox = captureMail();
    await post(forgot, "/api/v1/auth/password/forgot", { email });
    const code = outbox.code();
    const wrongCode = code === "000000" ? "111111" : "000000";
    const attempt = (value: string) =>
      post(reset, "/api/v1/auth/password/reset", { email, code: value, password: "neues-passwort-2026" });

    for (let index = 0; index < RESET_MAX_ATTEMPTS; index += 1) {
      const wrong = await attempt(wrongCode);
      expect(wrong.status).toBe(400);
      expect((await readBody<Failure>(wrong)).error.code).toBe("invalid_code");
    }
    // Nach zu vielen Fehlversuchen hilft auch der richtige Code nicht mehr.
    expect((await attempt(code)).status).toBe(400);

    await db.passwordReset.deleteMany();
    await db.rateLimit.deleteMany();
    await post(forgot, "/api/v1/auth/password/forgot", { email });
    await db.passwordReset.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await attempt(outbox.code())).status).toBe(400);
    expect((await signIn({ email, password })).status).toBe(200);
  });

  it("begrenzt die Anzahl Codes pro Adresse", async () => {
    captureMail();
    const statuses: number[] = [];
    for (let index = 0; index < 4; index += 1) {
      statuses.push((await post(forgot, "/api/v1/auth/password/forgot", { email })).status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});
