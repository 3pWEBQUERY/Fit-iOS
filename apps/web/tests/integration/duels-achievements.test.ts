import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as acceptRoute } from "@/app/api/v1/duels/[id]/accept/route";
import { POST as declineRoute } from "@/app/api/v1/duels/[id]/decline/route";
import { DELETE as cancelRoute, GET as duelRoute } from "@/app/api/v1/duels/[id]/route";
import { GET as duelsRoute, POST as createDuelRoute } from "@/app/api/v1/duels/route";
import { GET as exportRoute } from "@/app/api/v1/me/export/route";
import { DELETE as deleteMe } from "@/app/api/v1/me/route";
import { PUT as registerDeviceRoute } from "@/app/api/v1/push/device/route";
import { GET as storiesRoute } from "@/app/api/v1/stories/route";
import { POST as seenRoute } from "@/app/api/v1/stories/seen/route";
import { db, disconnectDb } from "@/lib/db";
import { parseDay } from "@/lib/dates";
import { DUEL_MAX_OPEN_PER_CREATOR } from "@/lib/duels";
import { whenPushesSettled } from "@/lib/push/notify";
import { apiRequest, params, readBody, signUp } from "../support/api";
import {
  block,
  capturePushes,
  createPost,
  day,
  follow,
  member,
  none,
  pull,
  push,
  share,
  uploadImage,
  type Account,
  type Failure,
} from "../support/community";
import { resetDatabase } from "../support/db";

type Side = { user: { id: string; displayName: string; avatarId: string | null }; score: number };
type Duel = {
  id: string;
  createdAt: string;
  metric: string;
  startDate: string;
  endDate: string;
  status: "PENDING" | "ACTIVE" | "DECLINED" | "CANCELLED" | "FINISHED";
  creator: Side;
  opponent: Side;
  winnerId: string | null;
  isTie: boolean;
  mine: "creator" | "opponent" | null;
};

function challenge(creator: Account, opponent: Account, overrides: Record<string, unknown> = {}) {
  return createDuelRoute(
    apiRequest("POST", "/api/v1/duels", {
      token: creator.token,
      body: {
        id: randomUUID(),
        opponentId: opponent.userId,
        metric: "WORKOUTS",
        startDate: day(0),
        endDate: day(6),
        ...overrides,
      },
    }),
    none,
  );
}

async function created(response: Response): Promise<Duel> {
  expect(response.status).toBe(201);
  return (await readBody<{ duel: Duel }>(response)).duel;
}

const accept = (account: Account, id: string, query = "") =>
  acceptRoute(
    apiRequest("POST", `/api/v1/duels/${id}/accept${query}`, { token: account.token }),
    params({ id }),
  );
const decline = (account: Account, id: string) =>
  declineRoute(
    apiRequest("POST", `/api/v1/duels/${id}/decline`, { token: account.token }),
    params({ id }),
  );
const cancel = (account: Account, id: string) =>
  cancelRoute(apiRequest("DELETE", `/api/v1/duels/${id}`, { token: account.token }), params({ id }));

async function getDuel(account: Account, id: string, query = ""): Promise<Response> {
  return duelRoute(
    apiRequest("GET", `/api/v1/duels/${id}${query}`, { token: account.token }),
    params({ id }),
  );
}

async function duelOf(account: Account, id: string, query = ""): Promise<Duel> {
  const response = await getDuel(account, id, query);
  expect(response.status).toBe(200);
  return (await readBody<{ duel: Duel }>(response)).duel;
}

async function listDuels(account: Account, query = ""): Promise<Duel[]> {
  const response = await duelsRoute(apiRequest("GET", `/api/v1/duels${query}`, { token: account.token }), none);
  expect(response.status).toBe(200);
  return (await readBody<{ duels: Duel[] }>(response)).duels;
}

/** Ein abgeschlossenes Workout mit einem Satz (Wiederholungen × Gewicht). */
function workout(date: string, reps = 10, weightKg = 50) {
  const workoutId = randomUUID();
  const workoutExerciseId = randomUUID();
  return [
    { entity: "workout", op: "upsert" as const, id: workoutId, data: { name: "Training", date, startedAt: `${date}T08:00:00Z`, finishedAt: `${date}T09:00:00Z` } },
    { entity: "workoutExercise", op: "upsert" as const, id: workoutExerciseId, data: { workoutId, exerciseName: "Kniebeuge", position: 0 } },
    { entity: "exerciseSet", op: "upsert" as const, id: randomUUID(), data: { workoutExerciseId, position: 0, reps, weightKg, completed: true } },
  ];
}

function water(date: string, amountMl: number) {
  return { entity: "waterEntry", op: "upsert" as const, id: randomUUID(), data: { date, amountMl, loggedAt: `${date}T10:00:00Z` } };
}

/** Verschiebt den Zeitraum eines Wettkampfs, z. B. um ihn enden zu lassen. */
async function reschedule(id: string, startDate: string, endDate: string): Promise<void> {
  await db.duel.update({ where: { id }, data: { startDate: parseDay(startDate), endDate: parseDay(endDate) } });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await whenPushesSettled();
  await resetDatabase();
});

afterAll(async () => {
  await whenPushesSettled();
  await disconnectDb();
});

describe("Erfolge im Sync", () => {
  it("speichert Erfolge, liefert sie beim Pull und im Export", async () => {
    const alice = await member("Alice");
    const id = randomUUID();
    const results = await push(alice.token, [
      { entity: "achievement", op: "upsert", id, data: { key: "first_workout", unlockedAt: "2026-11-28T18:30:00+01:00" } },
    ]);
    expect(results).toEqual([{ entity: "achievement", id, status: "applied" }]);
    // Idempotent über die ID.
    expect((await push(alice.token, [
      { entity: "achievement", op: "upsert", id, data: { key: "first_workout", unlockedAt: "2026-11-28T18:30:00+01:00" } },
    ]))[0].status).toBe("applied");

    const pulled = await pull(alice.token);
    expect(pulled.changes.achievements).toEqual([
      {
        id,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
        deletedAt: null,
        rev: expect.stringMatching(/^\d+$/),
        key: "first_workout",
        unlockedAt: "2026-11-28T17:30:00.000Z",
      },
    ]);
    // Andere Konten sehen fremde Erfolge nicht im Sync.
    expect((await pull((await member("Bob")).token)).changes.achievements).toEqual([]);

    const exported = await readBody<{ achievements: { id: string; key: string }[] }>(
      await exportRoute(apiRequest("GET", "/api/v1/me/export", { token: alice.token }), none),
    );
    expect(exported.achievements).toEqual([expect.objectContaining({ id, key: "first_workout" })]);
  });

  it("meldet einen doppelten Schlüssel als gelöscht und behält die erste Zeile", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const first = randomUUID();
    const duplicate = randomUUID();
    await push(alice.token, [
      { entity: "achievement", op: "upsert", id: first, data: { key: "water_7_days", unlockedAt: "2026-11-20T08:00:00Z" } },
    ]);

    // Ein zweites Gerät hat denselben Erfolg unter eigener ID freigeschaltet.
    const [result] = await push(alice.token, [
      { entity: "achievement", op: "upsert", id: duplicate, data: { key: "water_7_days", unlockedAt: "2026-11-21T08:00:00Z" } },
    ]);
    expect(result).toEqual({ entity: "achievement", id: duplicate, status: "deleted" });
    expect((await pull(alice.token)).changes.achievements.map((item) => item.id)).toEqual([first]);

    // Derselbe Schlüssel bei einem anderen Konto ist ein eigener Erfolg.
    const [other] = await push(bob.token, [
      { entity: "achievement", op: "upsert", id: randomUUID(), data: { key: "water_7_days", unlockedAt: "2026-11-21T08:00:00Z" } },
    ]);
    expect(other.status).toBe("applied");
    // Fremde IDs bleiben tabu.
    const [foreign] = await push(bob.token, [
      { entity: "achievement", op: "upsert", id: first, data: { key: "water_7_days", unlockedAt: "2026-11-21T08:00:00Z" } },
    ]);
    expect(foreign).toMatchObject({ status: "rejected", code: "forbidden" });
  });

  it("löscht per Tombstone und lehnt ungültige Schlüssel ab", async () => {
    const alice = await member("Alice");
    const id = randomUUID();
    await push(alice.token, [
      { entity: "achievement", op: "upsert", id, data: { key: "streak_30", unlockedAt: "2026-11-20T08:00:00Z" } },
    ]);
    const cursor = (await pull(alice.token)).cursor;

    expect((await push(alice.token, [{ entity: "achievement", op: "delete", id }]))[0].status).toBe("applied");
    const after = await pull(alice.token, cursor);
    expect(after.changes.achievements).toEqual([expect.objectContaining({ id, deletedAt: expect.any(String) })]);

    // Löschungen gewinnen: weder dieselbe ID noch derselbe Schlüssel leben wieder auf.
    const again = await push(alice.token, [
      { entity: "achievement", op: "upsert", id, data: { key: "streak_30", unlockedAt: "2026-11-22T08:00:00Z" } },
      { entity: "achievement", op: "upsert", id: randomUUID(), data: { key: "streak_30", unlockedAt: "2026-11-22T08:00:00Z" } },
    ]);
    expect(again.map((item) => item.status)).toEqual(["deleted", "deleted"]);

    for (const key of ["ab", "Mit Leerzeichen", "GROSS", "x".repeat(41)]) {
      const [invalid] = await push(alice.token, [
        { entity: "achievement", op: "upsert", id: randomUUID(), data: { key, unlockedAt: "2026-11-20T08:00:00Z" } },
      ]);
      expect(invalid).toMatchObject({ status: "rejected", code: "validation_failed" });
    }
    const [noDate] = await push(alice.token, [
      { entity: "achievement", op: "upsert", id: randomUUID(), data: { key: "valid_key" } },
    ]);
    expect(noDate).toMatchObject({ status: "rejected", code: "validation_failed" });
  });
});

describe("Wettkämpfe", () => {
  it("legt eine Herausforderung an und liefert sie beiden Seiten", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");
    const id = randomUUID();
    const body = { id, opponentId: bob.userId, metric: "TRAINING_VOLUME_KG", startDate: day(0), endDate: day(6) };

    const duel = await created(
      await createDuelRoute(apiRequest("POST", "/api/v1/duels", { token: alice.token, body }), none),
    );
    expect(duel).toEqual({
      id,
      createdAt: expect.any(String),
      metric: "TRAINING_VOLUME_KG",
      startDate: day(0),
      endDate: day(6),
      status: "PENDING",
      creator: { user: { id: alice.userId, displayName: "Alice", avatarId: null }, score: 0 },
      opponent: { user: { id: bob.userId, displayName: "Bob", avatarId: null }, score: 0 },
      winnerId: null,
      isTie: false,
      mine: "creator",
    });

    // Idempotent über die ID, auch mit abweichendem Inhalt.
    await created(
      await createDuelRoute(
        apiRequest("POST", "/api/v1/duels", { token: alice.token, body: { ...body, metric: "WORKOUTS" } }),
        none,
      ),
    );
    expect(await db.duel.count()).toBe(1);
    expect((await duelOf(alice, id)).metric).toBe("TRAINING_VOLUME_KG");
    // Dieselbe ID von einem anderen Konto ist ein Konflikt.
    const taken = await createDuelRoute(
      apiRequest("POST", "/api/v1/duels", { token: carol.token, body: { ...body, opponentId: alice.userId } }),
      none,
    );
    expect(taken.status).toBe(409);

    expect((await duelOf(bob, id)).mine).toBe("opponent");
    expect((await getDuel(carol, id)).status).toBe(404);
    expect((await getDuel(alice, randomUUID())).status).toBe(404);
    expect((await getDuel(alice, "keine-uuid")).status).toBe(404);
  });

  it("prüft Gegner, Dauer, Beginn und die Obergrenze offener Wettkämpfe", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const blocked = await member("Blockiert");
    const blocker = await member("Blockiert mich");
    await block(alice, blocked.userId);
    await block(blocker, alice.userId);

    const expectError = async (response: Response, status: number, code: string) => {
      expect(response.status).toBe(status);
      expect((await readBody<Failure>(response)).error.code).toBe(code);
    };

    await expectError(await challenge(alice, alice), 400, "bad_request");
    await expectError(await challenge(alice, { token: "", userId: randomUUID() }), 404, "not_found");
    await expectError(await challenge(alice, blocked), 403, "forbidden");
    await expectError(await challenge(alice, blocker), 403, "forbidden");
    // Dauer: mindestens 1 Tag, höchstens 31 Tage.
    await expectError(await challenge(alice, bob, { startDate: day(2), endDate: day(1) }), 422, "validation_failed");
    await expectError(await challenge(alice, bob, { startDate: day(0), endDate: day(31) }), 422, "validation_failed");
    // Beginn höchstens einen Tag in der Vergangenheit.
    await expectError(await challenge(alice, bob, { startDate: day(-2), endDate: day(3) }), 422, "validation_failed");
    await expectError(await challenge(alice, bob, { metric: "SCHRITTE" }), 422, "validation_failed");
    await expectError(await challenge(alice, bob, { startDate: "2026-02-30" }), 422, "validation_failed");
    expect(await db.duel.count()).toBe(0);

    await created(await challenge(alice, bob, { startDate: day(0), endDate: day(0) }));
    await created(await challenge(alice, bob, { startDate: day(0), endDate: day(30) }));
    await created(await challenge(alice, bob, { startDate: day(-1), endDate: day(5) }));

    for (let count = 3; count < DUEL_MAX_OPEN_PER_CREATOR; count += 1) await created(await challenge(alice, bob));
    await expectError(await challenge(alice, bob), 409, "conflict");
    // Beendete, abgelehnte und zurückgezogene zählen nicht mehr.
    const [first, second, third] = await db.duel.findMany({ orderBy: { createdAt: "asc" }, take: 3 });
    await cancel(alice, first.id);
    await decline(bob, second.id);
    await accept(bob, third.id);
    await reschedule(third.id, day(-10), day(-5));
    for (let count = 0; count < 3; count += 1) await created(await challenge(alice, bob));
    await expectError(await challenge(alice, bob), 409, "conflict");
    // Die Grenze gilt pro herausfordernder Person.
    await created(await challenge(bob, alice));
  });

  it("lässt nur die herausgeforderte Person antworten und nur solange offen", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");
    const first = await created(await challenge(alice, bob));
    const second = await created(await challenge(alice, bob));
    const third = await created(await challenge(alice, bob));

    expect((await accept(alice, first.id)).status).toBe(403);
    expect((await decline(alice, first.id)).status).toBe(403);
    expect((await accept(carol, first.id)).status).toBe(404);
    expect((await cancel(bob, first.id)).status).toBe(403);
    expect((await cancel(carol, first.id)).status).toBe(404);

    const accepted = await accept(bob, first.id);
    expect(accepted.status).toBe(200);
    expect((await readBody<{ duel: Duel }>(accepted)).duel).toMatchObject({ status: "ACTIVE", mine: "opponent" });
    expect((await db.duel.findUniqueOrThrow({ where: { id: first.id } })).respondedAt).not.toBeNull();
    for (const response of [await accept(bob, first.id), await decline(bob, first.id), await cancel(alice, first.id)]) {
      expect(response.status).toBe(409);
      expect((await readBody<Failure>(response)).error.code).toBe("conflict");
    }

    const declined = await decline(bob, second.id);
    expect(declined.status).toBe(200);
    expect((await readBody<{ duel: Duel }>(declined)).duel.status).toBe("DECLINED");
    expect((await accept(bob, second.id)).status).toBe(409);

    expect((await cancel(alice, third.id)).status).toBe(204);
    expect((await duelOf(bob, third.id)).status).toBe("CANCELLED");
    expect((await accept(bob, third.id)).status).toBe(409);
    // Erneutes Zurückziehen bleibt ohne Fehler.
    expect((await cancel(alice, third.id)).status).toBe(204);
  });

  it("berechnet den Stand aus synchronisierten Workouts im Zeitraum", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const duel = await created(await challenge(alice, bob, { metric: "WORKOUTS", startDate: day(-1), endDate: day(3) }));
    await push(alice.token, [
      ...workout(day(-1)),
      ...workout(day(0)),
      ...workout(day(-3)), // vor dem Zeitraum
      { entity: "workout", op: "upsert", id: randomUUID(), data: { name: "Abgebrochen", date: day(0) } }, // nicht abgeschlossen
    ]);
    await push(bob.token, workout(day(0)));

    // Vor der Annahme steht der Stand auf 0.
    expect(await duelOf(alice, duel.id)).toMatchObject({ status: "PENDING", creator: { score: 0 }, opponent: { score: 0 } });
    await accept(bob, duel.id);

    const running = await duelOf(bob, duel.id);
    expect(running).toMatchObject({
      status: "ACTIVE",
      creator: { score: 2 },
      opponent: { score: 1 },
      winnerId: null,
      isTie: false,
      mine: "opponent",
    });

    // Gelöschte Workouts zählen nicht mehr.
    const removable = workout(day(0));
    await push(bob.token, removable);
    expect((await duelOf(bob, duel.id)).opponent.score).toBe(2);
    await push(bob.token, [{ entity: "workout", op: "delete", id: removable[0].id }]);
    expect((await duelOf(bob, duel.id)).opponent.score).toBe(1);
  });

  it("wertet Trainingsvolumen und Wasserziel-Tage aus", async () => {
    const alice = await member("Alice", { waterGoalMl: 1500 });
    const bob = await member("Bob");

    const volume = await created(await challenge(alice, bob, { metric: "TRAINING_VOLUME_KG", startDate: day(-1), endDate: day(1) }));
    await accept(bob, volume.id);
    await push(alice.token, [...workout(day(-1), 10, 50), ...workout(day(0), 5, 80)]);
    await push(bob.token, workout(day(0), 8, 100));
    expect(await duelOf(alice, volume.id)).toMatchObject({ creator: { score: 900 }, opponent: { score: 800 } });

    const hydration = await created(await challenge(bob, alice, { metric: "WATER_GOAL_DAYS", startDate: day(-1), endDate: day(1) }));
    await accept(alice, hydration.id);
    await push(alice.token, [water(day(-1), 1000), water(day(-1), 500), water(day(0), 1400)]);
    // Ohne eigenes Ziel gilt der Standard von 2000 ml.
    await push(bob.token, [water(day(-1), 2000), water(day(0), 2500), water(day(1), 1999)]);
    expect(await duelOf(alice, hydration.id)).toMatchObject({
      mine: "opponent",
      creator: { user: { id: bob.userId }, score: 2 },
      opponent: { user: { id: alice.userId }, score: 1 },
    });
  });

  it("gilt nach dem Enddatum als beendet und nennt Sieg oder Unentschieden", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const duel = await created(await challenge(alice, bob, { metric: "WORKOUTS", startDate: day(-1), endDate: day(-1) }));
    // Bobs Kalendertag ist noch «gestern»: Er kann am letzten Tag annehmen.
    expect((await accept(bob, duel.id, `?today=${day(-1)}`)).status).toBe(200);
    await push(bob.token, workout(day(-1)));
    await push(alice.token, workout(day(0))); // nach dem Zeitraum

    // Für eine App, deren Kalendertag noch «gestern» ist, läuft der Wettkampf noch.
    expect(await duelOf(alice, duel.id, `?today=${day(-1)}`)).toMatchObject({ status: "ACTIVE", winnerId: null, isTie: false });
    const finished = await duelOf(alice, duel.id, `?today=${day(0)}`);
    expect(finished).toMatchObject({
      status: "FINISHED",
      creator: { score: 0 },
      opponent: { score: 1 },
      winnerId: bob.userId,
      isTie: false,
    });
    // Ohne `today` gilt das Serverdatum.
    expect((await duelOf(bob, duel.id)).status).toBe("FINISHED");

    await push(alice.token, workout(day(-1)));
    expect(await duelOf(alice, duel.id)).toMatchObject({ status: "FINISHED", winnerId: null, isTie: true });
    await push(alice.token, workout(day(-1)));
    expect(await duelOf(alice, duel.id)).toMatchObject({ winnerId: alice.userId, isTie: false });

    // `today` darf höchstens einen Tag vom Serverdatum abweichen.
    for (const query of [`?today=${day(2)}`, `?today=${day(-2)}`, "?today=gestern"]) {
      expect((await getDuel(alice, duel.id, query)).status).toBe(422);
    }
    // Eine abgelaufene Herausforderung lässt sich nicht mehr annehmen.
    const expired = await created(await challenge(alice, bob, { startDate: day(-1), endDate: day(-1) }));
    expect((await accept(bob, expired.id, `?today=${day(0)}`)).status).toBe(409);
    expect((await duelOf(bob, expired.id)).status).toBe("PENDING");
  });

  it("listet eingehende zuerst, dann laufende, und lässt Altes weg", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");

    const make = async (creator: Account, opponent: Account, minutesAgo: number) => {
      const duel = await created(await challenge(creator, opponent));
      await db.duel.update({ where: { id: duel.id }, data: { createdAt: new Date(Date.now() - minutesAgo * 60_000) } });
      return duel.id;
    };
    const outgoing = await make(alice, bob, 10);
    const activeOld = await make(alice, bob, 50);
    const activeNew = await make(carol, alice, 20);
    const incomingOld = await make(bob, alice, 40);
    const incomingNew = await make(carol, alice, 30);
    const finished = await make(alice, carol, 5);
    const declinedRecent = await make(alice, bob, 60);
    const declinedOld = await make(alice, bob, 70);
    const cancelledOld = await make(alice, carol, 80);
    const finishedOld = await make(bob, alice, 90);
    const expiredOld = await make(bob, alice, 100);
    await make(bob, carol, 1); // fremd

    await accept(bob, activeOld);
    await accept(alice, activeNew);
    await accept(carol, finished);
    await reschedule(finished, day(-9), day(-3));
    await decline(bob, declinedRecent);
    await decline(bob, declinedOld);
    await cancel(alice, cancelledOld);
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await db.duel.updateMany({ where: { id: { in: [declinedOld, cancelledOld] } }, data: { respondedAt: eightDaysAgo } });
    await accept(alice, finishedOld);
    await reschedule(finishedOld, day(-40), day(-31));
    await reschedule(expiredOld, day(-12), day(-8));

    const duels = await listDuels(alice);
    expect(duels.map((duel) => duel.id)).toEqual([
      incomingNew,
      incomingOld,
      activeNew,
      activeOld,
      finished,
      outgoing,
      declinedRecent,
    ]);
    expect(duels.map((duel) => duel.status)).toEqual([
      "PENDING",
      "PENDING",
      "ACTIVE",
      "ACTIVE",
      "FINISHED",
      "PENDING",
      "DECLINED",
    ]);
    expect(duels[0]).toMatchObject({ mine: "opponent", creator: { user: { id: carol.userId } } });
    expect((await duelsRoute(apiRequest("GET", `/api/v1/duels?today=${day(3)}`, { token: alice.token }), none)).status).toBe(422);
    expect((await duelsRoute(apiRequest("GET", "/api/v1/duels"), none)).status).toBe(401);
  });

  it("beendet offene Herausforderungen, wenn eine Seite die andere blockiert", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const fromAlice = await created(await challenge(alice, bob));
    const fromBob = await created(await challenge(bob, alice));
    const running = await created(await challenge(alice, bob));
    await accept(bob, running.id);

    await block(alice, bob.userId);

    expect((await duelOf(alice, fromAlice.id)).status).toBe("CANCELLED");
    expect((await duelOf(alice, fromBob.id)).status).toBe("DECLINED");
    expect((await duelOf(alice, running.id)).status).toBe("ACTIVE");
  });

  it("benachrichtigt bei Herausforderung und Annahme", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const quiet = await member("Still", { pushScope: "OFF" });
    const register = (account: Account, token: string) =>
      registerDeviceRoute(
        apiRequest("PUT", "/api/v1/push/device", { token: account.token, body: { token, environment: "sandbox" } }),
        none,
      );
    await register(alice, "a1".repeat(32));
    await register(bob, "b2".repeat(32));
    await register(quiet, "c3".repeat(32));
    const pushes = capturePushes();

    const body = { id: randomUUID(), opponentId: bob.userId, metric: "WORKOUTS", startDate: day(0), endDate: day(6) };
    const request = () => createDuelRoute(apiRequest("POST", "/api/v1/duels", { token: alice.token, body }), none);
    await created(await request());
    await created(await request()); // Wiederholung ohne zweite Mitteilung
    await created(await challenge(alice, quiet));
    expect(await pushes.settle()).toEqual([
      {
        token: "b2".repeat(32),
        payload: {
          aps: { alert: { title: "Alice", body: "fordert dich zu einem Wettkampf heraus" }, sound: "default" },
          kind: "duel_invite",
          duelId: body.id,
          userId: alice.userId,
        },
      },
    ]);

    pushes.clear();
    await accept(bob, body.id);
    expect(await pushes.settle()).toEqual([
      {
        token: "a1".repeat(32),
        payload: {
          aps: { alert: { title: "Bob", body: "hat deinen Wettkampf angenommen" }, sound: "default" },
          kind: "duel_accepted",
          duelId: body.id,
          userId: bob.userId,
        },
      },
    ]);
  });
});

describe("Beiträge und Storys zu Wettkämpfen", () => {
  it("erlaubt duelId nur Teilnehmenden eines laufenden oder beendeten Wettkampfs", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const carol = await member("Carol");
    const duel = await created(await challenge(alice, bob));
    const post = (account: Account, extra: Record<string, unknown> = {}) =>
      createPost(account.token, { id: randomUUID(), kind: "DUEL", duelId: duel.id, ...extra });

    // Noch nicht angenommen.
    const pending = await post(alice);
    expect(pending.status).toBe(403);
    expect((await readBody<Failure>(pending)).error.code).toBe("forbidden");
    await accept(bob, duel.id);

    const outsider = await post(carol);
    expect(outsider.status).toBe(403);
    const unknown = await post(alice, { duelId: randomUUID() });
    expect(unknown.status).toBe(404);
    expect((await readBody<Failure>(unknown)).error.code).toBe("not_found");
    // Ein Wettkampf-Beitrag braucht den Wettkampf, ein Erfolg seinen Schlüssel.
    expect((await createPost(alice.token, { id: randomUUID(), kind: "DUEL" })).status).toBe(422);
    expect((await createPost(alice.token, { id: randomUUID(), kind: "ACHIEVEMENT", payload: { name: "x" } })).status).toBe(422);
    expect(await db.post.count()).toBe(0);

    const running = await post(alice);
    expect(running.status).toBe(201);
    expect((await readBody<{ post: { kind: string; duelId: string | null } }>(running)).post).toMatchObject({
      kind: "DUEL",
      duelId: duel.id,
    });
    await reschedule(duel.id, day(-9), day(-3));
    expect((await post(bob, { text: "Revanche?" })).status).toBe(201);
    // Auch andere Beitragsarten dürfen sich auf den Wettkampf beziehen.
    expect((await createPost(bob.token, { id: randomUUID(), text: "Training dazu", duelId: duel.id })).status).toBe(201);

    const achievement = await createPost(alice.token, { id: randomUUID(), kind: "ACHIEVEMENT", payload: { key: "first_workout", title: "Erstes Workout" } });
    expect(achievement.status).toBe(201);
    expect((await readBody<{ post: { kind: string; payload: unknown } }>(achievement)).post).toMatchObject({
      kind: "ACHIEVEMENT",
      payload: { key: "first_workout", title: "Erstes Workout" },
    });
  });

  it("fasst Beiträge zu einem Wettkampf als gemeinsame Story beider Seiten zusammen", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    const viewer = await member("Zuschauerin");
    const stranger = await member("Fremd");
    await follow(viewer, alice.userId);
    const duel = await created(await challenge(alice, bob, { metric: "WORKOUTS", startDate: day(-1), endDate: day(5) }));
    await accept(bob, duel.id);
    await push(alice.token, workout(day(0)));

    const fromAlice = await share(alice.token, "Stand nach Tag 1", { kind: "DUEL", duelId: duel.id });
    const fromBob = await share(bob.token, "Ich hole auf", { kind: "DUEL", duelId: duel.id });
    const solo = await share(alice.token, "Ohne Wettkampf");
    await share(stranger.token, "Von Fremd");
    const hours = (count: number) => new Date(Date.now() - count * 60 * 60 * 1000);
    await db.post.update({ where: { id: fromAlice }, data: { createdAt: hours(3) } });
    await db.post.update({ where: { id: fromBob }, data: { createdAt: hours(2) } });
    await db.post.update({ where: { id: solo }, data: { createdAt: hours(1) } });

    type Group = {
      id: string;
      authors: { id: string; displayName: string }[];
      duel: Duel | null;
      seen: boolean;
      items: { id: string; author: { id: string }; duelId: string | null }[];
    };
    const stories = async (account: Account, query = "") =>
      (
        await readBody<{ groups: Group[] }>(
          await storiesRoute(apiRequest("GET", `/api/v1/stories${query}`, { token: account.token }), none),
        )
      ).groups;

    // Die Zuschauerin folgt nur Alice und sieht trotzdem beide Seiten des Wettkampfs.
    const groups = await stories(viewer);
    expect(groups.map((group) => group.id)).toEqual([`user:${alice.userId}`, `duel:${duel.id}`]);
    const shared = groups[1];
    expect(shared.authors.map((author) => author.displayName)).toEqual(["Alice", "Bob"]);
    expect(shared.items.map((item) => item.id)).toEqual([fromAlice, fromBob]);
    expect(shared.items.every((item) => item.duelId === duel.id)).toBe(true);
    expect(shared.duel).toMatchObject({
      id: duel.id,
      status: "ACTIVE",
      creator: { user: { id: alice.userId }, score: 1 },
      opponent: { user: { id: bob.userId }, score: 0 },
      mine: null,
    });
    expect(groups[0]).toMatchObject({ duel: null, authors: [{ id: alice.userId }] });
    expect(groups[0].items.map((item) => item.id)).toEqual([solo]);

    // Für Teilnehmende zählen eigene Einträge als gesehen; der Wettkampf trägt ihre Rolle.
    const bobGroups = await stories(bob);
    expect(bobGroups.map((group) => group.id)).toEqual([`duel:${duel.id}`]);
    expect(bobGroups[0]).toMatchObject({ seen: false, duel: { mine: "opponent" } });
    await seenRoute(apiRequest("POST", "/api/v1/stories/seen", { token: bob.token, body: { postIds: [fromAlice] } }), none);
    expect((await stories(bob))[0].seen).toBe(true);

    // Ist eine Seite blockiert, bleibt nur die sichtbare als eigene Gruppe.
    await block(viewer, bob.userId);
    const afterBlock = await stories(viewer, "?scope=everyone");
    expect(afterBlock.map((group) => group.id).sort()).toEqual([`user:${alice.userId}`, `user:${stranger.userId}`].sort());
    const aliceGroup = afterBlock.find((group) => group.id === `user:${alice.userId}`);
    expect(aliceGroup?.duel).toBeNull();
    expect(aliceGroup?.items.map((item) => item.id)).toEqual([fromAlice, solo]);
  });
});

describe("Export und Löschung der Community-Daten", () => {
  it("exportiert Folgen, Wettkämpfe, Story-Zähler und Geräte ohne Token", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    await follow(alice, bob.userId);
    await follow(bob, alice.userId);
    const duel = await created(await challenge(bob, alice));
    const postId = await share(bob.token, "Von Bob");
    await seenRoute(apiRequest("POST", "/api/v1/stories/seen", { token: alice.token, body: { postIds: [postId] } }), none);
    const deviceToken = "d4".repeat(32);
    await registerDeviceRoute(
      apiRequest("PUT", "/api/v1/push/device", { token: alice.token, body: { token: deviceToken, environment: "production" } }),
      none,
    );

    const response = await exportRoute(apiRequest("GET", "/api/v1/me/export", { token: alice.token }), none);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain(deviceToken);
    const data = JSON.parse(text) as {
      profile: { storyScope: string; pushScope: string; avatarId: string | null };
      community: {
        following: { userId: string; since: string }[];
        followers: { userId: string; since: string }[];
        duels: Record<string, unknown>[];
        storyViewCount: number;
      };
      pushDevices: Record<string, unknown>[];
    };
    expect(data.profile).toMatchObject({ storyScope: "FOLLOWING", pushScope: "FOLLOWING", avatarId: null });
    expect(data.community.following).toEqual([{ userId: bob.userId, since: expect.any(String) }]);
    expect(data.community.followers).toEqual([{ userId: bob.userId, since: expect.any(String) }]);
    expect(data.community.duels).toEqual([
      expect.objectContaining({ id: duel.id, role: "opponent", otherUserId: bob.userId, metric: "WORKOUTS", status: "PENDING" }),
    ]);
    expect(data.community.storyViewCount).toBe(1);
    expect(data.pushDevices).toEqual([
      { environment: "PRODUCTION", createdAt: expect.any(String), lastSeenAt: expect.any(String) },
    ]);
  });

  it("entfernt beim Löschen des Kontos alle Community-Daten", async () => {
    const alice = await member("Alice");
    const bob = await member("Bob");
    await follow(alice, bob.userId);
    await follow(bob, alice.userId);
    const duel = await created(await challenge(alice, bob));
    await accept(bob, duel.id);
    const duelPost = await share(bob.token, "Zum Wettkampf", { kind: "DUEL", duelId: duel.id });
    await seenRoute(apiRequest("POST", "/api/v1/stories/seen", { token: alice.token, body: { postIds: [duelPost] } }), none);
    await push(alice.token, [
      { entity: "achievement", op: "upsert", id: randomUUID(), data: { key: "first_workout", unlockedAt: "2026-11-20T08:00:00Z" } },
    ]);
    await registerDeviceRoute(
      apiRequest("PUT", "/api/v1/push/device", { token: alice.token, body: { token: "e5".repeat(32), environment: "sandbox" } }),
      none,
    );
    const avatarId = await uploadImage(alice.token, "avatar");
    await push(alice.token, [
      { entity: "profile", op: "upsert", id: alice.userId, data: { displayName: "Alice", avatarId } },
    ]);
    const other = await signUp();
    await follow(other, bob.userId);

    expect((await deleteMe(apiRequest("DELETE", "/api/v1/me", { token: alice.token }), none)).status).toBe(204);

    expect(await db.follow.findMany()).toEqual([expect.objectContaining({ followerId: other.userId })]);
    expect(await db.duel.count()).toBe(0);
    expect(await db.achievement.count()).toBe(0);
    expect(await db.storyView.count()).toBe(0);
    expect(await db.pushDevice.count()).toBe(0);
    expect(await db.media.count()).toBe(0);
    // Bobs Beitrag bleibt, verweist aber auf keinen Wettkampf mehr.
    expect(await db.post.findUniqueOrThrow({ where: { id: duelPost } })).toMatchObject({ userId: bob.userId, duelId: null });
  });
});
