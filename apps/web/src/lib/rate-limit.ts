import { db } from "@/lib/db";

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Sekunden bis zum nächsten Zeitfenster. */
  retryAfterSeconds: number;
};

/**
 * Zählt einen Zugriff im festen Zeitfenster und meldet, ob er erlaubt ist.
 * Der Zähler liegt in Postgres und gilt damit über Neustarts und Replikate.
 */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  now: Date = new Date(),
): Promise<RateLimitResult> {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "windowStart", "count")
    VALUES (${key}, ${windowStart}, 1)
    ON CONFLICT ("key", "windowStart")
    DO UPDATE SET "count" = "RateLimit"."count" + 1
    RETURNING "count"
  `;
  const count = Number(rows[0]?.count ?? 1);

  // Alte Zeitfenster gelegentlich aufräumen.
  if (Math.random() < 0.01) {
    const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    await db.rateLimit.deleteMany({ where: { windowStart: { lt: cutoff } } }).catch(() => undefined);
  }

  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000),
  );
  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    retryAfterSeconds,
  };
}

/** Setzt einen Zähler zurück (z. B. nach erfolgreichem Login). */
export async function resetRateLimit(key: string): Promise<void> {
  await db.rateLimit.deleteMany({ where: { key } });
}
