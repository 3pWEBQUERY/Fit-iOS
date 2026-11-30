import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { ApiError } from "@/lib/api/http";
import { authorSelect, challengeProgress, toAuthor } from "@/lib/community";
import { db } from "@/lib/db";
import { addDays, daySchema, formatDay, parseDay } from "@/lib/dates";
import { isBlockedBetween } from "@/lib/social";

export const DUEL_MAX_DAYS = 31;
export const DUEL_MAX_OPEN_PER_CREATOR = 10;
/** Ein Wettkampf darf höchstens so weit in der Zukunft beginnen. */
export const DUEL_MAX_START_AHEAD_DAYS = 365;
const CLOSED_VISIBLE_DAYS = 7;
const FINISHED_VISIBLE_DAYS = 30;

export const duelInputSchema = z.object({
  id: z.uuid(),
  opponentId: z.uuid(),
  metric: z.enum(["TRACKING_DAYS", "WATER_GOAL_DAYS", "WORKOUTS", "TRAINING_VOLUME_KG"]),
  startDate: daySchema,
  endDate: daySchema,
});

export const todayQuerySchema = z.object({ today: daySchema.optional() });

/**
 * Kalendertag der App. Er darf höchstens einen Tag vom Serverdatum (UTC)
 * abweichen, was alle Zeitzonen abdeckt; ohne Angabe gilt das Serverdatum.
 */
export function resolveToday(today: string | undefined, now: Date = new Date()): Date {
  const server = parseDay(formatDay(now));
  if (!today) return server;
  const day = parseDay(today);
  if (day < addDays(server, -1) || day > addDays(server, 1)) {
    throw new ApiError(422, "validation_failed", "«today» weicht zu stark vom Serverdatum ab.");
  }
  return day;
}

const duelInclude = {
  creator: { select: authorSelect },
  opponent: { select: authorSelect },
} satisfies Prisma.DuelInclude;

type DuelRow = Prisma.DuelGetPayload<{ include: typeof duelInclude }>;

const isFinished = (duel: Pick<DuelRow, "status" | "endDate">, today: Date) =>
  duel.status === "ACTIVE" && today > duel.endDate;

/**
 * Wettkampf mit Stand beider Seiten. Der Stand entsteht wie bei Challenges aus
 * synchronisierten Daten im Zeitraum; vor der Annahme steht er auf 0.
 */
async function serializeDuel(duel: DuelRow, viewerId: string, today: Date) {
  const finished = isFinished(duel, today);
  const scores =
    duel.status === "ACTIVE"
      ? await challengeProgress(duel, [duel.creatorId, duel.opponentId])
      : new Map<string, number>();
  const creatorScore = scores.get(duel.creatorId) ?? 0;
  const opponentScore = scores.get(duel.opponentId) ?? 0;
  const isTie = finished && creatorScore === opponentScore;
  const leaderId = creatorScore > opponentScore ? duel.creatorId : duel.opponentId;
  const winnerId = finished && !isTie ? leaderId : null;
  return {
    id: duel.id,
    createdAt: duel.createdAt.toISOString(),
    metric: duel.metric,
    startDate: formatDay(duel.startDate),
    endDate: formatDay(duel.endDate),
    status: finished ? ("FINISHED" as const) : duel.status,
    creator: { user: toAuthor(duel.creator), score: creatorScore },
    opponent: { user: toAuthor(duel.opponent), score: opponentScore },
    winnerId,
    isTie,
    mine:
      viewerId === duel.creatorId
        ? ("creator" as const)
        : viewerId === duel.opponentId
          ? ("opponent" as const)
          : null,
  };
}

export type DuelDTO = Awaited<ReturnType<typeof serializeDuel>>;

/** Wettkämpfe nach ID für Storys, aus Sicht einer beliebigen Person. */
export async function duelsForViewer(
  duelIds: string[],
  viewerId: string,
  today: Date,
): Promise<Map<string, { duel: DuelDTO; creatorId: string; opponentId: string }>> {
  const result = new Map<string, { duel: DuelDTO; creatorId: string; opponentId: string }>();
  if (duelIds.length === 0) return result;
  const rows = await db.duel.findMany({ where: { id: { in: duelIds } }, include: duelInclude });
  for (const row of rows) {
    result.set(row.id, {
      duel: await serializeDuel(row, viewerId, today),
      creatorId: row.creatorId,
      opponentId: row.opponentId,
    });
  }
  return result;
}

/** Fordert ein anderes Konto heraus. Idempotent über die `id`. */
export async function createDuel(
  creatorId: string,
  input: z.infer<typeof duelInputSchema>,
  now: Date = new Date(),
): Promise<{ duel: DuelDTO; created: boolean }> {
  const today = resolveToday(undefined, now);
  const existing = await db.duel.findUnique({ where: { id: input.id }, include: duelInclude });
  if (existing) {
    if (existing.creatorId !== creatorId) {
      throw new ApiError(409, "conflict", "Diese ID ist bereits vergeben.");
    }
    return { duel: await serializeDuel(existing, creatorId, today), created: false };
  }

  if (input.opponentId === creatorId) {
    throw new ApiError(400, "bad_request", "Du kannst dich nicht selbst herausfordern.");
  }
  const startDate = parseDay(input.startDate);
  const endDate = parseDay(input.endDate);
  if (endDate < startDate || endDate > addDays(startDate, DUEL_MAX_DAYS - 1)) {
    throw new ApiError(
      422,
      "validation_failed",
      `Ein Wettkampf dauert zwischen 1 und ${DUEL_MAX_DAYS} Tagen.`,
    );
  }
  if (startDate < addDays(today, -1)) {
    throw new ApiError(422, "validation_failed", "Der Beginn liegt zu weit in der Vergangenheit.");
  }
  if (startDate > addDays(today, DUEL_MAX_START_AHEAD_DAYS)) {
    throw new ApiError(422, "validation_failed", "Der Beginn liegt zu weit in der Zukunft.");
  }

  const opponent = await db.user.findFirst({
    where: { id: input.opponentId, deletedAt: null, blockedAt: null },
    select: { id: true },
  });
  if (!opponent) throw new ApiError(404, "not_found", "Konto nicht gefunden.");
  if (await isBlockedBetween(creatorId, input.opponentId)) {
    throw new ApiError(403, "forbidden", "Dieses Konto kannst du nicht herausfordern.");
  }

  // Offen sind unbeantwortete und laufende Wettkämpfe, deren Zeitraum nicht vorbei ist.
  const open = await db.duel.count({
    where: {
      creatorId,
      status: { in: ["PENDING", "ACTIVE"] },
      endDate: { gte: addDays(today, -1) },
    },
  });
  if (open >= DUEL_MAX_OPEN_PER_CREATOR) {
    throw new ApiError(
      409,
      "conflict",
      `Du hast bereits ${DUEL_MAX_OPEN_PER_CREATOR} offene Wettkämpfe. Warte, bis einer beendet ist.`,
    );
  }

  try {
    const duel = await db.duel.create({
      data: {
        id: input.id,
        creatorId,
        opponentId: input.opponentId,
        metric: input.metric,
        startDate,
        endDate,
      },
      include: duelInclude,
    });
    return { duel: await serializeDuel(duel, creatorId, today), created: true };
  } catch (error) {
    // Dieselbe Anfrage traf gleichzeitig zweimal ein: Die erste hat gewonnen.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      const duel = await db.duel.findUnique({ where: { id: input.id }, include: duelInclude });
      if (duel && duel.creatorId === creatorId) {
        return { duel: await serializeDuel(duel, creatorId, today), created: false };
      }
      throw new ApiError(409, "conflict", "Diese ID ist bereits vergeben.");
    }
    throw error;
  }
}

/** Rang in der Liste: eingehende Herausforderungen, dann laufende, dann der Rest. */
function listRank(duel: DuelDTO): number {
  if (duel.status === "PENDING" && duel.mine === "opponent") return 0;
  if (duel.status === "ACTIVE") return 1;
  return 2;
}

/**
 * Alle eigenen Wettkämpfe. Abgelehnte, zurückgezogene und verfallene
 * verschwinden nach 7 Tagen, beendete nach 30 Tagen.
 */
export async function listDuels(userId: string, today: Date, now: Date = new Date()) {
  const closedCutoff = new Date(now.getTime() - CLOSED_VISIBLE_DAYS * 24 * 60 * 60 * 1000);
  const rows = await db.duel.findMany({
    where: {
      AND: [
        { OR: [{ creatorId: userId }, { opponentId: userId }] },
        {
          OR: [
            { status: "ACTIVE", endDate: { gte: addDays(today, -FINISHED_VISIBLE_DAYS) } },
            { status: "PENDING", endDate: { gte: addDays(today, -CLOSED_VISIBLE_DAYS) } },
            { status: { in: ["DECLINED", "CANCELLED"] }, respondedAt: { gte: closedCutoff } },
          ],
        },
      ],
    },
    include: duelInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });
  const duels = await Promise.all(rows.map((row) => serializeDuel(row, userId, today)));
  // Stabile Sortierung: innerhalb eines Rangs bleibt «neueste zuerst» erhalten.
  return duels
    .map((duel, index) => ({ duel, index }))
    .sort((a, b) => listRank(a.duel) - listRank(b.duel) || a.index - b.index)
    .map((item) => item.duel);
}

async function findOwnDuel(userId: string, duelId: string): Promise<DuelRow> {
  const duel = await db.duel.findFirst({
    where: { id: duelId, OR: [{ creatorId: userId }, { opponentId: userId }] },
    include: duelInclude,
  });
  if (!duel) throw new ApiError(404, "not_found", "Wettkampf nicht gefunden.");
  return duel;
}

export async function getDuel(userId: string, duelId: string, today: Date): Promise<DuelDTO> {
  return serializeDuel(await findOwnDuel(userId, duelId), userId, today);
}

/** Annehmen oder Ablehnen: nur die herausgeforderte Person, nur solange offen. */
export async function respondToDuel(
  userId: string,
  duelId: string,
  response: "accept" | "decline",
  today: Date,
): Promise<DuelDTO> {
  const duel = await findOwnDuel(userId, duelId);
  if (duel.opponentId !== userId) {
    throw new ApiError(403, "forbidden", "Nur die herausgeforderte Person kann antworten.");
  }
  if (duel.status !== "PENDING") {
    throw new ApiError(409, "conflict", "Dieser Wettkampf wurde bereits beantwortet.");
  }
  if (response === "accept" && today > duel.endDate) {
    throw new ApiError(409, "conflict", "Der Zeitraum dieses Wettkampfs ist bereits vorbei.");
  }
  const updated = await db.duel.updateMany({
    where: { id: duelId, status: "PENDING" },
    data: { status: response === "accept" ? "ACTIVE" : "DECLINED", respondedAt: new Date() },
  });
  if (updated.count === 0) {
    throw new ApiError(409, "conflict", "Dieser Wettkampf wurde bereits beantwortet.");
  }
  return getDuel(userId, duelId, today);
}

/** Zieht eine noch unbeantwortete Herausforderung zurück (nur wer sie gestellt hat). */
export async function cancelDuel(userId: string, duelId: string): Promise<void> {
  const duel = await findOwnDuel(userId, duelId);
  if (duel.creatorId !== userId) {
    throw new ApiError(403, "forbidden", "Nur wer herausgefordert hat, kann zurückziehen.");
  }
  if (duel.status === "CANCELLED") return;
  const updated = await db.duel.updateMany({
    where: { id: duelId, status: "PENDING" },
    data: { status: "CANCELLED", respondedAt: new Date() },
  });
  if (updated.count === 0) {
    throw new ApiError(409, "conflict", "Dieser Wettkampf lässt sich nicht mehr zurückziehen.");
  }
}

/**
 * Prüft, ob ein Beitrag an diesen Wettkampf gehängt werden darf: nur
 * Teilnehmende, nur wenn er läuft oder beendet ist.
 */
export async function requireDuelForPost(userId: string, duelId: string): Promise<void> {
  const duel = await db.duel.findUnique({ where: { id: duelId } });
  if (!duel) throw new ApiError(404, "not_found", "Wettkampf nicht gefunden.");
  if (duel.creatorId !== userId && duel.opponentId !== userId) {
    throw new ApiError(403, "forbidden", "Du nimmst an diesem Wettkampf nicht teil.");
  }
  if (duel.status !== "ACTIVE") {
    throw new ApiError(403, "forbidden", "Dieser Wettkampf läuft nicht.");
  }
}
