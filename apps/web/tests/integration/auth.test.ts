import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWK } from "jose";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest, readBody, signUp } from "../support/api";
import { resetDatabase } from "../support/db";

// Apples JWKS wird durch einen lokal erzeugten Schlüssel ersetzt; die
// eigentliche Prüfung (Signatur, Aussteller, Audience, Nonce) bleibt echt.
const appleKeys = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/lib/auth/apple", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/apple")>();
  return {
    ...actual,
    verifyAppleIdentityToken: (
      token: string,
      options: Parameters<typeof actual.verifyAppleIdentityToken>[1],
    ) =>
      actual.verifyAppleIdentityToken(token, {
        ...options,
        keys: appleKeys.current as NonNullable<typeof options.keys>,
      }),
  };
});

import { POST as appleSignIn } from "@/app/api/v1/auth/apple/route";
import { POST as logout } from "@/app/api/v1/auth/logout/route";
import { GET as getMe } from "@/app/api/v1/me/route";
import { verifyAppleIdentityToken, AppleTokenError } from "@/lib/auth/apple";
import { authenticateAdmin, LOGIN_MAX_PER_ACCOUNT } from "@/lib/auth/admin-login";
import { syncBootstrapAdmin } from "@/lib/auth/bootstrap-admin";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  createSession,
  findValidSession,
  purgeStaleSessions,
  revokeSession,
  STALE_SESSION_DAYS,
} from "@/lib/auth/session";
import { hashToken } from "@/lib/auth/tokens";
import { db, disconnectDb } from "@/lib/db";

const none = undefined as never;
const BUNDLE_ID = "ch.3pwebquery.fit";

let signingKey: CryptoKey;

async function appleToken(
  overrides: { sub?: string; audience?: string; issuer?: string; nonce?: string; expiresIn?: string } = {},
): Promise<string> {
  const builder = new SignJWT(
    overrides.nonce
      ? { nonce: createHash("sha256").update(overrides.nonce).digest("hex") }
      : {},
  )
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(overrides.issuer ?? "https://appleid.apple.com")
    .setAudience(overrides.audience ?? BUNDLE_ID)
    .setSubject(overrides.sub ?? "001234.abcdef.5678")
    .setIssuedAt()
    .setExpirationTime(overrides.expiresIn ?? "5m");
  return builder.sign(signingKey);
}

beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  signingKey = pair.privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: "test-key", alg: "RS256", use: "sig" };
  appleKeys.current = createLocalJWKSet({ keys: [jwk] });
});

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await disconnectDb();
});

describe("Passwörter", () => {
  it("hasht mit argon2id und prüft korrekt", async () => {
    const hash = await hashPassword("ein-langes-geheimes-passwort");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hash, "ein-langes-geheimes-passwort")).toBe(true);
    expect(await verifyPassword(hash, "falsches-passwort")).toBe(false);
    expect(await verifyPassword("kein-hash", "egal")).toBe(false);
  });
});

describe("Gerätekonto", () => {
  it("legt ein anonymes Konto an und speichert nur den Token-Hash", async () => {
    const { token, userId } = await signUp();
    const session = await db.session.findFirstOrThrow({ where: { userId } });
    expect(session.kind).toBe("DEVICE");
    expect(session.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(session)).not.toContain(token);

    const response = await getMe(apiRequest("GET", "/api/v1/me", { token }), none);
    expect(response.status).toBe(200);
    const body = await readBody<{ profile: { id: string; appleLinked: boolean } }>(response);
    expect(body.profile.id).toBe(userId);
    expect(body.profile.appleLinked).toBe(false);
  });

  it("lehnt fehlende, falsche und widerrufene Tokens mit 401 ab", async () => {
    expect((await getMe(apiRequest("GET", "/api/v1/me"), none)).status).toBe(401);
    expect((await getMe(apiRequest("GET", "/api/v1/me", { token: "falsch" }), none)).status).toBe(401);

    const { token } = await signUp();
    expect((await logout(apiRequest("POST", "/api/v1/auth/logout", { token }), none)).status).toBe(204);
    expect((await getMe(apiRequest("GET", "/api/v1/me", { token }), none)).status).toBe(401);
  });

  it("lehnt abgelaufene Sitzungen ab", async () => {
    const { token, userId } = await signUp();
    await db.session.updateMany({
      where: { userId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await findValidSession(token, "DEVICE")).toBeNull();
  });

  it("räumt nur längst abgelaufene und widerrufene Sitzungen auf", async () => {
    const day = 24 * 60 * 60 * 1000;
    const active = await signUp();
    const recentlyExpired = await signUp();
    const longExpired = await signUp();
    const longRevoked = await signUp();
    await db.session.updateMany({
      where: { userId: recentlyExpired.userId },
      data: { expiresAt: new Date(Date.now() - 5 * day) },
    });
    await db.session.updateMany({
      where: { userId: longExpired.userId },
      data: { expiresAt: new Date(Date.now() - (STALE_SESSION_DAYS + 1) * day) },
    });
    await db.session.updateMany({
      where: { userId: longRevoked.userId },
      data: { revokedAt: new Date(Date.now() - (STALE_SESSION_DAYS + 1) * day) },
    });

    expect(await purgeStaleSessions()).toBe(2);
    expect(await db.session.count({ where: { userId: active.userId } })).toBe(1);
    expect(await db.session.count({ where: { userId: recentlyExpired.userId } })).toBe(1);
    expect(await db.session.count({ where: { userId: longExpired.userId } })).toBe(0);
    expect(await db.session.count({ where: { userId: longRevoked.userId } })).toBe(0);
    expect(await findValidSession(active.token, "DEVICE")).not.toBeNull();
  });

  it("trennt App- und Admin-Sitzungen", async () => {
    const { token } = await signUp();
    expect(await findValidSession(token, "ADMIN")).toBeNull();
    expect(await findValidSession(token, "DEVICE")).not.toBeNull();
  });

  it("begrenzt Anfragen pro Token", async () => {
    const { token } = await signUp();
    let lastStatus = 200;
    // Standard: 120 Anfragen pro Minute und Token.
    for (let index = 0; index < 125 && lastStatus === 200; index += 1) {
      lastStatus = (await getMe(apiRequest("GET", "/api/v1/me", { token }), none)).status;
    }
    expect(lastStatus).toBe(429);
    const limited = await getMe(apiRequest("GET", "/api/v1/me", { token }), none);
    expect(limited.headers.get("retry-after")).toMatch(/^\d+$/);
    const body = await readBody<{ error: { code: string } }>(limited);
    expect(body.error.code).toBe("rate_limited");
  });

  it("sperrt gesperrte Konten für normale Endpunkte aus", async () => {
    const { token, userId } = await signUp();
    await db.user.update({ where: { id: userId }, data: { blockedAt: new Date() } });
    const { GET: pull } = await import("@/app/api/v1/sync/pull/route");
    const blocked = await pull(apiRequest("GET", "/api/v1/sync/pull", { token }), none);
    expect(blocked.status).toBe(403);
    // Auskunft bleibt möglich.
    expect((await getMe(apiRequest("GET", "/api/v1/me", { token }), none)).status).toBe(200);
  });
});

describe("Mit Apple anmelden", () => {
  it("prüft Signatur, Aussteller, Audience, Ablauf und Nonce", async () => {
    const keys = appleKeys.current as never;
    const valid = await appleToken({ nonce: "roh-nonce-123" });
    await expect(
      verifyAppleIdentityToken(valid, { audience: BUNDLE_ID, rawNonce: "roh-nonce-123", keys }),
    ).resolves.toEqual({ sub: "001234.abcdef.5678" });

    await expect(
      verifyAppleIdentityToken(valid, { audience: BUNDLE_ID, rawNonce: "andere-nonce", keys }),
    ).rejects.toBeInstanceOf(AppleTokenError);
    await expect(
      verifyAppleIdentityToken(await appleToken({ audience: "com.fremde.app" }), {
        audience: BUNDLE_ID,
        keys,
      }),
    ).rejects.toBeInstanceOf(AppleTokenError);
    await expect(
      verifyAppleIdentityToken(await appleToken({ issuer: "https://boese.example" }), {
        audience: BUNDLE_ID,
        keys,
      }),
    ).rejects.toBeInstanceOf(AppleTokenError);
    await expect(
      verifyAppleIdentityToken(await appleToken({ expiresIn: "-1m" }), { audience: BUNDLE_ID, keys }),
    ).rejects.toBeInstanceOf(AppleTokenError);

    const other = await generateKeyPair("RS256");
    const forged = await new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer("https://appleid.apple.com")
      .setAudience(BUNDLE_ID)
      .setSubject("x")
      .setExpirationTime("5m")
      .sign(other.privateKey);
    await expect(
      verifyAppleIdentityToken(forged, { audience: BUNDLE_ID, keys }),
    ).rejects.toBeInstanceOf(AppleTokenError);
  });

  it("verknüpft das Konto und stellt es auf einem neuen Gerät wieder her", async () => {
    const first = await signUp();
    const identityToken = await appleToken({ sub: "apple-user-1" });

    const linked = await appleSignIn(
      apiRequest("POST", "/api/v1/auth/apple", { token: first.token, body: { identityToken } }),
      none,
    );
    expect(linked.status).toBe(200);
    expect((await readBody<{ status: string }>(linked)).status).toBe("linked");

    // Neues Gerät: zuerst anonym, dann dieselbe Apple-ID.
    const second = await signUp();
    const conflict = await appleSignIn(
      apiRequest("POST", "/api/v1/auth/apple", { token: second.token, body: { identityToken } }),
      none,
    );
    expect(conflict.status).toBe(409);
    expect((await readBody<{ error: { code: string } }>(conflict)).error.code).toBe(
      "apple_account_exists",
    );

    const restored = await appleSignIn(
      apiRequest("POST", "/api/v1/auth/apple", {
        token: second.token,
        body: { identityToken, mode: "restore" },
      }),
      none,
    );
    expect(restored.status).toBe(200);
    const body = await readBody<{ status: string; token: string; profile: { id: string } }>(restored);
    expect(body.status).toBe("restored");
    expect(body.profile.id).toBe(first.userId);

    // Das alte Token des zweiten Geräts gilt nicht mehr, sein anonymes Konto ist gelöscht.
    expect((await getMe(apiRequest("GET", "/api/v1/me", { token: second.token }), none)).status).toBe(401);
    expect(await db.user.findUnique({ where: { id: second.userId } })).toBeNull();
    const me = await getMe(apiRequest("GET", "/api/v1/me", { token: body.token }), none);
    expect((await readBody<{ profile: { id: string } }>(me)).profile.id).toBe(first.userId);
  });

  it("meldet ohne bestehendes Konto an: neues Konto beim ersten Mal, danach dasselbe", async () => {
    const identityToken = await appleToken({ sub: "apple-user-neu" });
    const created = await appleSignIn(
      apiRequest("POST", "/api/v1/auth/apple", { body: { identityToken } }),
      none,
    );
    expect(created.status).toBe(201);
    const first = await readBody<{ status: string; token: string; profile: { id: string; appleLinked: boolean } }>(created);
    expect(first.status).toBe("created");
    expect(first.profile.appleLinked).toBe(true);
    expect(await findValidSession(first.token, "DEVICE")).not.toBeNull();

    const again = await appleSignIn(
      apiRequest("POST", "/api/v1/auth/apple", { body: { identityToken } }),
      none,
    );
    expect(again.status).toBe(200);
    const second = await readBody<{ status: string; token: string; profile: { id: string } }>(again);
    expect(second.status).toBe("restored");
    expect(second.profile.id).toBe(first.profile.id);
    expect(second.token).not.toBe(first.token);
    expect(await db.user.count()).toBe(1);
  });

  it("lehnt ungültige Identity-Tokens mit 401 ab", async () => {
    const { token } = await signUp();
    const response = await appleSignIn(
      apiRequest("POST", "/api/v1/auth/apple", {
        token,
        body: { identityToken: "das.ist.kein.gueltiges.token-aber-lang-genug" },
      }),
      none,
    );
    expect(response.status).toBe(401);
  });
});

describe("Admin-Konto aus den Variablen", () => {
  const email = "betrieb@example.ch";
  const first = "erstes-passwort-123";
  const second = "zweites-passwort-456";
  const login = (password: string) => authenticateAdmin(email, password, "test-client");

  it("legt das Konto an und lässt es bei unveränderter Variable in Ruhe", async () => {
    expect(await syncBootstrapAdmin(db, {})).toBe("skipped");
    expect(await syncBootstrapAdmin(db, { email: "Betrieb@Example.ch", password: first })).toBe(
      "created",
    );
    expect((await login(first)).ok).toBe(true);
    expect(await syncBootstrapAdmin(db, { email, password: first })).toBe("unchanged");
    expect(await db.adminUser.count()).toBe(1);
  });

  it("übernimmt ein in Railway geändertes Passwort und beendet alte Sitzungen", async () => {
    await syncBootstrapAdmin(db, { email, password: first });
    const admin = await db.adminUser.findUniqueOrThrow({ where: { email } });
    const { token } = await createSession({ kind: "ADMIN", adminUserId: admin.id });
    // Fehlversuche mit dem neuen Passwort sperren das Konto beinahe.
    for (let attempt = 0; attempt < LOGIN_MAX_PER_ACCOUNT; attempt += 1) await login(second);

    expect(await syncBootstrapAdmin(db, { email, password: second })).toBe("password_reset");

    expect((await login(second)).ok).toBe(true);
    expect((await login(first)).ok).toBe(false);
    expect(await findValidSession(token, "ADMIN")).toBeNull();
    expect(await db.auditLog.count({ where: { action: "auth.password_reset" } })).toBe(1);
    // Ein weiteres Deployment mit derselben Variable ändert nichts mehr.
    expect(await syncBootstrapAdmin(db, { email, password: second })).toBe("unchanged");
  });

  it("behält ein im Admin geändertes Passwort, solange die Variable gleich bleibt", async () => {
    await syncBootstrapAdmin(db, { email, password: first });
    await db.adminUser.update({
      where: { email },
      data: { passwordHash: await hashPassword("im-admin-geaendert-789") },
    });

    expect(await syncBootstrapAdmin(db, { email, password: first })).toBe("unchanged");
    expect((await login("im-admin-geaendert-789")).ok).toBe(true);
    expect((await login(first)).ok).toBe(false);
  });

  it("gleicht ein Konto ab, das vor dieser Regel angelegt wurde", async () => {
    await db.adminUser.create({
      data: { email, name: "Administrator", passwordHash: await hashPassword(first) },
    });
    // Variable passt zum Passwort: nur merken.
    expect(await syncBootstrapAdmin(db, { email, password: first })).toBe("unchanged");
    expect(
      (await db.adminUser.findUniqueOrThrow({ where: { email } })).envPasswordHash,
    ).not.toBeNull();

    await db.adminUser.update({ where: { email }, data: { envPasswordHash: null } });
    // Variable passt nicht: Sie wurde in Railway geändert und gilt.
    expect(await syncBootstrapAdmin(db, { email, password: second })).toBe("password_reset");
    expect((await login(second)).ok).toBe(true);
  });
});

describe("Admin-Login", () => {
  beforeEach(async () => {
    await db.adminUser.create({
      data: {
        email: "admin@fit.test",
        name: "Admin",
        passwordHash: await hashPassword("richtiges-passwort-123"),
      },
    });
  });

  it("akzeptiert korrekte Zugangsdaten unabhängig von Gross- und Kleinschreibung der E-Mail", async () => {
    const result = await authenticateAdmin(" Admin@Fit.Test ", "richtiges-passwort-123", "client-a");
    expect(result.ok).toBe(true);
    const admin = await db.adminUser.findUniqueOrThrow({ where: { email: "admin@fit.test" } });
    expect(admin.lastLoginAt).not.toBeNull();
  });

  it("verrät nicht, ob ein Konto existiert", async () => {
    const wrongPassword = await authenticateAdmin("admin@fit.test", "falsch", "client-b");
    const unknownAccount = await authenticateAdmin("niemand@fit.test", "falsch", "client-b");
    expect(wrongPassword).toEqual({ ok: false, reason: "invalid_credentials" });
    expect(unknownAccount).toEqual({ ok: false, reason: "invalid_credentials" });
  });

  it("sperrt nach zu vielen Fehlversuchen, auch mit richtigem Passwort", async () => {
    for (let attempt = 0; attempt < LOGIN_MAX_PER_ACCOUNT; attempt += 1) {
      const result = await authenticateAdmin("admin@fit.test", "falsch", `client-${attempt}`);
      expect(result).toEqual({ ok: false, reason: "invalid_credentials" });
    }
    const locked = await authenticateAdmin("admin@fit.test", "richtiges-passwort-123", "client-x");
    expect(locked.ok).toBe(false);
    expect(locked).toMatchObject({ reason: "rate_limited" });
  });

  it("lehnt deaktivierte Admins ab und widerruft Sitzungen", async () => {
    const admin = await db.adminUser.findUniqueOrThrow({ where: { email: "admin@fit.test" } });
    const { token, session } = await createSession({ kind: "ADMIN", adminUserId: admin.id });
    expect(await findValidSession(token, "ADMIN")).not.toBeNull();
    await revokeSession(session.id);
    expect(await findValidSession(token, "ADMIN")).toBeNull();

    await db.adminUser.update({ where: { id: admin.id }, data: { disabledAt: new Date() } });
    const result = await authenticateAdmin("admin@fit.test", "richtiges-passwort-123", "client-y");
    expect(result).toEqual({ ok: false, reason: "invalid_credentials" });
  });
});
