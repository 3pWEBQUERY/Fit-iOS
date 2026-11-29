import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as pushRoute } from "@/app/api/v1/sync/push/route";
import { GET as pullRoute } from "@/app/api/v1/sync/pull/route";
import { db, disconnectDb } from "@/lib/db";
import { parseDay } from "@/lib/dates";
import { lockScopeForWrite } from "@/lib/sync/lock";
import type { PullResponse } from "@/lib/sync/pull";
import type { PushResult } from "@/lib/sync/push";
import { softDeleteWorkout } from "@/lib/sync/soft-delete";
import { offFoodId } from "@/lib/uuid";
import { apiRequest, readBody, signUp } from "../support/api";
import { resetDatabase } from "../support/db";

const none = undefined as never;

type Change = { entity: string; op: "upsert" | "delete"; id: string; data?: unknown };

async function push(token: string, changes: Change[]): Promise<PushResult[]> {
  const response = await pushRoute(
    apiRequest("POST", "/api/v1/sync/push", { token, body: { changes } }),
    none,
  );
  expect(response.status).toBe(200);
  return (await readBody<{ results: PushResult[] }>(response)).results;
}

async function pull(token: string, cursor = "0", limit?: number): Promise<PullResponse> {
  const query = `cursor=${cursor}${limit ? `&limit=${limit}` : ""}`;
  const response = await pullRoute(apiRequest("GET", `/api/v1/sync/pull?${query}`, { token }), none);
  expect(response.status).toBe(200);
  return readBody<PullResponse>(response);
}

function foodEntry(overrides: Record<string, unknown> = {}) {
  return {
    date: "2026-11-29",
    meal: "BREAKFAST",
    grams: 60,
    foodName: "Haferflocken",
    kcal: 223,
    proteinG: 8.1,
    carbsG: 35.2,
    fatG: 4.2,
    fiberG: 6,
    ...overrides,
  };
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await disconnectDb();
});

describe("Sync: Push", () => {
  it("speichert offline erfasste Einträge und liefert sie beim Pull zurück", async () => {
    const { token, userId } = await signUp();
    const entryId = randomUUID();
    const waterId = randomUUID();

    const results = await push(token, [
      { entity: "foodEntry", op: "upsert", id: entryId, data: foodEntry() },
      {
        entity: "waterEntry",
        op: "upsert",
        id: waterId,
        data: { date: "2026-11-29", amountMl: 250, loggedAt: "2026-11-29T08:15:00Z" },
      },
    ]);
    expect(results.map((result) => result.status)).toEqual(["applied", "applied"]);

    const stored = await db.foodEntry.findUniqueOrThrow({ where: { id: entryId } });
    expect(stored.userId).toBe(userId);
    expect(stored.date).toEqual(parseDay("2026-11-29"));

    const pulled = await pull(token);
    expect(pulled.changes.foodEntries).toHaveLength(1);
    expect(pulled.changes.foodEntries[0]).toMatchObject({
      id: entryId,
      date: "2026-11-29",
      meal: "BREAKFAST",
      kcal: 223,
      deletedAt: null,
    });
    expect(pulled.changes.waterEntries[0]).toMatchObject({ id: waterId, amountMl: 250 });
    expect(pulled.changes.profile?.id).toBe(userId);
    expect(pulled.hasMore).toBe(false);
  });

  it("ist idempotent: derselbe Batch erzeugt keine Duplikate", async () => {
    const { token } = await signUp();
    const id = randomUUID();
    const batch: Change[] = [{ entity: "foodEntry", op: "upsert", id, data: foodEntry() }];
    await push(token, batch);
    await push(token, batch);
    await push(token, batch);
    expect(await db.foodEntry.count()).toBe(1);
  });

  it("vergibt updatedAt und rev auf dem Server", async () => {
    const { token } = await signUp();
    const id = randomUUID();
    const before = Date.now();
    await push(token, [
      {
        entity: "foodEntry",
        op: "upsert",
        id,
        // Vom Client gesendete Zeitstempel werden ignoriert.
        data: { ...foodEntry(), updatedAt: "2001-01-01T00:00:00Z", rev: "999999" },
      },
    ]);
    const first = await db.foodEntry.findUniqueOrThrow({ where: { id } });
    expect(first.updatedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(first.rev).toBeGreaterThan(BigInt(0));
    expect(first.rev).toBeLessThan(BigInt(999999));

    await push(token, [{ entity: "foodEntry", op: "upsert", id, data: foodEntry({ grams: 80 }) }]);
    const second = await db.foodEntry.findUniqueOrThrow({ where: { id } });
    expect(second.rev).toBeGreaterThan(first.rev);
    expect(second.updatedAt.getTime()).toBeGreaterThanOrEqual(first.updatedAt.getTime());
  });

  it("wendet Last-Write-Wins pro Datensatz an", async () => {
    const { token } = await signUp();
    const id = randomUUID();
    await push(token, [{ entity: "foodEntry", op: "upsert", id, data: foodEntry({ note: "Gerät A" }) }]);
    await push(token, [{ entity: "foodEntry", op: "upsert", id, data: foodEntry({ note: "Gerät B" }) }]);
    expect((await db.foodEntry.findUniqueOrThrow({ where: { id } })).note).toBe("Gerät B");
  });

  it("lehnt ungültige Änderungen einzeln ab, ohne den Batch zu verwerfen", async () => {
    const { token } = await signUp();
    const validId = randomUUID();
    const results = await push(token, [
      { entity: "foodEntry", op: "upsert", id: randomUUID(), data: foodEntry({ grams: -5 }) },
      { entity: "weightEntry", op: "upsert", id: randomUUID(), data: { date: "2026-02-30", weightKg: 80 } },
      { entity: "foodEntry", op: "upsert", id: validId, data: foodEntry() },
    ]);
    expect(results[0]).toMatchObject({ status: "rejected", code: "validation_failed" });
    expect(results[1]).toMatchObject({ status: "rejected", code: "validation_failed" });
    expect(results[2].status).toBe("applied");
    expect(await db.foodEntry.count()).toBe(1);
  });

  it("schützt Daten anderer Konten", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const id = randomUUID();
    await push(alice.token, [{ entity: "foodEntry", op: "upsert", id, data: foodEntry({ note: "Alice" }) }]);

    const overwrite = await push(bob.token, [
      { entity: "foodEntry", op: "upsert", id, data: foodEntry({ note: "Bob" }) },
    ]);
    expect(overwrite[0]).toMatchObject({ status: "rejected", code: "forbidden" });
    const remove = await push(bob.token, [{ entity: "foodEntry", op: "delete", id }]);
    expect(remove[0]).toMatchObject({ status: "rejected", code: "forbidden" });

    const stored = await db.foodEntry.findUniqueOrThrow({ where: { id } });
    expect(stored.note).toBe("Alice");
    expect(stored.deletedAt).toBeNull();
    expect((await pull(bob.token)).changes.foodEntries).toHaveLength(0);
  });

  it("verlangt vorhandene Eltern für abhängige Zeilen", async () => {
    const { token } = await signUp();
    const results = await push(token, [
      {
        entity: "exerciseSet",
        op: "upsert",
        id: randomUUID(),
        data: { workoutExerciseId: randomUUID(), position: 0, reps: 10, weightKg: 50 },
      },
    ]);
    expect(results[0]).toMatchObject({ status: "rejected", code: "missing_parent" });
  });

  it("speichert das Profil und erlaubt nur das eigene", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const profile = {
      displayName: "Alice",
      birthYear: 1994,
      sex: "FEMALE",
      heightCm: 168,
      activityLevel: "MODERATE",
      goal: "LOSE",
      calorieGoalKcal: 1800,
      proteinGoalG: 120,
      carbsGoalG: 180,
      fatGoalG: 60,
      waterGoalMl: 2000,
      weightGoalKg: 62,
      consentAt: "2026-11-29T09:00:00Z",
      consentVersion: "2026-11-29",
      onboardingCompletedAt: "2026-11-29T09:01:00Z",
    };
    const own = await push(alice.token, [
      { entity: "profile", op: "upsert", id: alice.userId, data: profile },
    ]);
    expect(own[0].status).toBe("applied");
    const foreign = await push(bob.token, [
      { entity: "profile", op: "upsert", id: alice.userId, data: { ...profile, displayName: "Bob" } },
    ]);
    expect(foreign[0]).toMatchObject({ status: "rejected", code: "forbidden" });

    const pulled = await pull(alice.token);
    expect(pulled.changes.profile).toMatchObject({
      displayName: "Alice",
      calorieGoalKcal: 1800,
      consentVersion: "2026-11-29",
    });
  });
});

describe("Sync: Pull", () => {
  it("liefert nur Änderungen seit dem Cursor", async () => {
    const { token } = await signUp();
    await push(token, [{ entity: "foodEntry", op: "upsert", id: randomUUID(), data: foodEntry() }]);
    const first = await pull(token);
    expect(first.changes.foodEntries).toHaveLength(1);

    const empty = await pull(token, first.cursor);
    expect(empty.changes.foodEntries).toHaveLength(0);
    expect(empty.changes.profile).toBeNull();
    expect(empty.cursor).toBe(first.cursor);

    const newId = randomUUID();
    await push(token, [{ entity: "foodEntry", op: "upsert", id: newId, data: foodEntry({ meal: "LUNCH" }) }]);
    const next = await pull(token, first.cursor);
    expect(next.changes.foodEntries.map((entry) => entry.id)).toEqual([newId]);
    expect(BigInt(next.cursor)).toBeGreaterThan(BigInt(first.cursor));
  });

  it("blättert mit hasMore durch grosse Änderungsmengen, ohne etwas auszulassen", async () => {
    const { token } = await signUp();
    const ids = Array.from({ length: 25 }, () => randomUUID());
    await push(
      token,
      ids.map((id, index) => ({
        entity: "waterEntry",
        op: "upsert" as const,
        id,
        data: { date: "2026-11-29", amountMl: 100 + index, loggedAt: "2026-11-29T08:00:00Z" },
      })),
    );

    const seen = new Set<string>();
    let cursor = "0";
    let pages = 0;
    for (;;) {
      const page = await pull(token, cursor, 10);
      page.changes.waterEntries.forEach((entry) => seen.add(entry.id));
      cursor = page.cursor;
      pages += 1;
      if (!page.hasMore) break;
      expect(pages).toBeLessThan(10);
    }
    expect(pages).toBeGreaterThan(1);
    expect(seen).toEqual(new Set(ids));
  });

  it("zieht Admin-Änderungen beim nächsten Sync", async () => {
    const { token, userId } = await signUp();
    const id = randomUUID();
    await push(token, [{ entity: "foodEntry", op: "upsert", id, data: foodEntry() }]);
    const { cursor } = await pull(token);

    // So schreibt der Admin: eigene Transaktion mit Sperre, kein Sync-Code.
    await db.$transaction(async (tx) => {
      await lockScopeForWrite(tx, userId);
      await tx.foodEntry.update({ where: { id }, data: { grams: 90, kcal: 335, meal: "DINNER" } });
    });

    const pulled = await pull(token, cursor);
    expect(pulled.changes.foodEntries).toHaveLength(1);
    expect(pulled.changes.foodEntries[0]).toMatchObject({ id, grams: 90, kcal: 335, meal: "DINNER" });
  });

  it("liefert Bibliotheksinhalte und blendet unveröffentlichte als gelöscht aus", async () => {
    const { token } = await signUp();
    const exerciseId = randomUUID();
    await db.exercise.create({
      data: {
        id: exerciseId,
        name: "Kniebeugen",
        muscleGroup: "QUADRICEPS",
        secondaryMuscles: ["GLUTES"],
        instructions: "Tief gehen.",
        tips: ["Rücken gerade"],
      },
    });
    const first = await pull(token);
    expect(first.changes.exercises).toHaveLength(1);
    expect(first.changes.exercises[0]).toMatchObject({ id: exerciseId, deletedAt: null });

    await db.exercise.update({ where: { id: exerciseId }, data: { isPublished: false } });
    const second = await pull(token, first.cursor);
    expect(second.changes.exercises[0].deletedAt).not.toBeNull();
  });
});

describe("Sync: Löschungen", () => {
  it("überträgt eine Löschung aus der App als Tombstone an andere Geräte", async () => {
    const { token, userId } = await signUp();
    const id = randomUUID();
    await push(token, [{ entity: "foodEntry", op: "upsert", id, data: foodEntry() }]);
    const { cursor } = await pull(token);

    const results = await push(token, [{ entity: "foodEntry", op: "delete", id }]);
    expect(results[0].status).toBe("applied");
    // Wiederholte Löschung bleibt ohne Fehler.
    expect((await push(token, [{ entity: "foodEntry", op: "delete", id }]))[0].status).toBe("applied");

    const row = await db.foodEntry.findUniqueOrThrow({ where: { id } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.userId).toBe(userId);

    const pulled = await pull(token, cursor);
    expect(pulled.changes.foodEntries).toHaveLength(1);
    expect(pulled.changes.foodEntries[0].deletedAt).not.toBeNull();
  });

  it("überträgt eine Löschung im Admin an die App, und die Löschung gewinnt", async () => {
    const { token, userId } = await signUp();
    const id = randomUUID();
    await push(token, [{ entity: "foodEntry", op: "upsert", id, data: foodEntry() }]);
    const { cursor } = await pull(token);

    await db.$transaction(async (tx) => {
      await lockScopeForWrite(tx, userId);
      await tx.foodEntry.update({ where: { id }, data: { deletedAt: new Date() } });
    });

    const pulled = await pull(token, cursor);
    expect(pulled.changes.foodEntries[0]).toMatchObject({ id });
    expect(pulled.changes.foodEntries[0].deletedAt).not.toBeNull();

    // Ein Gerät, das die Löschung noch nicht kennt, sendet eine Änderung nach.
    const stale = await push(token, [
      { entity: "foodEntry", op: "upsert", id, data: foodEntry({ grams: 500 }) },
    ]);
    expect(stale[0].status).toBe("deleted");
    const row = await db.foodEntry.findUniqueOrThrow({ where: { id } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.grams).toBe(60);
  });

  it("behandelt die Löschung einer nie synchronisierten Zeile als erledigt", async () => {
    const { token } = await signUp();
    const results = await push(token, [{ entity: "waterEntry", op: "delete", id: randomUUID() }]);
    expect(results[0].status).toBe("applied");
  });

  it("löscht ein Workout mit Übungen und Sätzen kaskadierend", async () => {
    const { token, userId } = await signUp();
    const workoutId = randomUUID();
    const workoutExerciseId = randomUUID();
    const setIds = [randomUUID(), randomUUID()];
    await push(token, [
      { entity: "workout", op: "upsert", id: workoutId, data: { name: "Ganzkörper", date: "2026-11-29" } },
      {
        entity: "workoutExercise",
        op: "upsert",
        id: workoutExerciseId,
        data: { workoutId, exerciseName: "Kniebeugen", position: 0 },
      },
      ...setIds.map((id, position) => ({
        entity: "exerciseSet",
        op: "upsert" as const,
        id,
        data: { workoutExerciseId, position, reps: 8, weightKg: 60, completed: true },
      })),
    ]);
    const { cursor } = await pull(token);

    // Löschen im Admin nutzt dieselbe Kaskade.
    await db.$transaction(async (tx) => {
      await lockScopeForWrite(tx, userId);
      await softDeleteWorkout(tx, workoutId, new Date());
    });

    const pulled = await pull(token, cursor);
    expect(pulled.changes.workouts.map((item) => item.deletedAt !== null)).toEqual([true]);
    expect(pulled.changes.workoutExercises.map((item) => item.deletedAt !== null)).toEqual([true]);
    expect(pulled.changes.exerciseSets).toHaveLength(2);
    expect(pulled.changes.exerciseSets.every((item) => item.deletedAt !== null)).toBe(true);
  });
});

describe("Sync: Lebensmittel", () => {
  const customFood = {
    source: "CUSTOM",
    name: "Omas Birchermüesli",
    kcal: 150,
    proteinG: 5,
    carbsG: 20,
    fatG: 5,
  };

  it("hält eigene Lebensmittel privat", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const id = randomUUID();
    await push(alice.token, [{ entity: "food", op: "upsert", id, data: customFood }]);

    expect((await pull(alice.token)).changes.foods.map((food) => food.id)).toEqual([id]);
    expect((await pull(bob.token)).changes.foods).toHaveLength(0);
  });

  it("teilt Open-Food-Facts-Snapshots über eine aus dem Barcode abgeleitete ID", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const barcode = "7610200337450";
    const id = offFoodId(barcode);
    const offFood = {
      source: "OFF",
      barcode,
      name: "Ovomaltine Crunchy Cream",
      brand: "Ovomaltine",
      kcal: 545,
      proteinG: 3.6,
      carbsG: 61,
      fatG: 31,
    };

    expect((await push(alice.token, [{ entity: "food", op: "upsert", id, data: offFood }]))[0].status).toBe(
      "applied",
    );
    // Bob scannt dasselbe Produkt: gleiche ID, keine zweite Zeile.
    expect((await push(bob.token, [{ entity: "food", op: "upsert", id, data: offFood }]))[0].status).toBe(
      "applied",
    );
    expect(await db.food.count({ where: { barcode } })).toBe(1);
    const stored = await db.food.findUniqueOrThrow({ where: { id } });
    expect(stored.userId).toBeNull();
    expect(stored.source).toBe("OFF");

    const wrongId = await push(bob.token, [
      { entity: "food", op: "upsert", id: randomUUID(), data: offFood },
    ]);
    expect(wrongId[0]).toMatchObject({ status: "rejected", code: "invalid_id" });

    // Löschen durch eine Person entfernt den globalen Snapshot nicht.
    await push(bob.token, [{ entity: "food", op: "delete", id }]);
    expect((await db.food.findUniqueOrThrow({ where: { id } })).deletedAt).toBeNull();
  });

  it("überschreibt vom Admin geprüfte Snapshots nicht", async () => {
    const { token } = await signUp();
    const barcode = "7613035974685";
    const id = offFoodId(barcode);
    const data = { source: "OFF", barcode, name: "Original", kcal: 100, proteinG: 1, carbsG: 2, fatG: 3 };
    await push(token, [{ entity: "food", op: "upsert", id, data }]);
    await db.food.update({ where: { id }, data: { verified: true, name: "Vom Admin korrigiert" } });
    await push(token, [{ entity: "food", op: "upsert", id, data: { ...data, name: "Erneut aus OFF" } }]);
    expect((await db.food.findUniqueOrThrow({ where: { id } })).name).toBe("Vom Admin korrigiert");
  });

  it("löst unbekannte Lebensmittel-Verweise in Einträgen, statt den Eintrag zu verlieren", async () => {
    const { token } = await signUp();
    const id = randomUUID();
    const results = await push(token, [
      { entity: "foodEntry", op: "upsert", id, data: foodEntry({ foodId: randomUUID() }) },
    ]);
    expect(results[0].status).toBe("applied");
    expect((await db.foodEntry.findUniqueOrThrow({ where: { id } })).foodId).toBeNull();
  });
});
