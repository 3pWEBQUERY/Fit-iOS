import type { Prisma } from "@/generated/prisma/client";
import { db, type Db, type Tx } from "@/lib/db";

/** Wandelt eine Zeile in JSON um (BigInt und Datum als String). */
export function toJsonSafe(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_key, item) => (typeof item === "bigint" ? item.toString() : item)),
  ) as Prisma.InputJsonValue;
}

export type AuditEntry = {
  adminUserId: string;
  /** z. B. «foodEntry.update», «user.view», «auth.login» */
  action: string;
  entityType: string;
  entityId?: string | null;
  targetUserId?: string | null;
  summary?: string | null;
  before?: unknown;
  after?: unknown;
};

export async function writeAudit(client: Db | Tx, entry: AuditEntry): Promise<void> {
  await client.auditLog.create({
    data: {
      adminUserId: entry.adminUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      targetUserId: entry.targetUserId ?? null,
      summary: entry.summary?.slice(0, 500) ?? null,
      before: toJsonSafe(entry.before),
      after: toJsonSafe(entry.after),
    },
  });
}

const VIEW_DEDUPE_MS = 10 * 60 * 1000;

/**
 * Protokolliert einen Lesezugriff auf Personendaten. Derselbe Zugriff durch
 * denselben Admin wird innerhalb von zehn Minuten nur einmal festgehalten.
 */
export async function auditView(entry: Omit<AuditEntry, "before" | "after">): Promise<void> {
  const recent = await db.auditLog.findFirst({
    where: {
      adminUserId: entry.adminUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      createdAt: { gte: new Date(Date.now() - VIEW_DEDUPE_MS) },
    },
    select: { id: true },
  });
  if (!recent) await writeAudit(db, entry);
}
