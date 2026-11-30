import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as mediaRoute } from "@/app/api/media/[id]/route";
import { GET as followersRoute } from "@/app/api/v1/me/followers/route";
import { GET as followingRoute } from "@/app/api/v1/me/following/route";
import { GET as feedRoute } from "@/app/api/v1/posts/route";
import { DELETE as removeDeviceRoute, PUT as registerDeviceRoute } from "@/app/api/v1/push/device/route";
import { GET as storiesRoute } from "@/app/api/v1/stories/route";
import { POST as seenRoute } from "@/app/api/v1/stories/seen/route";
import { GET as profileRoute } from "@/app/api/v1/users/[id]/route";
import { GET as searchRoute } from "@/app/api/v1/users/search/route";
import { db, disconnectDb } from "@/lib/db";
import * as apns from "@/lib/push/apns";
import { whenPushesSettled } from "@/lib/push/notify";
import { apiRequest, params, readBody, signUp } from "../support/api";
import {
  block,
  capturePushes,
  createPost,
  follow,
  member,
  none,
  pull,
  push,
  share,
  unfollow,
  uploadImage,
  type Account,
  type Failure,
} from "../support/community";
import { resetDatabase } from "../support/db";

type Author = { id: string; displayName: string; avatarId: string | null };
type Summary = Author & { followedByMe: boolean };
type Profile = Author & {
  followerCount: number;
  followingCount: number;
  postCount: number;
  followedByMe: boolean;
  followsMe: boolean;
  blockedByMe: boolean;
  achievements: { key: string; unlockedAt: string }[];
};
type StoryGroup = {
  id: string;
  authors: Author[];
  duel: { id: string } | null;
  seen: boolean;
  latestAt: string;
  items: { id: string; text: string | null; author: Author; duelId: string | null; mine: boolean }[];
};
type Stories = { scope: "following" | "everyone"; groups: StoryGroup[] };

async function profileOf(viewer: Account, userId: string): Promise<Response> {
  return profileRoute(
    apiRequest("GET", `/api/v1/users/${userId}`, { token: viewer.token }),
    params({ id: userId }),
  );
}

async function search(viewer: Account, query: string): Promise<Response> {
  return searchRoute(apiRequest("GET", `/api/v1/users/search?${query}`, { token: viewer.token }), none);
}

async function stories(viewer: Account, query = ""): Promise<Stories> {
  const response = await storiesRoute(
    apiRequest("GET", `/api/v1/stories${query}`, { token: viewer.token }),
    none,
  );
  expect(response.status).toBe(200);
  return readBody<Stories>(response);
}

async function markSeen(viewer: Account, postIds: string[]): Promise<Response> {
  return seenRoute(
    apiRequest("POST", "/api/v1/stories/seen", { token: viewer.token, body: { postIds } }),
    none,
  );
}

/** Verschiebt den Zeitpunkt eines Beitrags (Stunden vor jetzt). */
async function age(postId: string, hours: number): Promise<void> {
  await db.post.update({
    where: { id: postId },
    data: { createdAt: new Date(Date.now() - hours * 60 * 60 * 1000) },
  });
}

async function registerDevice(account: Account, token: string, environment = "production") {
  return registerDeviceRoute(
    apiRequest("PUT", "/api/v1/push/device", { token: account.token, body: { token, environment } }),
    none,
  );
}

const deviceToken = (seed: string) => seed.repeat(64).slice(0, 64);

beforeEach(async () => {
  vi.restoreAllMocks();
  await whenPushesSettled();
  await resetDatabase();
});

afterAll(async () => {
  await whenPushesSettled();
  await disconnectDb();
});

describe("Folgen", () => {
  it("folgt und entfolgt idempotent und zählt Follower", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");

    const first = await follow(alice, bob.userId);
    expect(first.status).toBe(200);
    expect(await readBody(first)).toEqual({ followedByMe: true, followerCount: 1 });
    expect(await readBody(await follow(alice, bob.userId))).toEqual({ followedByMe: true, followerCount: 1 });
    expect(await readBody(await follow(carol, bob.userId))).toEqual({ followedByMe: true, followerCount: 2 });
    expect(await db.follow.count()).toBe(2);

    const removed = await unfollow(alice, bob.userId);
    expect(removed.status).toBe(200);
    expect(await readBody(removed)).toEqual({ followedByMe: false, followerCount: 1 });
    expect(await readBody(await unfollow(alice, bob.userId))).toEqual({ followedByMe: false, followerCount: 1 });
  });

  it("lehnt sich selbst, unbekannte, gelöschte und blockierte Konten ab", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const gone = await member("Gelöscht");
    await db.user.update({ where: { id: gone.userId }, data: { deletedAt: new Date() } });

    const self = await follow(alice, alice.userId);
    expect(self.status).toBe(400);
    expect((await readBody<Failure>(self)).error.code).toBe("bad_request");

    const unknown = await follow(alice, randomUUID());
    expect(unknown.status).toBe(404);
    expect((await readBody<Failure>(unknown)).error.code).toBe("not_found");
    expect((await follow(alice, gone.userId)).status).toBe(404);
    expect((await unfollow(alice, alice.userId)).status).toBe(400);
    expect((await unfollow(alice, randomUUID())).status).toBe(404);

    // Gesperrten Konten kann man nicht folgen, aber weiterhin entfolgen.
    const banned = await member("Gesperrt");
    await follow(alice, banned.userId);
    await db.user.update({ where: { id: banned.userId }, data: { blockedAt: new Date() } });
    expect((await follow(alice, banned.userId)).status).toBe(404);
    expect(await readBody(await unfollow(alice, banned.userId))).toEqual({ followedByMe: false, followerCount: 0 });
    expect((await follow(alice, "keine-uuid")).status).toBe(404);

    expect((await block(bob, alice.userId)).status).toBe(204);
    for (const [from, to] of [[alice, bob], [bob, alice]] as const) {
      const response = await follow(from, to.userId);
      expect(response.status).toBe(403);
      expect((await readBody<Failure>(response)).error.code).toBe("forbidden");
    }
    expect(await db.follow.count()).toBe(0);
  });

  it("entfernt beim Blockieren das Folgen in beide Richtungen", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");
    await follow(alice, bob.userId);
    await follow(bob, alice.userId);
    await follow(carol, bob.userId);

    expect((await block(alice, bob.userId)).status).toBe(204);

    expect(await db.follow.findMany()).toEqual([
      expect.objectContaining({ followerId: carol.userId, followingId: bob.userId }),
    ]);
  });

  it("listet, wem ich folge und wer mir folgt", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");
    await follow(alice, bob.userId);
    await follow(alice, carol.userId);
    await follow(bob, alice.userId);
    await follow(carol, alice.userId);
    await db.follow.update({
      where: { followerId_followingId: { followerId: alice.userId, followingId: bob.userId } },
      data: { createdAt: new Date(Date.now() - 60_000) },
    });
    await unfollow(alice, carol.userId);
    await follow(alice, carol.userId);

    const following = await readBody<{ users: Summary[] }>(
      await followingRoute(apiRequest("GET", "/api/v1/me/following", { token: alice.token }), none),
    );
    // Neueste zuerst.
    expect(following.users).toEqual([
      { id: carol.userId, displayName: "Carol", avatarId: null, followedByMe: true },
      { id: bob.userId, displayName: "Bob", avatarId: null, followedByMe: true },
    ]);

    await unfollow(alice, bob.userId);
    const followers = await readBody<{ users: Summary[] }>(
      await followersRoute(apiRequest("GET", "/api/v1/me/followers", { token: alice.token }), none),
    );
    expect(followers.users).toHaveLength(2);
    expect(followers.users.find((user) => user.id === bob.userId)?.followedByMe).toBe(false);
    expect(followers.users.find((user) => user.id === carol.userId)?.followedByMe).toBe(true);
  });
});

describe("Profile und Suche", () => {
  it("liefert das Profil mit Zählern, Beziehungen und Erfolgen", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");
    await follow(alice, bob.userId);
    await follow(bob, alice.userId);
    await follow(carol, bob.userId);
    await share(bob.token, "Sichtbar");
    const hidden = await share(bob.token, "Ausgeblendet");
    await db.post.update({ where: { id: hidden }, data: { hiddenAt: new Date() } });
    await push(bob.token, [
      { entity: "achievement", op: "upsert", id: randomUUID(), data: { key: "first_workout", unlockedAt: "2026-11-20T08:00:00Z" } },
      { entity: "achievement", op: "upsert", id: randomUUID(), data: { key: "water_7_days", unlockedAt: "2026-11-25T08:00:00Z" } },
    ]);

    const response = await profileOf(alice, bob.userId);
    expect(response.status).toBe(200);
    expect((await readBody<{ user: Profile }>(response)).user).toEqual({
      id: bob.userId,
      displayName: "Bob",
      avatarId: null,
      followerCount: 2,
      followingCount: 1,
      postCount: 1,
      followedByMe: true,
      followsMe: true,
      blockedByMe: false,
      achievements: [
        { key: "water_7_days", unlockedAt: "2026-11-25T08:00:00.000Z" },
        { key: "first_workout", unlockedAt: "2026-11-20T08:00:00.000Z" },
      ],
    });

    const fromCarol = (await readBody<{ user: Profile }>(await profileOf(carol, bob.userId))).user;
    expect(fromCarol).toMatchObject({ followedByMe: true, followsMe: false });
    const own = (await readBody<{ user: Profile }>(await profileOf(bob, bob.userId))).user;
    expect(own).toMatchObject({ followedByMe: false, followsMe: false, blockedByMe: false, postCount: 1 });

    expect((await profileOf(alice, randomUUID())).status).toBe(404);
    expect((await profileOf(alice, "keine-uuid")).status).toBe(404);
  });

  it("zeigt blockierte Konten nur der Person, die blockiert hat", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    await share(bob.token, "Von Bob");
    await block(alice, bob.userId);

    const mine = (await readBody<{ user: Profile }>(await profileOf(alice, bob.userId))).user;
    expect(mine).toMatchObject({ blockedByMe: true, postCount: 0, followedByMe: false });
    expect((await profileOf(bob, alice.userId)).status).toBe(404);
  });

  it("sucht Konten nach Anzeigename, ohne mich, Gesperrte und Blockierte", async () => {
    const alice = await member("Alice");
    const marta = await member("Marta");
    const martin = await member("martin_92");
    const tamara = await member("Tamara");
    const blockedByAdmin = await member("Marco");
    const blockedByMe = await member("Marlene");
    const blocksMe = await member("Marius");
    const deleted = await member("Mareike");
    await member("Alice Mar");
    await signUp(); // ohne Anzeigename
    await db.user.update({ where: { id: blockedByAdmin.userId }, data: { blockedAt: new Date() } });
    await db.user.update({ where: { id: deleted.userId }, data: { deletedAt: new Date() } });
    await block(alice, blockedByMe.userId);
    await block(blocksMe, alice.userId);
    await follow(alice, martin.userId);

    const response = await search(alice, "q=MAR");
    expect(response.status).toBe(200);
    const { users } = await readBody<{ users: Summary[] }>(response);
    // Treffer am Wortanfang zuerst, danach «enthält».
    expect(users.map((user) => user.displayName)).toEqual(["Marta", "martin_92", "Alice Mar", "Tamara"]);
    expect(users.find((user) => user.id === martin.userId)).toEqual({
      id: martin.userId,
      displayName: "martin_92",
      avatarId: null,
      followedByMe: true,
    });
    expect(users.find((user) => user.id === marta.userId)?.followedByMe).toBe(false);
    expect(users.some((user) => user.id === tamara.userId)).toBe(true);

    const self = await readBody<{ users: Summary[] }>(await search(alice, "q=alice"));
    expect(self.users.map((user) => user.displayName)).toEqual(["Alice Mar"]);

    expect((await readBody<{ users: Summary[] }>(await search(alice, "q=mar&limit=2"))).users).toHaveLength(2);
    // Platzhalter der Datenbank sind gewöhnliche Zeichen.
    expect((await readBody<{ users: Summary[] }>(await search(alice, "q=%25%25"))).users).toEqual([]);
    expect((await readBody<{ users: Summary[] }>(await search(alice, "q=n_9"))).users).toHaveLength(1);

    const tooShort = await search(alice, "q=m");
    expect(tooShort.status).toBe(422);
    expect((await readBody<Failure>(tooShort)).error.code).toBe("validation_failed");
    expect((await search(alice, "q=mar&limit=51")).status).toBe(422);
  });
});

describe("Storys", () => {
  it("gruppiert Beiträge der letzten 24 Stunden pro Konto", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");
    await follow(alice, bob.userId);
    const old = await share(bob.token, "Vorgestern");
    const first = await share(bob.token, "Früh");
    const second = await share(bob.token, "Spät");
    await age(old, 25);
    await age(first, 5);
    await age(second, 1);
    const fromCarol = await share(carol.token, "Von Carol");
    await age(fromCarol, 2);
    const deleted = await share(bob.token, "Gelöscht");
    await db.post.update({ where: { id: deleted }, data: { deletedAt: new Date() } });
    const moderated = await share(bob.token, "Ausgeblendet");
    await db.post.update({ where: { id: moderated }, data: { hiddenAt: new Date() } });

    // Ohne `scope` gilt die Einstellung im Profil (Standard: gefolgte Konten).
    const following = await stories(alice);
    expect(following.scope).toBe("following");
    expect(following.groups).toHaveLength(1);
    const [group] = following.groups;
    expect(group).toMatchObject({
      id: `user:${bob.userId}`,
      authors: [{ id: bob.userId, displayName: "Bob", avatarId: null }],
      duel: null,
      seen: false,
    });
    // Älteste zuerst, ohne den Beitrag ausserhalb des Zeitfensters.
    expect(group.items.map((item) => item.text)).toEqual(["Früh", "Spät"]);
    expect(group.items[0]).toMatchObject({ id: first, duelId: null, mine: false, author: { id: bob.userId } });
    expect(group.latestAt).toBe(
      (await db.post.findUniqueOrThrow({ where: { id: second } })).createdAt.toISOString(),
    );

    const everyone = await stories(alice, "?scope=everyone");
    expect(everyone.scope).toBe("everyone");
    expect(everyone.groups.map((item) => item.id)).toEqual([`user:${bob.userId}`, `user:${carol.userId}`]);

    await push(alice.token, [
      { entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice", storyScope: "EVERYONE" } },
    ]);
    expect((await stories(alice)).scope).toBe("everyone");
    expect((await stories(alice, "?scope=following")).groups).toHaveLength(1);

    const invalid = await storiesRoute(apiRequest("GET", "/api/v1/stories?scope=alle", { token: alice.token }), none);
    expect(invalid.status).toBe(422);
  });

  it("stellt die eigene Gruppe voran, dann Ungesehenes, und merkt Gesehenes", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");
    const dave = await member("Dave");
    for (const other of [bob, carol, dave]) await follow(alice, other.userId);
    const own = await share(alice.token, "Mein Beitrag");
    const bobOne = await share(bob.token, "Bob 1");
    const bobTwo = await share(bob.token, "Bob 2");
    const carolOne = await share(carol.token, "Carol 1");
    const daveOne = await share(dave.token, "Dave 1");
    await age(own, 10);
    await age(bobOne, 6);
    await age(bobTwo, 1);
    await age(carolOne, 3);
    await age(daveOne, 2);

    const ids = async () => (await stories(alice)).groups.map((group) => group.id);
    expect(await ids()).toEqual([
      `user:${alice.userId}`,
      `user:${bob.userId}`,
      `user:${dave.userId}`,
      `user:${carol.userId}`,
    ]);
    // Eigene Beiträge gelten als gesehen.
    expect((await stories(alice)).groups[0].seen).toBe(true);

    // Erst wenn alle Einträge einer Gruppe gesehen sind, gilt sie als gesehen.
    expect((await markSeen(alice, [bobOne, randomUUID()])).status).toBe(204);
    expect((await stories(alice)).groups.find((group) => group.id === `user:${bob.userId}`)?.seen).toBe(false);
    expect((await markSeen(alice, [bobTwo, bobOne])).status).toBe(204);
    expect(await db.storyView.count()).toBe(2);

    const after = await stories(alice);
    expect(after.groups.map((group) => [group.id, group.seen])).toEqual([
      [`user:${alice.userId}`, true],
      [`user:${dave.userId}`, false],
      [`user:${carol.userId}`, false],
      [`user:${bob.userId}`, true],
    ]);
    // Gesehen ist pro Person: Für Carol bleibt Bobs Story neu.
    await follow(carol, bob.userId);
    expect((await stories(carol)).groups.find((group) => group.id === `user:${bob.userId}`)?.seen).toBe(false);

    expect((await markSeen(alice, [])).status).toBe(422);
    expect((await markSeen(alice, Array.from({ length: 51 }, () => randomUUID()))).status).toBe(422);
  });

  it("zeigt höchstens zehn Einträge pro Gruppe und blendet Blockierte aus", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");
    for (let index = 0; index < 12; index += 1) {
      const id = await share(bob.token, `Beitrag ${index}`);
      await age(id, 12 - index);
    }
    await share(carol.token, "Von Carol");

    const before = await stories(alice, "?scope=everyone");
    expect(before.groups).toHaveLength(2);
    const bobGroup = before.groups.find((group) => group.id === `user:${bob.userId}`);
    // Die zehn jüngsten, älteste zuerst.
    expect(bobGroup?.items.map((item) => item.text)).toEqual(
      Array.from({ length: 10 }, (_, index) => `Beitrag ${index + 2}`),
    );

    await block(carol, alice.userId);
    await block(alice, bob.userId);
    expect((await stories(alice, "?scope=everyone")).groups).toEqual([]);
    // Wer von der Moderation gesperrt ist, erscheint nirgends.
    const dave = await member("Dave");
    await share(dave.token, "Von Dave");
    await db.user.update({ where: { id: dave.userId }, data: { blockedAt: new Date() } });
    expect((await stories(alice, "?scope=everyone")).groups).toEqual([]);
  });
});

describe("Profil: Community-Einstellungen im Sync", () => {
  it("speichert storyScope und pushScope und lässt sie bei älteren Apps unverändert", async () => {
    const alice = await signUp();
    const initial = await pull(alice.token);
    expect(initial.changes.profile).toMatchObject({ avatarId: null, storyScope: "FOLLOWING", pushScope: "FOLLOWING" });

    const [applied] = await push(alice.token, [
      { entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice", storyScope: "EVERYONE", pushScope: "OFF" } },
    ]);
    expect(applied.status).toBe("applied");
    expect((await pull(alice.token)).changes.profile).toMatchObject({ storyScope: "EVERYONE", pushScope: "OFF" });

    // Eine App-Version, die die Felder nicht kennt, überschreibt sie nicht.
    await push(alice.token, [{ entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice" } }]);
    expect((await pull(alice.token)).changes.profile).toMatchObject({ storyScope: "EVERYONE", pushScope: "OFF" });

    const [invalid] = await push(alice.token, [
      { entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice", pushScope: "LAUT" } },
    ]);
    expect(invalid).toMatchObject({ status: "rejected", code: "validation_failed" });
  });

  it("setzt ein Profilbild, zeigt es anderen Mitgliedern und lehnt fremde Bilder ab", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const avatarId = await uploadImage(alice.token, "avatar");
    const foreignId = await uploadImage(bob.token, "avatar");
    const privateId = await uploadImage(alice.token, "foodEntry");

    const [applied] = await push(alice.token, [
      { entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice", avatarId } },
    ]);
    expect(applied.status).toBe("applied");
    expect((await pull(alice.token)).changes.profile).toMatchObject({ avatarId });

    // Jedes angemeldete Mitglied darf das Profilbild laden.
    const viewed = await mediaRoute(
      apiRequest("GET", `/api/media/${avatarId}?format=json`, { token: bob.token }),
      params({ id: avatarId }),
    );
    expect(viewed.status).toBe(200);

    // Beiträge und Profil tragen das Bild der Autorin.
    await share(alice.token, "Mit Profilbild");
    const feed = await readBody<{ posts: { author: Author; duelId: string | null }[] }>(
      await feedRoute(apiRequest("GET", "/api/v1/posts", { token: bob.token }), none),
    );
    expect(feed.posts[0]).toMatchObject({ author: { id: alice.userId, displayName: "Alice", avatarId }, duelId: null });
    expect((await readBody<{ user: Profile }>(await profileOf(bob, alice.userId))).user.avatarId).toBe(avatarId);

    for (const invalidId of [foreignId, randomUUID()]) {
      const [rejected] = await push(alice.token, [
        { entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Neu", avatarId: invalidId } },
      ]);
      expect(rejected).toMatchObject({ status: "rejected", code: "invalid_media" });
    }
    // Die abgelehnte Änderung wurde als Ganzes verworfen.
    expect(await db.user.findUniqueOrThrow({ where: { id: alice.userId } })).toMatchObject({ displayName: "Alice", avatarId });

    // Ein privat hochgeladenes Bild wird als Profilbild für Mitglieder sichtbar; das alte verschwindet.
    await push(alice.token, [
      { entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice", avatarId: privateId } },
    ]);
    expect((await db.media.findUniqueOrThrow({ where: { id: privateId } })).access).toBe("AUTHENTICATED");
    expect((await db.media.findUniqueOrThrow({ where: { id: avatarId } })).deletedAt).not.toBeNull();

    // Ohne das Feld bleibt das Bild, mit `null` wird es entfernt.
    await push(alice.token, [{ entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice" } }]);
    expect((await pull(alice.token)).changes.profile).toMatchObject({ avatarId: privateId });
    await push(alice.token, [
      { entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice", avatarId: null } },
    ]);
    expect((await pull(alice.token)).changes.profile).toMatchObject({ avatarId: null });
  });
});

describe("Push-Mitteilungen", () => {
  it("registriert Geräte, ordnet ein Token neu zu und meldet es ab", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const token = deviceToken("ab");

    expect((await registerDevice(alice, token.toUpperCase(), "sandbox")).status).toBe(204);
    expect(await db.pushDevice.findMany()).toEqual([
      expect.objectContaining({ userId: alice.userId, token, environment: "SANDBOX" }),
    ]);
    // Idempotent über das Token; die Umgebung folgt der letzten Meldung.
    expect((await registerDevice(alice, token, "production")).status).toBe(204);
    expect(await db.pushDevice.findMany()).toEqual([
      expect.objectContaining({ userId: alice.userId, environment: "PRODUCTION" }),
    ]);

    // Meldet sich auf dem Gerät ein anderes Konto an, wandert das Token mit.
    expect((await registerDevice(bob, token)).status).toBe(204);
    expect(await db.pushDevice.findMany()).toEqual([expect.objectContaining({ userId: bob.userId, token })]);

    const remove = (account: Account, value: string) =>
      removeDeviceRoute(
        apiRequest("DELETE", "/api/v1/push/device", { token: account.token, body: { token: value } }),
        none,
      );
    // Ein fremdes Token lässt sich nicht abmelden.
    expect((await remove(alice, token)).status).toBe(204);
    expect(await db.pushDevice.count()).toBe(1);
    expect((await remove(bob, token)).status).toBe(204);
    expect((await remove(bob, token)).status).toBe(204);
    expect(await db.pushDevice.count()).toBe(0);

    for (const body of [{ token: "kein-hex", environment: "production" }, { token, environment: "test" }, { token: "abcd", environment: "sandbox" }]) {
      const response = await registerDeviceRoute(
        apiRequest("PUT", "/api/v1/push/device", { token: alice.token, body }),
        none,
      );
      expect(response.status).toBe(422);
    }
    expect((await registerDeviceRoute(apiRequest("PUT", "/api/v1/push/device", { body: { token, environment: "sandbox" } }), none)).status).toBe(401);
  });

  it("benachrichtigt bei einem neuen Beitrag nach pushScope", async () => {
    const author = await member("Autorin");
    const followerDefault = await member("Folgt Standard");
    const followerEveryone = await member("Folgt Alle", { pushScope: "EVERYONE" });
    const followerOff = await member("Folgt Aus", { pushScope: "OFF" });
    const strangerEveryone = await member("Fremd Alle", { pushScope: "EVERYONE" });
    const strangerFollowing = await member("Fremd Standard");
    const blockedEveryone = await member("Blockiert Alle", { pushScope: "EVERYONE" });
    const blockerEveryone = await member("Blockiert mich", { pushScope: "EVERYONE" });
    const withoutDevice = await member("Ohne Gerät", { pushScope: "EVERYONE" });
    await push(author.token, [
      { entity: "profile", op: "upsert", id: author.userId, data: { displayName: "Autorin", pushScope: "EVERYONE" } },
    ]);

    const tokens = new Map<string, string>();
    const accounts = { author, followerDefault, followerEveryone, followerOff, strangerEveryone, strangerFollowing, blockedEveryone, blockerEveryone };
    for (const [index, [name, account]] of Object.entries(accounts).entries()) {
      const token = deviceToken(`${index}a`);
      tokens.set(token, name);
      await registerDevice(account, token);
    }
    // Zwei Geräte desselben Kontos erhalten beide die Mitteilung.
    const secondDevice = deviceToken("ff");
    tokens.set(secondDevice, "followerDefault");
    await registerDevice(followerDefault, secondDevice);

    for (const follower of [followerDefault, followerEveryone, followerOff]) await follow(follower, author.userId);
    await block(author, blockedEveryone.userId);
    await block(blockerEveryone, author.userId);
    expect(withoutDevice.userId).toBeTruthy();

    const pushes = capturePushes();
    const postId = await share(author.token, "Neuer Erfolg", { kind: "ACHIEVEMENT", payload: { key: "first_workout" } });
    const sent = await pushes.settle();

    expect(sent.map((item) => tokens.get(item.token)).sort()).toEqual([
      "followerDefault",
      "followerDefault",
      "followerEveryone",
      "strangerEveryone",
    ]);
    expect(sent[0].payload).toEqual({
      aps: { alert: { title: "Autorin", body: "hat einen Erfolg geteilt" }, sound: "default" },
      kind: "post",
      postId,
      userId: author.userId,
    });

    pushes.clear();
    await share(author.token, "Text");
    expect((await pushes.settle())[0].payload.aps.alert.body).toBe("hat einen Beitrag geteilt");
  });

  it("sendet ohne APNs-Konfiguration nichts und lässt Beiträge nie am Versand scheitern", async () => {
    const author = await member("Autorin");
    const follower = await member("Folgt");
    await follow(follower, author.userId);
    await registerDevice(follower, deviceToken("1b"));

    expect(apns.isPushConfigured()).toBe(false);
    const send = vi.spyOn(apns.pushSender, "send");
    await share(author.token, "Ohne Konfiguration");
    await whenPushesSettled();
    expect(send).not.toHaveBeenCalled();

    // Mit Konfiguration, aber gestörtem Versand: Der Beitrag entsteht trotzdem.
    vi.spyOn(apns, "isPushConfigured").mockReturnValue(true);
    send.mockRejectedValue(new Error("APNs nicht erreichbar"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await createPost(author.token, { id: randomUUID(), text: "Trotz Störung" });
    expect(response.status).toBe(201);
    await whenPushesSettled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalled();
    expect(await db.pushDevice.count()).toBe(1);
  });

  it("entfernt Tokens, die Apple als abgemeldet meldet", async () => {
    const author = await member("Autorin");
    const follower = await member("Folgt");
    await follow(follower, author.userId);
    const goneToken = deviceToken("1c");
    const badToken = deviceToken("2c");
    const keptToken = deviceToken("3c");
    const busyToken = deviceToken("4c");
    for (const token of [goneToken, badToken, keptToken, busyToken]) await registerDevice(follower, token);

    const pushes = capturePushes((token) => {
      if (token === goneToken) return { ok: false, gone: true, status: 410, reason: "Unregistered" };
      if (token === badToken) return { ok: false, gone: true, status: 400, reason: "BadDeviceToken" };
      if (token === busyToken) return { ok: false, gone: false, status: 503, reason: "ServiceUnavailable" };
      return { ok: true };
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await share(author.token, "Beitrag");
    expect(await pushes.settle()).toHaveLength(4);

    expect((await db.pushDevice.findMany({ orderBy: { token: "asc" } })).map((device) => device.token)).toEqual([
      keptToken,
      busyToken,
    ]);
  });

  it("meldet neue Follower, sofern Mitteilungen nicht abgeschaltet sind", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const quiet = await member("Still", { pushScope: "OFF" });
    await registerDevice(bob, deviceToken("1d"));
    await registerDevice(quiet, deviceToken("2d"));
    const pushes = capturePushes();

    await follow(alice, bob.userId);
    await follow(alice, quiet.userId);
    expect(await pushes.settle()).toEqual([
      {
        token: deviceToken("1d"),
        payload: {
          aps: { alert: { title: "Alice", body: "folgt dir jetzt" }, sound: "default" },
          kind: "follow",
          userId: alice.userId,
        },
      },
    ]);

    // Erneutes Folgen löst nichts aus, auch nicht nach Entfolgen und Folgen.
    pushes.clear();
    await follow(alice, bob.userId);
    await unfollow(alice, bob.userId);
    await follow(alice, bob.userId);
    expect(await pushes.settle()).toEqual([]);
    expect(await db.follow.count()).toBe(2);
  });
});
