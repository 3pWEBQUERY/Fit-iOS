import { z } from "zod";
import { ApiError } from "@/lib/api/http";
import {
  authorSelect,
  hiddenUserIds,
  toAuthor,
  visiblePostWhere,
  type AuthorRow,
} from "@/lib/community";
import { db, type Tx } from "@/lib/db";

export const userSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(40),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const MAX_FOLLOW_LIST = 200;

/** Konten, die in der Community sichtbar sind: weder gelöscht noch gesperrt. */
const communityUser = { deletedAt: null, blockedAt: null } as const;

function toSummary(user: AuthorRow, followedByMe: boolean) {
  return { ...toAuthor(user), followedByMe };
}

export type UserSummary = ReturnType<typeof toSummary>;

/** `true`, wenn eine der beiden Personen die andere blockiert hat. */
export async function isBlockedBetween(a: string, b: string, client: Tx | typeof db = db) {
  const block = await client.block.findFirst({
    where: {
      OR: [
        { blockerId: a, blockedId: b },
        { blockerId: b, blockedId: a },
      ],
    },
    select: { id: true },
  });
  return block !== null;
}

function countFollowers(userId: string): Promise<number> {
  return db.follow.count({ where: { followingId: userId, follower: communityUser } });
}

async function requireFollowTarget(
  viewerId: string,
  targetId: string,
  options: { allowBlockedAccount?: boolean } = {},
): Promise<void> {
  if (targetId === viewerId) {
    throw new ApiError(400, "bad_request", "Du kannst dir nicht selbst folgen.");
  }
  const target = await db.user.findFirst({
    where: { id: targetId, deletedAt: null },
    select: { blockedAt: true },
  });
  if (!target || (target.blockedAt && !options.allowBlockedAccount)) {
    throw new ApiError(404, "not_found", "Konto nicht gefunden.");
  }
}

/** Folgt einem Konto (idempotent). `created` sagt, ob die Verbindung neu ist. */
export async function followUser(viewerId: string, targetId: string) {
  await requireFollowTarget(viewerId, targetId);
  if (await isBlockedBetween(viewerId, targetId)) {
    throw new ApiError(403, "forbidden", "Diesem Konto kannst du nicht folgen.");
  }
  const result = await db.follow.createMany({
    data: [{ followerId: viewerId, followingId: targetId }],
    skipDuplicates: true,
  });
  return {
    created: result.count > 0,
    followedByMe: true as const,
    followerCount: await countFollowers(targetId),
  };
}

/** Folgt einem Konto nicht mehr (idempotent). */
export async function unfollowUser(viewerId: string, targetId: string) {
  // Auch von der Moderation gesperrten Konten kann man entfolgen.
  await requireFollowTarget(viewerId, targetId, { allowBlockedAccount: true });
  await db.follow.deleteMany({ where: { followerId: viewerId, followingId: targetId } });
  return { followedByMe: false as const, followerCount: await countFollowers(targetId) };
}

/**
 * Blockiert ein Konto. Damit enden gegenseitiges Folgen und offene
 * Herausforderungen zwischen den beiden.
 */
export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.block.upsert({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      create: { blockerId, blockedId },
      update: {},
    });
    await tx.follow.deleteMany({
      where: {
        OR: [
          { followerId: blockerId, followingId: blockedId },
          { followerId: blockedId, followingId: blockerId },
        ],
      },
    });
    await tx.duel.updateMany({
      where: { status: "PENDING", creatorId: blockerId, opponentId: blockedId },
      data: { status: "CANCELLED", respondedAt: now },
    });
    await tx.duel.updateMany({
      where: { status: "PENDING", creatorId: blockedId, opponentId: blockerId },
      data: { status: "DECLINED", respondedAt: now },
    });
  });
}

/**
 * Öffentliches Profil eines Kontos. `null`, wenn es das Konto nicht (mehr)
 * gibt, es gesperrt ist oder es die anfragende Person blockiert hat.
 */
export async function getUserProfile(viewerId: string, userId: string) {
  const user = await db.user.findFirst({
    where: { id: userId, ...communityUser },
    select: authorSelect,
  });
  if (!user) return null;

  const blocks =
    userId === viewerId
      ? []
      : await db.block.findMany({
          where: {
            OR: [
              { blockerId: viewerId, blockedId: userId },
              { blockerId: userId, blockedId: viewerId },
            ],
          },
          select: { blockerId: true },
        });
  if (blocks.some((block) => block.blockerId === userId)) return null;
  const blockedByMe = blocks.some((block) => block.blockerId === viewerId);

  const hidden = await hiddenUserIds(viewerId);
  const [followerCount, followingCount, postCount, followedByMe, followsMe, achievements] =
    await Promise.all([
      countFollowers(userId),
      db.follow.count({ where: { followerId: userId, following: communityUser } }),
      db.post.count({ where: { AND: [visiblePostWhere(hidden), { userId }] } }),
      db.follow.count({ where: { followerId: viewerId, followingId: userId } }),
      db.follow.count({ where: { followerId: userId, followingId: viewerId } }),
      db.achievement.findMany({
        where: { userId, deletedAt: null },
        orderBy: [{ unlockedAt: "desc" }, { key: "asc" }],
        select: { key: true, unlockedAt: true },
      }),
    ]);

  return {
    ...toAuthor(user),
    followerCount,
    followingCount,
    postCount,
    followedByMe: followedByMe > 0,
    followsMe: followsMe > 0,
    blockedByMe,
    achievements: achievements.map((item) => ({
      key: item.key,
      unlockedAt: item.unlockedAt.toISOString(),
    })),
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * Sucht Konten über den Anzeigenamen (Gross-/Kleinschreibung egal). Treffer,
 * die mit dem Suchbegriff beginnen, stehen oben.
 */
export async function searchUsers(viewerId: string, query: string, limit: number) {
  const term = escapeLike(query);
  const excluded = [viewerId, ...(await hiddenUserIds(viewerId))];
  const find = (
    displayName: { startsWith: string } | { contains: string },
    skipIds: string[],
    take: number,
  ) =>
    db.user.findMany({
      where: {
        ...communityUser,
        id: { notIn: [...excluded, ...skipIds] },
        displayName: { ...displayName, mode: "insensitive" },
      },
      select: authorSelect,
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      take,
    });

  const users = await find({ startsWith: term }, [], limit);
  if (users.length < limit) {
    const more = await find(
      { contains: term },
      users.map((user) => user.id),
      limit - users.length,
    );
    users.push(...more);
  }
  const followed = await db.follow.findMany({
    where: { followerId: viewerId, followingId: { in: users.map((user) => user.id) } },
    select: { followingId: true },
  });
  const followedIds = new Set(followed.map((row) => row.followingId));
  return users.map((user) => toSummary(user, followedIds.has(user.id)));
}

/** Konten, denen ich folge (neueste zuerst). */
export async function listFollowing(viewerId: string): Promise<UserSummary[]> {
  const hidden = await hiddenUserIds(viewerId);
  const rows = await db.follow.findMany({
    where: { followerId: viewerId, followingId: { notIn: hidden }, following: communityUser },
    include: { following: { select: authorSelect } },
    orderBy: [{ createdAt: "desc" }, { followingId: "asc" }],
    take: MAX_FOLLOW_LIST,
  });
  return rows.map((row) => toSummary(row.following, true));
}

/** Konten, die mir folgen (neueste zuerst). */
export async function listFollowers(viewerId: string): Promise<UserSummary[]> {
  const hidden = await hiddenUserIds(viewerId);
  const rows = await db.follow.findMany({
    where: { followingId: viewerId, followerId: { notIn: hidden }, follower: communityUser },
    include: { follower: { select: authorSelect } },
    orderBy: [{ createdAt: "desc" }, { followerId: "asc" }],
    take: MAX_FOLLOW_LIST,
  });
  const followed = await db.follow.findMany({
    where: { followerId: viewerId, followingId: { in: rows.map((row) => row.followerId) } },
    select: { followingId: true },
  });
  const followedIds = new Set(followed.map((row) => row.followingId));
  return rows.map((row) => toSummary(row.follower, followedIds.has(row.followerId)));
}
