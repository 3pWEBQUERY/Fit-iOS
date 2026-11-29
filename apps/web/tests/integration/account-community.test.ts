import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as blocksRoute } from "@/app/api/v1/blocks/route";
import { DELETE as unblockRoute, PUT as blockRoute } from "@/app/api/v1/blocks/[userId]/route";
import { GET as challengeRoute } from "@/app/api/v1/challenges/[id]/route";
import { PUT as joinRoute } from "@/app/api/v1/challenges/[id]/participation/route";
import { GET as challengesRoute } from "@/app/api/v1/challenges/route";
import { DELETE as deleteMe, GET as getMe } from "@/app/api/v1/me/route";
import { GET as exportRoute } from "@/app/api/v1/me/export/route";
import { GET as commentsRoute, POST as commentRoute } from "@/app/api/v1/posts/[id]/comments/route";
import { DELETE as unlikeRoute, PUT as likeRoute } from "@/app/api/v1/posts/[id]/like/route";
import { DELETE as deletePostRoute } from "@/app/api/v1/posts/[id]/route";
import { GET as feedRoute, POST as postRoute } from "@/app/api/v1/posts/route";
import { POST as reportRoute } from "@/app/api/v1/reports/route";
import { POST as pushRoute } from "@/app/api/v1/sync/push/route";
import { POST as confirmRoute } from "@/app/api/v1/uploads/confirm/route";
import { POST as presignRoute } from "@/app/api/v1/uploads/presign/route";
import { db, disconnectDb } from "@/lib/db";
import { parseDay } from "@/lib/dates";
import { headObject } from "@/lib/storage";
import { apiRequest, params, readBody, signUp } from "../support/api";
import { resetDatabase } from "../support/db";

const none = undefined as never;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 2, 3, 4]);

type Post = { id: string; text: string | null; likeCount: number; commentCount: number; likedByMe: boolean; mine: boolean; author: { displayName: string } };

async function push(token: string, changes: unknown[]) {
  const response = await pushRoute(apiRequest("POST", "/api/v1/sync/push", { token, body: { changes } }), none);
  expect(response.status).toBe(200);
}

async function uploadImage(token: string, purpose: string): Promise<string> {
  const presigned = await presignRoute(
    apiRequest("POST", "/api/v1/uploads/presign", { token, body: { contentType: "image/jpeg", sizeBytes: JPEG.length, purpose } }),
    none,
  );
  const ticket = await readBody<{ mediaId: string; uploadUrl: string; headers: Record<string, string> }>(presigned);
  await fetch(ticket.uploadUrl, { method: "PUT", headers: ticket.headers, body: JPEG });
  const confirmed = await confirmRoute(
    apiRequest("POST", "/api/v1/uploads/confirm", { token, body: { mediaId: ticket.mediaId } }),
    none,
  );
  expect(confirmed.status).toBe(200);
  return ticket.mediaId;
}

async function createPost(token: string, body: Record<string, unknown>) {
  return postRoute(apiRequest("POST", "/api/v1/posts", { token, body }), none);
}

async function feed(token: string): Promise<Post[]> {
  const response = await feedRoute(apiRequest("GET", "/api/v1/posts", { token }), none);
  expect(response.status).toBe(200);
  return (await readBody<{ posts: Post[] }>(response)).posts;
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await disconnectDb();
});

describe("Export und Löschung", () => {
  it("exportiert alle eigenen Daten als JSON", async () => {
    const { token, userId } = await signUp();
    const entryId = randomUUID();
    await push(token, [
      { entity: "profile", op: "upsert", id: userId, data: { displayName: "Alice", calorieGoalKcal: 1900 } },
      { entity: "foodEntry", op: "upsert", id: entryId, data: { date: "2026-11-29", meal: "LUNCH", grams: 150, foodName: "Linsensalat", kcal: 210, proteinG: 12, carbsG: 28, fatG: 5 } },
      { entity: "weightEntry", op: "upsert", id: randomUUID(), data: { date: "2026-11-29", weightKg: 71.4 } },
    ]);
    await createPost(token, { id: randomUUID(), text: "Erster Beitrag" });

    const response = await exportRoute(apiRequest("GET", "/api/v1/me/export", { token }), none);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("attachment");
    const data = await readBody<{
      profile: { displayName: string };
      foodEntries: { id: string; foodName: string }[];
      weightEntries: { weightKg: number }[];
      community: { posts: { text: string }[] };
      sessions: unknown[];
    }>(response);
    expect(data.profile.displayName).toBe("Alice");
    expect(data.foodEntries).toEqual([expect.objectContaining({ id: entryId, foodName: "Linsensalat" })]);
    expect(data.weightEntries[0].weightKg).toBe(71.4);
    expect(data.community.posts[0].text).toBe("Erster Beitrag");
    expect(JSON.stringify(data)).not.toContain(token);
  });

  it("löscht Konto, alle Zeilen und alle Bilder im Bucket", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const mediaId = await uploadImage(alice.token, "foodEntry");
    const media = await db.media.findUniqueOrThrow({ where: { id: mediaId } });
    const foodId = randomUUID();
    const recipeId = randomUUID();
    await push(alice.token, [
      { entity: "food", op: "upsert", id: foodId, data: { source: "CUSTOM", name: "Eigenes Müesli", kcal: 300, proteinG: 10, carbsG: 50, fatG: 6 } },
      { entity: "recipe", op: "upsert", id: recipeId, data: { name: "Frühstück", servings: 1 } },
      { entity: "recipeIngredient", op: "upsert", id: randomUUID(), data: { recipeId, foodId, grams: 80, position: 0 } },
      { entity: "foodEntry", op: "upsert", id: randomUUID(), data: { date: "2026-11-29", meal: "BREAKFAST", grams: 80, foodId, foodName: "Eigenes Müesli", kcal: 240, proteinG: 8, carbsG: 40, fatG: 4.8, imageId: mediaId } },
    ]);
    await push(bob.token, [
      { entity: "waterEntry", op: "upsert", id: randomUUID(), data: { date: "2026-11-29", amountMl: 500, loggedAt: "2026-11-29T10:00:00Z" } },
    ]);
    expect(await headObject(media.key)).not.toBeNull();

    const response = await deleteMe(apiRequest("DELETE", "/api/v1/me", { token: alice.token }), none);
    expect(response.status).toBe(204);

    expect(await db.user.findUnique({ where: { id: alice.userId } })).toBeNull();
    expect(await db.foodEntry.count({ where: { userId: alice.userId } })).toBe(0);
    expect(await db.food.count({ where: { userId: alice.userId } })).toBe(0);
    expect(await db.recipeIngredient.count()).toBe(0);
    expect(await db.media.count()).toBe(0);
    expect(await db.session.count({ where: { userId: alice.userId } })).toBe(0);
    expect(await headObject(media.key)).toBeNull();
    expect((await getMe(apiRequest("GET", "/api/v1/me", { token: alice.token }), none)).status).toBe(401);

    // Andere Konten bleiben unberührt.
    expect(await db.waterEntry.count({ where: { userId: bob.userId } })).toBe(1);
  });
});

describe("Community", () => {
  it("veröffentlicht Beiträge mit Bild, Likes und Kommentaren", async () => {
    const alice = await signUp();
    const bob = await signUp();
    await push(alice.token, [{ entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice" } }]);
    const imageId = await uploadImage(alice.token, "post");
    const postId = randomUUID();

    const created = await createPost(alice.token, { id: postId, kind: "MACROS", text: "Tagesziel erreicht", imageId, payload: { kcal: 1850, proteinG: 130 } });
    expect(created.status).toBe(201);
    // Idempotent über die ID.
    expect((await createPost(alice.token, { id: postId, text: "Tagesziel erreicht" })).status).toBe(200);
    expect(await db.post.count()).toBe(1);
    expect((await createPost(alice.token, { id: randomUUID() })).status).toBe(422);

    const like = await likeRoute(apiRequest("PUT", `/api/v1/posts/${postId}/like`, { token: bob.token }), params({ id: postId }));
    expect(await readBody(like)).toEqual({ likedByMe: true, likeCount: 1 });
    await likeRoute(apiRequest("PUT", `/api/v1/posts/${postId}/like`, { token: bob.token }), params({ id: postId }));
    expect(await db.like.count()).toBe(1);

    const comment = await commentRoute(
      apiRequest("POST", `/api/v1/posts/${postId}/comments`, { token: bob.token, body: { id: randomUUID(), text: "Stark!" } }),
      params({ id: postId }),
    );
    expect(comment.status).toBe(201);

    const bobFeed = await feed(bob.token);
    expect(bobFeed).toHaveLength(1);
    expect(bobFeed[0]).toMatchObject({ id: postId, likeCount: 1, commentCount: 1, likedByMe: true, mine: false, author: { displayName: "Alice" } });
    expect((await feed(alice.token))[0]).toMatchObject({ likedByMe: false, mine: true });

    const unlike = await unlikeRoute(apiRequest("DELETE", `/api/v1/posts/${postId}/like`, { token: bob.token }), params({ id: postId }));
    expect(await readBody(unlike)).toEqual({ likedByMe: false, likeCount: 0 });
  });

  it("lässt nur eigene Beiträge löschen und entfernt dabei das Bild", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const imageId = await uploadImage(alice.token, "post");
    const media = await db.media.findUniqueOrThrow({ where: { id: imageId } });
    const postId = randomUUID();
    await createPost(alice.token, { id: postId, imageId });

    const foreign = await deletePostRoute(apiRequest("DELETE", `/api/v1/posts/${postId}`, { token: bob.token }), params({ id: postId }));
    expect(foreign.status).toBe(404);
    const own = await deletePostRoute(apiRequest("DELETE", `/api/v1/posts/${postId}`, { token: alice.token }), params({ id: postId }));
    expect(own.status).toBe(204);
    expect(await feed(bob.token)).toHaveLength(0);
    expect(await headObject(media.key)).toBeNull();
  });

  it("blendet blockierte Konten gegenseitig aus", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const carol = await signUp();
    const alicePost = randomUUID();
    await createPost(alice.token, { id: alicePost, text: "Von Alice" });
    await createPost(bob.token, { id: randomUUID(), text: "Von Bob" });
    await commentRoute(
      apiRequest("POST", `/api/v1/posts/${alicePost}/comments`, { token: bob.token, body: { id: randomUUID(), text: "Kommentar von Bob" } }),
      params({ id: alicePost }),
    );

    const blocked = await blockRoute(apiRequest("PUT", `/api/v1/blocks/${bob.userId}`, { token: alice.token }), params({ userId: bob.userId }));
    expect(blocked.status).toBe(204);
    expect((await blockRoute(apiRequest("PUT", `/api/v1/blocks/${alice.userId}`, { token: alice.token }), params({ userId: alice.userId }))).status).toBe(422);

    expect((await feed(alice.token)).map((post) => post.text)).toEqual(["Von Alice"]);
    expect((await feed(bob.token)).map((post) => post.text)).toEqual(["Von Bob"]);
    expect((await feed(carol.token)).map((post) => post.text).sort()).toEqual(["Von Alice", "Von Bob"]);

    const comments = await commentsRoute(apiRequest("GET", `/api/v1/posts/${alicePost}/comments`, { token: alice.token }), params({ id: alicePost }));
    expect((await readBody<{ comments: unknown[] }>(comments)).comments).toHaveLength(0);
    // Bob kann den Beitrag nicht mehr liken.
    expect((await likeRoute(apiRequest("PUT", `/api/v1/posts/${alicePost}/like`, { token: bob.token }), params({ id: alicePost }))).status).toBe(404);

    const list = await blocksRoute(apiRequest("GET", "/api/v1/blocks", { token: alice.token }), none);
    expect((await readBody<{ blocks: { userId: string }[] }>(list)).blocks.map((block) => block.userId)).toEqual([bob.userId]);

    await unblockRoute(apiRequest("DELETE", `/api/v1/blocks/${bob.userId}`, { token: alice.token }), params({ userId: bob.userId }));
    expect(await feed(alice.token)).toHaveLength(2);
  });

  it("nimmt Meldungen an, ohne Duplikate anzulegen, und blendet Moderiertes aus", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const postId = randomUUID();
    await createPost(alice.token, { id: postId, text: "Fragwürdiger Tipp" });
    const body = { targetType: "POST", targetId: postId, reason: "DANGEROUS_ADVICE", details: "Empfiehlt 500 kcal pro Tag" };

    const first = await reportRoute(apiRequest("POST", "/api/v1/reports", { token: bob.token, body }), none);
    expect(first.status).toBe(201);
    const second = await reportRoute(apiRequest("POST", "/api/v1/reports", { token: bob.token, body }), none);
    expect(second.status).toBe(200);
    expect(await db.report.count()).toBe(1);

    const self = await reportRoute(
      apiRequest("POST", "/api/v1/reports", { token: bob.token, body: { targetType: "USER", targetId: bob.userId, reason: "SPAM" } }),
      none,
    );
    expect(self.status).toBe(422);

    // Moderation blendet den Beitrag aus; ein gesperrtes Konto verschwindet ganz.
    await db.post.update({ where: { id: postId }, data: { hiddenAt: new Date(), hiddenReason: "Gefährlicher Rat" } });
    expect(await feed(bob.token)).toHaveLength(0);
    await db.post.update({ where: { id: postId }, data: { hiddenAt: null } });
    await db.user.update({ where: { id: alice.userId }, data: { blockedAt: new Date() } });
    expect(await feed(bob.token)).toHaveLength(0);
  });

  it("berechnet Challenge-Fortschritt aus synchronisierten Daten", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const trackingId = randomUUID();
    const volumeId = randomUUID();
    await db.challenge.createMany({
      data: [
        { id: trackingId, title: "7 Tage tracken", description: "Erfasse eine Woche lang jeden Tag dein Essen.", metric: "TRACKING_DAYS", target: 7, startDate: parseDay("2026-11-23"), endDate: parseDay("2026-11-29") },
        { id: volumeId, title: "10 Tonnen", description: "Bewege 10 000 kg.", metric: "TRAINING_VOLUME_KG", target: 10000, startDate: parseDay("2026-11-01"), endDate: parseDay("2026-11-30") },
        { id: randomUUID(), title: "Entwurf", description: "Noch nicht sichtbar.", metric: "WORKOUTS", target: 3, startDate: parseDay("2026-11-01"), endDate: parseDay("2026-11-30"), isPublished: false },
      ],
    });

    const entry = (date: string) => ({ entity: "foodEntry", op: "upsert", id: randomUUID(), data: { date, meal: "LUNCH", grams: 100, foodName: "Reis", kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3 } });
    const workoutId = randomUUID();
    const workoutExerciseId = randomUUID();
    await push(alice.token, [
      entry("2026-11-23"),
      entry("2026-11-23"),
      entry("2026-11-24"),
      entry("2026-11-29"),
      entry("2026-11-10"),
      { entity: "workout", op: "upsert", id: workoutId, data: { name: "Beine", date: "2026-11-25", finishedAt: "2026-11-25T18:00:00Z" } },
      { entity: "workoutExercise", op: "upsert", id: workoutExerciseId, data: { workoutId, exerciseName: "Kniebeugen", position: 0 } },
      { entity: "exerciseSet", op: "upsert", id: randomUUID(), data: { workoutExerciseId, position: 0, reps: 10, weightKg: 80, completed: true } },
      { entity: "exerciseSet", op: "upsert", id: randomUUID(), data: { workoutExerciseId, position: 1, reps: 8, weightKg: 85, completed: true } },
      { entity: "exerciseSet", op: "upsert", id: randomUUID(), data: { workoutExerciseId, position: 2, reps: 8, weightKg: 85, completed: false } },
    ]);

    for (const id of [trackingId, volumeId]) {
      const joined = await joinRoute(apiRequest("PUT", `/api/v1/challenges/${id}/participation`, { token: alice.token }), params({ id }));
      expect(joined.status).toBe(200);
    }
    await joinRoute(apiRequest("PUT", `/api/v1/challenges/${trackingId}/participation`, { token: bob.token }), params({ id: trackingId }));

    const list = await challengesRoute(apiRequest("GET", "/api/v1/challenges?today=2026-11-29", { token: alice.token }), none);
    const { challenges } = await readBody<{ challenges: { id: string; title: string; joined: boolean; progress: number; participantCount: number; completed: boolean }[] }>(list);
    expect(challenges.map((challenge) => challenge.title).sort()).toEqual(["10 Tonnen", "7 Tage tracken"]);
    expect(challenges.find((challenge) => challenge.id === trackingId)).toMatchObject({ joined: true, progress: 3, participantCount: 2, completed: false });
    // 10 × 80 + 8 × 85 = 1480 kg; der nicht abgeschlossene Satz zählt nicht.
    expect(challenges.find((challenge) => challenge.id === volumeId)).toMatchObject({ joined: true, progress: 1480 });

    const detail = await challengeRoute(apiRequest("GET", `/api/v1/challenges/${trackingId}`, { token: bob.token }), params({ id: trackingId }));
    const { challenge } = await readBody<{ challenge: { progress: number; leaderboard: { progress: number; me: boolean }[] } }>(detail);
    expect(challenge.progress).toBe(0);
    expect(challenge.leaderboard.map((row) => row.progress)).toEqual([3, 0]);
    expect(challenge.leaderboard[1].me).toBe(true);
  });
});
