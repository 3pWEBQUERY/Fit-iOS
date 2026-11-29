import { z } from "zod";
import type { Session, User } from "@/generated/prisma/client";
import { findValidSession } from "@/lib/auth/session";
import { opaqueKey } from "@/lib/auth/tokens";
import { consumeRateLimit } from "@/lib/rate-limit";

export type ApiErrorCode =
  | "bad_request"
  | "validation_failed"
  | "unauthorized"
  | "forbidden"
  | "account_blocked"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "payload_too_large"
  | "unsupported_media_type"
  | "storage_unavailable"
  | "internal_error";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode | string,
    message: string,
    readonly details?: unknown,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** JSON-Antwort; `BigInt` (z. B. `rev`) wird als String übertragen. */
export function json(data: unknown, init: ResponseInit = {}): Response {
  const body = JSON.stringify(data, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(body, { ...init, headers });
}

export function errorResponse(error: ApiError): Response {
  return json(
    { error: { code: error.code, message: error.message, details: error.details } },
    { status: error.status, headers: error.headers },
  );
}

type Handler<Context> = (request: Request, context: Context) => Promise<Response>;

/** Umschliesst einen Route-Handler und übersetzt Fehler in das API-Fehlerformat. */
export function handle<Context>(handler: Handler<Context>): Handler<Context> {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      if (error instanceof ApiError) return errorResponse(error);
      if (error instanceof z.ZodError) {
        return errorResponse(
          new ApiError(422, "validation_failed", "Die Eingabe ist ungültig.", z.flattenError(error)),
        );
      }
      console.error(`API-Fehler ${request.method} ${new URL(request.url).pathname}`, error);
      return errorResponse(
        new ApiError(500, "internal_error", "Interner Fehler. Bitte später erneut versuchen."),
      );
    }
  };
}

const MAX_JSON_BYTES = 2 * 1024 * 1024;

/** Liest und validiert einen JSON-Body. */
export async function readJson<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<z.infer<Schema>> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_JSON_BYTES) {
    throw new ApiError(413, "payload_too_large", "Die Anfrage ist zu gross.");
  }
  let raw: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_JSON_BYTES) {
      throw new ApiError(413, "payload_too_large", "Die Anfrage ist zu gross.");
    }
    raw = text.length === 0 ? {} : JSON.parse(text);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "bad_request", "Der Body ist kein gültiges JSON.");
  }
  return schema.parse(raw);
}

export function parseQuery<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): z.infer<Schema> {
  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  return schema.parse(params);
}

/** Client-IP hinter dem Railway-Proxy als nicht umkehrbarer Schlüssel. */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "unknown";
  return opaqueKey(ip);
}

export async function enforceRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const result = await consumeRateLimit(key, limit, windowSeconds);
  if (!result.allowed) {
    throw new ApiError(
      429,
      "rate_limited",
      "Zu viele Anfragen. Bitte kurz warten.",
      { retryAfterSeconds: result.retryAfterSeconds },
      { "Retry-After": String(result.retryAfterSeconds) },
    );
  }
}

export type AuthContext = { session: Session; user: User; token: string };

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

/** Standard-Limit pro Token und Minute. */
export const DEFAULT_TOKEN_LIMIT = 120;

/**
 * Prüft das Bearer-Token der App, das Rate-Limit pro Token und ob das Konto
 * gesperrt ist. `allowBlocked` erlaubt gesperrten Konten Export und Löschung.
 */
export async function authenticate(
  request: Request,
  options: { limitPerMinute?: number; scope?: string; allowBlocked?: boolean } = {},
): Promise<AuthContext> {
  const token = bearerToken(request);
  if (!token) {
    throw new ApiError(401, "unauthorized", "Anmeldung erforderlich.");
  }
  const session = await findValidSession(token, "DEVICE");
  if (!session?.user || session.user.deletedAt) {
    throw new ApiError(401, "unauthorized", "Die Sitzung ist ungültig oder abgelaufen.");
  }
  await enforceRateLimit(
    `token:${session.id}:${options.scope ?? "default"}`,
    options.limitPerMinute ?? DEFAULT_TOKEN_LIMIT,
    60,
  );
  if (session.user.blockedAt && !options.allowBlocked) {
    throw new ApiError(403, "account_blocked", "Dieses Konto wurde gesperrt.");
  }
  return { session, user: session.user, token };
}
