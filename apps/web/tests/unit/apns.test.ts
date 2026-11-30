import { generateKeyPairSync } from "node:crypto";
import {
  createServer,
  type Http2Server,
  type IncomingHttpHeaders,
  type ServerHttp2Session,
} from "node:http2";
import type { AddressInfo } from "node:net";
import { decodeProtectedHeader, importSPKI, jwtVerify } from "jose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import {
  apnsOrigins,
  isPushConfigured,
  providerToken,
  pushSender,
  resetProviderTokenCache,
  type PushPayload,
} from "@/lib/push/apns";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
const NAMES = ["APNS_KEY_ID", "APNS_TEAM_ID", "APNS_PRIVATE_KEY"] as const;
const CONFIG = { APNS_KEY_ID: "ABC123DEFG", APNS_TEAM_ID: "TEAM123456", APNS_PRIVATE_KEY: privatePem };

function configure(values: Partial<Record<(typeof NAMES)[number], string>>) {
  for (const name of NAMES) delete process.env[name];
  Object.assign(process.env, values);
  resetEnvCache();
  resetProviderTokenCache();
}

beforeEach(() => configure({}));
afterEach(() => configure({}));

describe("APNs-Konfiguration", () => {
  it("gilt nur mit allen drei Werten als eingerichtet; leere Werte zählen nicht", async () => {
    expect(isPushConfigured()).toBe(false);
    configure({ ...CONFIG, APNS_PRIVATE_KEY: "  " });
    expect(isPushConfigured()).toBe(false);
    await expect(providerToken()).rejects.toThrow("nicht eingerichtet");
    configure(CONFIG);
    expect(isPushConfigured()).toBe(true);
  });

  it("signiert das Provider-Token mit ES256 und akzeptiert «\\n» im Schlüssel", async () => {
    configure({ ...CONFIG, APNS_PRIVATE_KEY: privatePem.trim().replace(/\n/g, "\\n") });
    const now = Date.UTC(2026, 10, 29, 12, 0, 0);
    const token = await providerToken(now);

    expect(decodeProtectedHeader(token)).toEqual({ alg: "ES256", kid: "ABC123DEFG" });
    const { payload } = await jwtVerify(token, await importSPKI(publicPem, "ES256"), {
      issuer: "TEAM123456",
      currentDate: new Date(now),
    });
    expect(payload.iat).toBe(now / 1000);
  });

  it("verwendet das Token 45 Minuten lang und erneuert es danach", async () => {
    configure(CONFIG);
    const start = Date.UTC(2026, 10, 29, 12, 0, 0);
    const first = await providerToken(start);
    expect(await providerToken(start + 44 * 60 * 1000)).toBe(first);
    const renewed = await providerToken(start + 46 * 60 * 1000);
    expect(renewed).not.toBe(first);

    // Ein anderer Schlüssel in der Konfiguration gilt sofort.
    Object.assign(process.env, { APNS_KEY_ID: "ZZZ999YYYX" });
    resetEnvCache();
    expect(decodeProtectedHeader(await providerToken(start + 47 * 60 * 1000)).kid).toBe("ZZZ999YYYX");
  });
});

describe("Versand über HTTP/2", () => {
  // Lokaler HTTP/2-Server anstelle von Apple: Er antwortet je nach Geräte-Token.
  const received: { headers: IncomingHttpHeaders; body: string }[] = [];
  const original = { ...apnsOrigins };
  const connections = new Set<ServerHttp2Session>();
  let server: Http2Server;

  beforeAll(async () => {
    server = createServer();
    server.on("session", (session) => connections.add(session));
    server.on("stream", (stream, headers) => {
      let body = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk: string) => {
        body += chunk;
      });
      stream.on("end", () => {
        received.push({ headers, body });
        const token = String(headers[":path"]).split("/").pop();
        if (token === "ok") {
          stream.respond({ ":status": 200 });
          stream.end();
        } else if (token === "gone") {
          stream.respond({ ":status": 410, "content-type": "application/json" });
          stream.end(JSON.stringify({ reason: "Unregistered", timestamp: 1 }));
        } else if (token === "bad") {
          stream.respond({ ":status": 400, "content-type": "application/json" });
          stream.end(JSON.stringify({ reason: "BadDeviceToken" }));
        } else {
          stream.respond({ ":status": 429, "content-type": "application/json" });
          stream.end(JSON.stringify({ reason: "TooManyRequests" }));
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    apnsOrigins.SANDBOX = origin;
    apnsOrigins.PRODUCTION = origin;
  });

  afterAll(async () => {
    Object.assign(apnsOrigins, original);
    // Der Versand hält seine Verbindung offen; der Testserver beendet sie.
    for (const connection of connections) connection.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const payload: PushPayload = {
    aps: { alert: { title: "Alice", body: "folgt dir jetzt" }, sound: "default" },
    kind: "follow",
    userId: "7b0d6f0e-6c1f-4b0e-9d54-2f0f8f1c2a11",
  };

  it("sendet Mitteilung, Thema und Provider-Token und deutet die Antworten", async () => {
    configure(CONFIG);
    received.length = 0;

    expect(await pushSender.send({ token: "ok", environment: "SANDBOX" }, payload)).toEqual({ ok: true });
    const [request] = received;
    expect(request.headers[":method"]).toBe("POST");
    expect(request.headers[":path"]).toBe("/3/device/ok");
    expect(request.headers["apns-topic"]).toBe("ch.3pwebquery.fit");
    expect(request.headers["apns-push-type"]).toBe("alert");
    expect(request.headers["apns-priority"]).toBe("10");
    expect(Number(request.headers["apns-expiration"])).toBeGreaterThan(Date.now() / 1000);
    expect(JSON.parse(request.body)).toEqual(payload);
    const bearer = /^bearer (.+)$/.exec(String(request.headers.authorization))?.[1] ?? "";
    await jwtVerify(bearer, await importSPKI(publicPem, "ES256"), { issuer: "TEAM123456" });

    expect(await pushSender.send({ token: "gone", environment: "PRODUCTION" }, payload)).toEqual({
      ok: false,
      gone: true,
      status: 410,
      reason: "Unregistered",
    });
    expect(await pushSender.send({ token: "bad", environment: "SANDBOX" }, payload)).toEqual({
      ok: false,
      gone: true,
      status: 400,
      reason: "BadDeviceToken",
    });
    expect(await pushSender.send({ token: "busy", environment: "SANDBOX" }, payload)).toEqual({
      ok: false,
      gone: false,
      status: 429,
      reason: "TooManyRequests",
    });
    // Alle Anfragen teilen sich dasselbe Provider-Token.
    expect(new Set(received.map((item) => item.headers.authorization)).size).toBe(1);
  });

  it("meldet einen nicht erreichbaren Server als Fehler", async () => {
    configure(CONFIG);
    const reachable = apnsOrigins.SANDBOX;
    apnsOrigins.SANDBOX = "http://127.0.0.1:1";
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(pushSender.send({ token: "ok", environment: "SANDBOX" }, payload)).rejects.toThrow();
      expect(errors).toHaveBeenCalled();
    } finally {
      errors.mockRestore();
      apnsOrigins.SANDBOX = reachable;
    }
  });
});
