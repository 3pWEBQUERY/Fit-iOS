import { connect, type ClientHttp2Session } from "node:http2";
import { importPKCS8, SignJWT } from "jose";
import type { PushEnvironment } from "@/generated/prisma/client";
import { env } from "@/lib/env";

export type PushKind = "post" | "duel_invite" | "duel_accepted" | "follow";

/** Inhalt einer Mitteilung, wie die iOS-App ihn erhält. */
export type PushPayload = {
  aps: { alert: { title: string; body: string }; sound: "default" };
  kind: PushKind;
  postId?: string;
  duelId?: string;
  userId?: string;
};

export type PushTarget = { token: string; environment: PushEnvironment };

export type PushOutcome =
  | { ok: true }
  /** `gone`: Das Gerät ist nicht mehr registriert; das Token wird entfernt. */
  | { ok: false; gone: boolean; status: number; reason: string | null };

/** APNs-Server je Umgebung. Als Objekt exportiert, damit Tests einen lokalen Server einsetzen können. */
export const apnsOrigins: Record<PushEnvironment, string> = {
  SANDBOX: "https://api.sandbox.push.apple.com",
  PRODUCTION: "https://api.push.apple.com",
};

/** Apple verlangt ein höchstens 60 Minuten altes Token und höchstens eines pro 20 Minuten. */
const PROVIDER_TOKEN_TTL_MS = 45 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
/** Nicht zugestellte Mitteilungen verfallen bei Apple nach einem Tag. */
const EXPIRATION_SECONDS = 24 * 60 * 60;
const GONE_REASONS = new Set(["BadDeviceToken", "Unregistered"]);

/** `true`, wenn der Versand eingerichtet ist (APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY). */
export function isPushConfigured(): boolean {
  const config = env();
  return Boolean(config.APNS_KEY_ID && config.APNS_TEAM_ID && config.APNS_PRIVATE_KEY);
}

let cachedToken: { value: string; keyId: string; teamId: string; issuedAt: number } | undefined;

/**
 * Provider-Token für APNs (JWT, ES256). Wird zwischengespeichert, weil Apple
 * zu häufig erneuerte Tokens ablehnt.
 */
export async function providerToken(now: number = Date.now()): Promise<string> {
  const config = env();
  if (!config.APNS_KEY_ID || !config.APNS_TEAM_ID || !config.APNS_PRIVATE_KEY) {
    throw new Error("Push-Mitteilungen sind nicht eingerichtet.");
  }
  if (
    cachedToken &&
    cachedToken.keyId === config.APNS_KEY_ID &&
    cachedToken.teamId === config.APNS_TEAM_ID &&
    now - cachedToken.issuedAt < PROVIDER_TOKEN_TTL_MS
  ) {
    return cachedToken.value;
  }
  // In Umgebungsvariablen stehen Zeilenumbrüche oft als Zeichenfolge «\n».
  const pem = config.APNS_PRIVATE_KEY.replace(/\\n/g, "\n");
  const key = await importPKCS8(pem, "ES256");
  const value = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: config.APNS_KEY_ID })
    .setIssuer(config.APNS_TEAM_ID)
    .setIssuedAt(Math.floor(now / 1000))
    .sign(key);
  cachedToken = { value, keyId: config.APNS_KEY_ID, teamId: config.APNS_TEAM_ID, issuedAt: now };
  return value;
}

/** Nur für Tests: verwirft das zwischengespeicherte Provider-Token. */
export function resetProviderTokenCache(): void {
  cachedToken = undefined;
}

const sessions = new Map<string, ClientHttp2Session>();

/** Eine HTTP/2-Verbindung pro APNs-Host; Apple empfiehlt, sie offen zu halten. */
function sessionFor(origin: string): ClientHttp2Session {
  const existing = sessions.get(origin);
  if (existing && !existing.closed && !existing.destroyed) return existing;
  const session = connect(origin);
  const forget = () => {
    if (sessions.get(origin) === session) sessions.delete(origin);
  };
  session.on("close", forget);
  session.on("goaway", forget);
  session.on("error", (error) => {
    forget();
    console.error(`APNs-Verbindung zu ${origin} unterbrochen`, error);
  });
  // Die Verbindung allein soll den Prozess nicht am Beenden hindern.
  session.unref();
  sessions.set(origin, session);
  return session;
}

function post(
  origin: string,
  path: string,
  headers: Record<string, string>,
  body: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const request = sessionFor(origin).request({ ":method": "POST", ":path": path, ...headers });
    let status = 0;
    let text = "";
    request.setEncoding("utf8");
    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
      request.close();
      reject(new Error("Zeitüberschreitung beim Senden an APNs."));
    });
    request.on("response", (responseHeaders) => {
      status = Number(responseHeaders[":status"] ?? 0);
    });
    request.on("data", (chunk: string) => {
      text += chunk;
    });
    request.on("end", () => resolve({ status, body: text }));
    request.on("error", reject);
    request.end(body);
  });
}

function reasonOf(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === "object" && parsed !== null && "reason" in parsed) {
      return typeof parsed.reason === "string" ? parsed.reason : null;
    }
  } catch {
    // Kein JSON: Der Statuscode genügt.
  }
  return null;
}

/**
 * Versand über die HTTP/2-API des Apple Push Notification service.
 * Als Objekt exportiert, damit Tests den Versand ersetzen können.
 */
export const pushSender = {
  async send(target: PushTarget, payload: PushPayload): Promise<PushOutcome> {
    const config = env();
    const token = await providerToken();
    const response = await post(
      apnsOrigins[target.environment],
      `/3/device/${target.token}`,
      {
        authorization: `bearer ${token}`,
        "apns-topic": config.APPLE_BUNDLE_ID,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-expiration": String(Math.floor(Date.now() / 1000) + EXPIRATION_SECONDS),
        "content-type": "application/json",
      },
      JSON.stringify(payload),
    );
    if (response.status === 200) return { ok: true };
    const reason = reasonOf(response.body);
    return {
      ok: false,
      gone: response.status === 410 || (reason !== null && GONE_REASONS.has(reason)),
      status: response.status,
      reason,
    };
  },
};
