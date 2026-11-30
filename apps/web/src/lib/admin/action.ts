import "server-only";
import { writeAudit } from "@/lib/admin/audit";
import { requireAdmin, type AdminContext } from "@/lib/auth/admin";
import { db, type Tx } from "@/lib/db";
import { lockScopeForWrite } from "@/lib/sync/lock";

export type MutationOutcome<T> = {
  result: T;
  entityId?: string | null;
  /** Betroffene Person, falls die Änderung Personendaten berührt. */
  targetUserId?: string | null;
  summary?: string;
  before?: unknown;
  after?: unknown;
  /** `false` unterdrückt den Audit-Eintrag (z. B. wenn nichts geändert wurde). */
  audit?: boolean;
};

/**
 * Führt eine Admin-Änderung aus: Sitzung prüfen, Transaktion öffnen,
 * Sync-Sperre nehmen, schreiben und den Audit-Eintrag in derselben
 * Transaktion festhalten. Jede Mutation im Admin läuft hier durch.
 *
 * `lockUserId`: ID der betroffenen Person, `null` für globale Inhalte,
 * `undefined` für Tabellen ohne Synchronisation.
 */
export async function adminMutation<T>(options: {
  action: string;
  entityType: string;
  lockUserId?: string | null;
  run: (tx: Tx, admin: AdminContext) => Promise<MutationOutcome<T>>;
}): Promise<T> {
  const admin = await requireAdmin();
  return db.$transaction(
    async (tx) => {
      if (options.lockUserId !== undefined) {
        await lockScopeForWrite(tx, options.lockUserId);
      }
      const outcome = await options.run(tx, admin);
      if (outcome.audit !== false) {
        await writeAudit(tx, {
          adminUserId: admin.admin.id,
          action: options.action,
          entityType: options.entityType,
          entityId: outcome.entityId,
          targetUserId: outcome.targetUserId,
          summary: outcome.summary,
          before: outcome.before,
          after: outcome.after,
        });
      }
      return outcome.result;
    },
    { timeout: 20_000, maxWait: 10_000 },
  );
}
