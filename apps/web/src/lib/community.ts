import { z } from "zod";
import type { Challenge, ChallengeMetric, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { daySchema, formatDay, parseDay } from "@/lib/dates";

export const DEFAULT_DISPLAY_NAME = "Mitglied";
export const DEFAULT_WATER_GOAL_ML = 2000;

export const postInputSchema = z.object({
  id: z.uuid(),
  kind: z
    .enum(["TEXT", "MACROS", "WATER_STREAK", "WEIGHT_MILESTONE", "WORKOUT", "ACHIEVEMENT", "DUEL"])
    .default("TEXT"),
  text: z.string().trim().max(1000).nullish().transform((v) => (v ? v : null)),
  imageId: z.uuid().nullish().transform((v) => v ?? null),
  payload: z
    .record(z.string().max(40), z.union([z.string().max(200), z.number(), z.boolean(), z.null()]))
    .nullish()
    .transform((v) => v ?? null),
  challengeId: z.uuid().nullish().transform((v) => v ?? null),
  duelId: z.uuid().nullish().transform((v) => v ?? null),
});

export const commentInputSchema = z.object({
  id: z.uuid(),
  text: z.string().trim().min(1).max(500),
});

export const reportInputSchema = z
  .object({
    targetType: z.enum(["POST", "COMMENT", "USER"]),
    targetId: z.uuid(),
    reason: z.enum(["SPAM", "HARASSMENT", "INAPPROPRIATE", "DANGEROUS_ADVICE", "OTHER"]),
    details: z.string().trim().max(1000).nullish().transform((v) => (v ? v : null)),
  })
  .strict();

export const feedQuerySchema = z.object({
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  challengeId: z.uuid().optional(),
});

export const dayRangeSchema = z.object({ from: daySchema, to: daySchema });

/** IDs aller Konten, die die Person blockiert hat oder von denen sie blockiert wurde. */
export async function hiddenUserIds(userId: string): Promise<string[]> {
  const blocks = await db.block.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
  });
  const ids = new Set<string>();
  for (const block of blocks) {
    ids.add(block.blockerId === userId ? block.blockedId : block.blockerId);
  }
  return [...ids];
}

/** Autorin/Autor, wie Beiträge, Kommentare, Storys und Wettkämpfe sie ausliefern. */
export const authorSelect = { id: true, displayName: true, avatarId: true } as const;

export type AuthorRow = { id: string; displayName: string | null; avatarId: string | null };

export function toAuthor(user: AuthorRow) {
  return {
    id: user.id,
    displayName: user.displayName ?? DEFAULT_DISPLAY_NAME,
    avatarId: user.avatarId,
  };
}

export type PostAuthor = ReturnType<typeof toAuthor>;

/** Sichtbare Beiträge: nicht gelöscht, nicht ausgeblendet, Konto weder gesperrt noch blockiert. */
export function visiblePostWhere(hidden: string[]): Prisma.PostWhereInput {
  return {
    deletedAt: null,
    hiddenAt: null,
    user: { deletedAt: null, blockedAt: null },
    ...(hidden.length > 0 ? { userId: { notIn: hidden } } : {}),
  };
}

function encodeCursor(createdAt: Date, id: string): string {
  return `${createdAt.toISOString()}_${id}`;
}

function decodeCursor(cursor: string): { createdAt: Date; id: string } | null {
  const separator = cursor.lastIndexOf("_");
  if (separator < 0) return null;
  const createdAt = new Date(cursor.slice(0, separator));
  const id = cursor.slice(separator + 1);
  if (Number.isNaN(createdAt.getTime()) || !z.uuid().safeParse(id).success) return null;
  return { createdAt, id };
}

/** Was ein Beitrag für `serializePost` mitbringen muss. */
export const postInclude = {
  user: { select: authorSelect },
  _count: {
    select: {
      likes: true,
      comments: { where: { deletedAt: null, hiddenAt: null } },
    },
  },
} satisfies Prisma.PostInclude;

export type PostWithCounts = Prisma.PostGetPayload<{ include: typeof postInclude }>;

export function serializePost(post: PostWithCounts, likedByMe: boolean, viewerId: string) {
  return {
    id: post.id,
    createdAt: post.createdAt.toISOString(),
    kind: post.kind,
    text: post.text,
    imageId: post.imageId,
    payload: post.payload,
    challengeId: post.challengeId,
    duelId: post.duelId,
    author: toAuthor(post.user),
    mine: post.userId === viewerId,
    likeCount: post._count.likes,
    commentCount: post._count.comments,
    likedByMe,
  };
}

export type PostDTO = ReturnType<typeof serializePost>;

export async function getFeed(
  userId: string,
  options: { cursor?: string; limit: number; challengeId?: string },
) {
  const hidden = await hiddenUserIds(userId);
  const position = options.cursor ? decodeCursor(options.cursor) : null;
  const posts = await db.post.findMany({
    where: {
      ...visiblePostWhere(hidden),
      ...(options.challengeId ? { challengeId: options.challengeId } : {}),
      ...(position
        ? {
            OR: [
              { createdAt: { lt: position.createdAt } },
              { createdAt: position.createdAt, id: { lt: position.id } },
            ],
          }
        : {}),
    },
    include: postInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: options.limit + 1,
  });

  const hasMore = posts.length > options.limit;
  const page = hasMore ? posts.slice(0, options.limit) : posts;
  const liked = await db.like.findMany({
    where: { userId, postId: { in: page.map((post) => post.id) } },
    select: { postId: true },
  });
  const likedIds = new Set(liked.map((like) => like.postId));
  const last = page[page.length - 1];
  return {
    posts: page.map((post) => serializePost(post, likedIds.has(post.id), userId)),
    nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
  };
}

/** Ein sichtbarer Beitrag oder `null` (gelöscht, ausgeblendet, blockiert). */
export async function findVisiblePost(userId: string, postId: string) {
  const hidden = await hiddenUserIds(userId);
  return db.post.findFirst({ where: { id: postId, ...visiblePostWhere(hidden) } });
}

export async function getPost(userId: string, postId: string) {
  const hidden = await hiddenUserIds(userId);
  const post = await db.post.findFirst({
    where: { id: postId, ...visiblePostWhere(hidden) },
    include: postInclude,
  });
  if (!post) return null;
  const liked = await db.like.findUnique({ where: { postId_userId: { postId, userId } } });
  return serializePost(post, liked !== null, userId);
}

export async function listComments(userId: string, postId: string) {
  const hidden = await hiddenUserIds(userId);
  const comments = await db.comment.findMany({
    where: {
      postId,
      deletedAt: null,
      hiddenAt: null,
      user: { deletedAt: null, blockedAt: null },
      ...(hidden.length > 0 ? { userId: { notIn: hidden } } : {}),
    },
    include: { user: { select: authorSelect } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 200,
  });
  return comments.map((comment) => ({
    id: comment.id,
    createdAt: comment.createdAt.toISOString(),
    text: comment.text,
    author: toAuthor(comment.user),
    mine: comment.userId === userId,
  }));
}

// ───────────────────────── Challenges ─────────────────────────

type ProgressRow = { userId: string; value: number };

/**
 * Fortschritt aller übergebenen Personen in einer Challenge. Berechnet aus
 * synchronisierten Daten im Zeitraum der Challenge; HealthKit-Daten fliessen
 * nie ein.
 */
export async function challengeProgress(
  challenge: Pick<Challenge, "metric" | "startDate" | "endDate">,
  userIds: string[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>(userIds.map((id) => [id, 0]));
  if (userIds.length === 0) return result;
  const { startDate, endDate } = challenge;
  let rows: ProgressRow[] = [];

  const metric: ChallengeMetric = challenge.metric;
  if (metric === "TRACKING_DAYS") {
    rows = await db.$queryRaw<ProgressRow[]>`
      SELECT "userId", COUNT(DISTINCT "date")::float8 AS value
      FROM "FoodEntry"
      WHERE "deletedAt" IS NULL AND "userId" = ANY(${userIds}::uuid[])
        AND "date" BETWEEN ${startDate} AND ${endDate}
      GROUP BY "userId"
    `;
  } else if (metric === "WATER_GOAL_DAYS") {
    rows = await db.$queryRaw<ProgressRow[]>`
      SELECT daily."userId", COUNT(*)::float8 AS value
      FROM (
        SELECT w."userId", w."date", SUM(w."amountMl") AS total
        FROM "WaterEntry" w
        WHERE w."deletedAt" IS NULL AND w."userId" = ANY(${userIds}::uuid[])
          AND w."date" BETWEEN ${startDate} AND ${endDate}
        GROUP BY w."userId", w."date"
      ) daily
      JOIN "User" u ON u."id" = daily."userId"
      WHERE daily.total >= COALESCE(u."waterGoalMl", ${DEFAULT_WATER_GOAL_ML})
      GROUP BY daily."userId"
    `;
  } else if (metric === "WORKOUTS") {
    rows = await db.$queryRaw<ProgressRow[]>`
      SELECT "userId", COUNT(*)::float8 AS value
      FROM "Workout"
      WHERE "deletedAt" IS NULL AND "finishedAt" IS NOT NULL
        AND "userId" = ANY(${userIds}::uuid[])
        AND "date" BETWEEN ${startDate} AND ${endDate}
      GROUP BY "userId"
    `;
  } else {
    rows = await db.$queryRaw<ProgressRow[]>`
      SELECT w."userId", COALESCE(SUM(s."reps" * s."weightKg"), 0)::float8 AS value
      FROM "ExerciseSet" s
      JOIN "WorkoutExercise" we ON we."id" = s."workoutExerciseId" AND we."deletedAt" IS NULL
      JOIN "Workout" w ON w."id" = we."workoutId" AND w."deletedAt" IS NULL
      WHERE s."deletedAt" IS NULL AND s."completed" = true
        AND w."userId" = ANY(${userIds}::uuid[])
        AND w."date" BETWEEN ${startDate} AND ${endDate}
      GROUP BY w."userId"
    `;
  }
  for (const row of rows) result.set(row.userId, Math.round(Number(row.value)));
  return result;
}

function serializeChallenge(
  challenge: Challenge & { _count: { participations: number } },
  joined: boolean,
  progress: number,
) {
  return {
    id: challenge.id,
    title: challenge.title,
    description: challenge.description,
    metric: challenge.metric,
    target: challenge.target,
    startDate: formatDay(challenge.startDate),
    endDate: formatDay(challenge.endDate),
    imageId: challenge.imageId,
    participantCount: challenge._count.participations,
    joined,
    progress,
    completed: joined && progress >= challenge.target,
  };
}

/** Laufende, kommende und kürzlich beendete Challenges mit eigenem Fortschritt. */
export async function listChallenges(userId: string, today: string) {
  const recentlyEnded = parseDay(today);
  recentlyEnded.setUTCDate(recentlyEnded.getUTCDate() - 14);
  const challenges = await db.challenge.findMany({
    where: { deletedAt: null, isPublished: true, endDate: { gte: recentlyEnded } },
    include: { _count: { select: { participations: true } } },
    orderBy: [{ startDate: "asc" }, { title: "asc" }],
  });
  const joined = await db.challengeParticipation.findMany({
    where: { userId, challengeId: { in: challenges.map((challenge) => challenge.id) } },
    select: { challengeId: true },
  });
  const joinedIds = new Set(joined.map((item) => item.challengeId));
  return Promise.all(
    challenges.map(async (challenge) => {
      const isJoined = joinedIds.has(challenge.id);
      const progress = isJoined
        ? ((await challengeProgress(challenge, [userId])).get(userId) ?? 0)
        : 0;
      return serializeChallenge(challenge, isJoined, progress);
    }),
  );
}

/** Detail einer Challenge inklusive Rangliste der besten 20. */
export async function getChallenge(userId: string, challengeId: string) {
  const challenge = await db.challenge.findFirst({
    where: { id: challengeId, deletedAt: null, isPublished: true },
    include: { _count: { select: { participations: true } } },
  });
  if (!challenge) return null;

  const hidden = new Set(await hiddenUserIds(userId));
  const participants = await db.challengeParticipation.findMany({
    where: { challengeId, user: { deletedAt: null, blockedAt: null } },
    include: { user: { select: { id: true, displayName: true } } },
    take: 5000,
  });
  const visible = participants.filter((item) => !hidden.has(item.userId));
  const progress = await challengeProgress(
    challenge,
    visible.map((item) => item.userId),
  );
  const joined = participants.some((item) => item.userId === userId);
  const leaderboard = visible
    .map((item) => ({
      userId: item.userId,
      displayName: item.user.displayName ?? DEFAULT_DISPLAY_NAME,
      progress: progress.get(item.userId) ?? 0,
      me: item.userId === userId,
    }))
    .sort((a, b) => b.progress - a.progress || a.displayName.localeCompare(b.displayName, "de"))
    .slice(0, 20);

  return {
    ...serializeChallenge(challenge, joined, progress.get(userId) ?? 0),
    leaderboard,
  };
}
