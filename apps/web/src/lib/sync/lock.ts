import type { Tx } from "@/lib/db";

/**
 * Advisory Locks für die Synchronisation.
 *
 * Der Pull-Cursor ist eine Sequenznummer (`rev`). Ohne Sperre könnte eine
 * Transaktion mit kleinerer `rev` erst committen, nachdem ein Pull bereits
 * eine grössere gesehen hat; die Änderung ginge dann verloren. Darum nimmt
 * jeder Schreiber die Sperre exklusiv und der Pull dieselbe geteilt. Die
 * Sperre gilt bis zum Ende der Transaktion.
 */
const GLOBAL_SCOPE = "global";

function scopeKey(userId: string | null): string {
  return userId ? `user:${userId}` : GLOBAL_SCOPE;
}

/** Vor Schreibzugriffen auf Zeilen einer Person (`null` = globale Inhalte). */
export async function lockScopeForWrite(tx: Tx, userId: string | null): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scopeKey(userId)}, 0))::text`;
}

/** Vor dem Lesen für einen Pull: eigene Zeilen und globale Inhalte. */
export async function lockScopesForPull(tx: Tx, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${GLOBAL_SCOPE}, 0))::text`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${scopeKey(userId)}, 0))::text`;
}
