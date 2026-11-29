import { z } from "zod";
import type { Prisma, StoryScope } from "@/generated/prisma/client";
import {
  hiddenUserIds,
  postInclude,
  serializePost,
  toAuthor,
  visiblePostWhere,
  type PostAuthor,
  type PostDTO,
  type PostWithCounts,
} from "@/lib/community";
import { db } from "@/lib/db";
import { daySchema } from "@/lib/dates";
import { duelsForViewer, type DuelDTO } from "@/lib/duels";

export const STORY_HOURS = 24;
export const STORY_MAX_GROUPS = 50;
export const STORY_MAX_ITEMS = 10;
/** Obergrenze der Beiträge, aus denen die Gruppen entstehen (neueste zuerst). */
const STORY_SCAN_LIMIT = 1000;

export const storiesQuerySchema = z.object({
  scope: z.enum(["following", "everyone"]).optional(),
  today: daySchema.optional(),
});

export const storiesSeenSchema = z.object({
  postIds: z.array(z.uuid()).min(1).max(50),
});

export type StoryGroup = {
  id: string;
  authors: PostAuthor[];
  duel: DuelDTO | null;
  seen: boolean;
  latestAt: string;
  items: PostDTO[];
};

type Bucket = { id: string; authors: PostAuthor[]; duel: DuelDTO | null; posts: PostWithCounts[] };

/**
 * Storys sind eine Sicht auf sichtbare Beiträge der letzten 24 Stunden: eine
 * Gruppe pro Autorin/Autor, Beiträge zu einem Wettkampf gemeinsam für beide
 * Teilnehmenden. Die eigene Gruppe steht vorn, dann Ungesehenes.
 */
export async function getStories(
  viewer: { id: string; storyScope: StoryScope },
  options: { scope?: "following" | "everyone"; today: Date; now?: Date },
): Promise<{ scope: "following" | "everyone"; groups: StoryGroup[] }> {
  const scope = options.scope ?? (viewer.storyScope === "EVERYONE" ? "everyone" : "following");
  const since = new Date((options.now ?? new Date()).getTime() - STORY_HOURS * 60 * 60 * 1000);
  const hidden = await hiddenUserIds(viewer.id);

  const conditions: Prisma.PostWhereInput[] = [
    visiblePostWhere(hidden),
    { createdAt: { gte: since } },
  ];
  // Bei «following»: die Person selbst und alle, denen sie folgt.
  let circle: string[] | null = null;
  if (scope === "following") {
    const follows = await db.follow.findMany({
      where: { followerId: viewer.id },
      select: { followingId: true },
    });
    circle = [viewer.id, ...follows.map((follow) => follow.followingId)];
    // Bei einem Wettkampf zählen die Beiträge beider Seiten, sobald eine dazugehört.
    conditions.push({
      OR: [
        { userId: { in: circle } },
        { duel: { OR: [{ creatorId: { in: circle } }, { opponentId: { in: circle } }] } },
      ],
    });
  }

  const posts = await db.post.findMany({
    where: { AND: conditions },
    include: postInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: STORY_SCAN_LIMIT,
  });

  const duelIds = [...new Set(posts.flatMap((post) => (post.duelId ? [post.duelId] : [])))];
  const duels = await duelsForViewer(duelIds, viewer.id, options.today);
  // Ein Wettkampf erscheint nur als gemeinsame Gruppe, wenn beide Seiten sichtbar sind.
  const participantIds = [...duels.values()].flatMap((item) => [item.creatorId, item.opponentId]);
  const visibleParticipants = new Set(
    (
      await db.user.findMany({
        where: { id: { in: participantIds, notIn: hidden }, deletedAt: null, blockedAt: null },
        select: { id: true },
      })
    ).map((user) => user.id),
  );

  const inCircle = circle ? new Set(circle) : null;
  const buckets = new Map<string, Bucket>();
  for (const post of posts) {
    const entry = post.duelId ? duels.get(post.duelId) : undefined;
    const shared =
      entry && visibleParticipants.has(entry.creatorId) && visibleParticipants.has(entry.opponentId)
        ? entry
        : undefined;
    // Ohne gemeinsame Gruppe zählt wieder nur, wem die Person folgt.
    if (!shared && inCircle && !inCircle.has(post.userId)) continue;
    const id = shared ? `duel:${shared.duel.id}` : `user:${post.userId}`;
    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = shared
        ? {
            id,
            authors: [shared.duel.creator.user, shared.duel.opponent.user],
            duel: shared.duel,
            posts: [],
          }
        : { id, authors: [toAuthor(post.user)], duel: null, posts: [] };
      buckets.set(id, bucket);
    }
    // Neueste zuerst gelesen: Die ersten zehn sind die jüngsten der Gruppe.
    if (bucket.posts.length < STORY_MAX_ITEMS) bucket.posts.push(post);
  }

  const shown = [...buckets.values()].flatMap((bucket) => bucket.posts.map((post) => post.id));
  const [liked, viewed] = await Promise.all([
    db.like.findMany({ where: { userId: viewer.id, postId: { in: shown } }, select: { postId: true } }),
    db.storyView.findMany({
      where: { viewerId: viewer.id, postId: { in: shown } },
      select: { postId: true },
    }),
  ]);
  const likedIds = new Set(liked.map((like) => like.postId));
  const viewedIds = new Set(viewed.map((view) => view.postId));

  const ownId = `user:${viewer.id}`;
  const groups = [...buckets.values()].map((bucket): StoryGroup => {
    const oldestFirst = [...bucket.posts].reverse();
    return {
      id: bucket.id,
      authors: bucket.authors,
      duel: bucket.duel,
      seen: oldestFirst.every((post) => post.userId === viewer.id || viewedIds.has(post.id)),
      latestAt: bucket.posts[0].createdAt.toISOString(),
      items: oldestFirst.map((post) => serializePost(post, likedIds.has(post.id), viewer.id)),
    };
  });
  const rank = (group: StoryGroup) => (group.id === ownId ? 0 : group.seen ? 2 : 1);
  groups.sort(
    (a, b) =>
      rank(a) - rank(b) || b.latestAt.localeCompare(a.latestAt) || a.id.localeCompare(b.id),
  );
  return { scope, groups: groups.slice(0, STORY_MAX_GROUPS) };
}

/** Merkt gesehene Story-Einträge. Unbekannte IDs werden übergangen. */
export async function markStoriesSeen(viewerId: string, postIds: string[]): Promise<void> {
  const posts = await db.post.findMany({
    where: { id: { in: postIds } },
    select: { id: true },
  });
  if (posts.length === 0) return;
  await db.storyView.createMany({
    data: posts.map((post) => ({ viewerId, postId: post.id })),
    skipDuplicates: true,
  });
}

/**
 * Entfernt Einträge zu Beiträgen, die längst keine Story mehr sind. Läuft im
 * Pre-Deploy-Schritt, damit die Tabelle nicht unbegrenzt wächst.
 */
export async function purgeOldStoryViews(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 2 * STORY_HOURS * 60 * 60 * 1000);
  const result = await db.storyView.deleteMany({ where: { post: { createdAt: { lt: cutoff } } } });
  return result.count;
}
