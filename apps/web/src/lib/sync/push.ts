import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { parseDay } from "@/lib/dates";
import { resolveOwnedImage, saveFood } from "@/lib/foods";
import { removeMediaIfUnreferenced } from "@/lib/media";
import { lockScopeForWrite } from "@/lib/sync/lock";
import {
  achievementSchema,
  exerciseSetSchema,
  foodEntrySchema,
  foodSchema,
  profileSchema,
  recipeIngredientSchema,
  recipeSchema,
  waterEntrySchema,
  weightEntrySchema,
  workoutExerciseSchema,
  workoutSchema,
  type PushChange,
  type SyncEntity,
} from "@/lib/sync/schemas";
import {
  softDeleteRecipe,
  softDeleteWorkout,
  softDeleteWorkoutExercise,
} from "@/lib/sync/soft-delete";

export type PushResult = {
  entity: SyncEntity;
  id: string;
  /**
   * applied  – gespeichert (oder bereits identisch vorhanden)
   * deleted  – die Zeile ist auf dem Server gelöscht; die Löschung gewinnt
   * rejected – ungültig oder nicht erlaubt; die App verwirft die Änderung
   */
  status: "applied" | "deleted" | "rejected";
  code?: string;
  message?: string;
};

type Outcome = Omit<PushResult, "entity" | "id">;

const applied: Outcome = { status: "applied" };
const deleted: Outcome = { status: "deleted" };
const rejected = (code: string, message: string): Outcome => ({ status: "rejected", code, message });

type OwnedRow = { userId: string | null; deletedAt: Date | null } | null;

/** Gemeinsame Regeln vor einem Upsert: Eigentum prüfen, Löschung gewinnt. */
function guard(existing: OwnedRow, userId: string): Outcome | null {
  if (!existing) return null;
  if (existing.userId !== userId) {
    return rejected("forbidden", "Diese ID gehört zu einem anderen Konto.");
  }
  if (existing.deletedAt) return deleted;
  return null;
}

async function parentIsUsable(row: OwnedRow, userId: string): Promise<boolean> {
  return Boolean(row && row.userId === userId && !row.deletedAt);
}

async function applyUpsert(
  tx: Tx,
  userId: string,
  change: PushChange,
  now: Date,
  replacedMedia: string[],
): Promise<Outcome> {
  const { id } = change;
  switch (change.entity) {
    case "profile": {
      if (id !== userId) return rejected("forbidden", "Nur das eigene Profil ist änderbar.");
      const data = profileSchema.parse(change.data);
      if (data.avatarId) {
        if ((await resolveOwnedImage(tx, userId, data.avatarId)) === "invalid") {
          return rejected("invalid_media", "Das Bild ist nicht verfügbar.");
        }
        // Als Profilbild ist das Bild für angemeldete Mitglieder sichtbar.
        await tx.media.update({ where: { id: data.avatarId }, data: { access: "AUTHENTICATED" } });
      }
      if (data.avatarId !== undefined) {
        const current = await tx.user.findUnique({ where: { id: userId }, select: { avatarId: true } });
        if (current?.avatarId && current.avatarId !== data.avatarId) {
          replacedMedia.push(current.avatarId);
        }
      }
      await tx.user.update({ where: { id: userId }, data });
      return applied;
    }

    case "food": {
      const data = foodSchema.parse(change.data);
      const result = await saveFood(tx, userId, id, data);
      if (result.status === "applied") return applied;
      if (result.status === "deleted") return deleted;
      return rejected(result.code, result.message);
    }

    case "recipe": {
      const data = recipeSchema.parse(change.data);
      const existing = await tx.recipe.findUnique({ where: { id } });
      const blocked = guard(existing, userId);
      if (blocked) return blocked;
      if ((await resolveOwnedImage(tx, userId, data.imageId)) === "invalid") {
        return rejected("invalid_media", "Das Bild ist nicht verfügbar.");
      }
      await tx.recipe.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
      return applied;
    }

    case "recipeIngredient": {
      const data = recipeIngredientSchema.parse(change.data);
      const existing = await tx.recipeIngredient.findUnique({ where: { id } });
      const blocked = guard(existing, userId);
      if (blocked) return blocked;
      const recipe = await tx.recipe.findUnique({ where: { id: data.recipeId } });
      if (!(await parentIsUsable(recipe, userId))) {
        return rejected("missing_parent", "Das Rezept existiert nicht (mehr).");
      }
      const food = await tx.food.findUnique({ where: { id: data.foodId } });
      if (!food || (food.userId !== null && food.userId !== userId)) {
        return rejected("missing_parent", "Das Lebensmittel existiert nicht.");
      }
      await tx.recipeIngredient.upsert({
        where: { id },
        create: { id, userId, ...data },
        update: data,
      });
      return applied;
    }

    case "foodEntry": {
      const parsed = foodEntrySchema.parse(change.data);
      const existing = await tx.foodEntry.findUnique({ where: { id } });
      const blocked = guard(existing, userId);
      if (blocked) return blocked;
      if ((await resolveOwnedImage(tx, userId, parsed.imageId)) === "invalid") {
        return rejected("invalid_media", "Das Bild ist nicht verfügbar.");
      }
      // Verweise auf unbekannte Lebensmittel oder Rezepte werden gelöst statt
      // abgelehnt: Der Eintrag trägt seinen Nährwert-Snapshot selbst.
      let foodId = parsed.foodId;
      if (foodId) {
        const food = await tx.food.findUnique({ where: { id: foodId } });
        if (!food || (food.userId !== null && food.userId !== userId)) foodId = null;
      }
      let recipeId = parsed.recipeId;
      if (recipeId) {
        const recipe = await tx.recipe.findUnique({ where: { id: recipeId } });
        if (!recipe || recipe.userId !== userId) recipeId = null;
      }
      const data = { ...parsed, date: parseDay(parsed.date), foodId, recipeId };
      await tx.foodEntry.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
      return applied;
    }

    case "waterEntry": {
      const parsed = waterEntrySchema.parse(change.data);
      const existing = await tx.waterEntry.findUnique({ where: { id } });
      const blocked = guard(existing, userId);
      if (blocked) return blocked;
      const data = { ...parsed, date: parseDay(parsed.date) };
      await tx.waterEntry.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
      return applied;
    }

    case "weightEntry": {
      const parsed = weightEntrySchema.parse(change.data);
      const existing = await tx.weightEntry.findUnique({ where: { id } });
      const blocked = guard(existing, userId);
      if (blocked) return blocked;
      const data = { ...parsed, date: parseDay(parsed.date) };
      await tx.weightEntry.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
      return applied;
    }

    case "workout": {
      const parsed = workoutSchema.parse(change.data);
      const existing = await tx.workout.findUnique({ where: { id } });
      const blocked = guard(existing, userId);
      if (blocked) return blocked;
      const data = { ...parsed, date: parseDay(parsed.date) };
      await tx.workout.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
      return applied;
    }

    case "workoutExercise": {
      const parsed = workoutExerciseSchema.parse(change.data);
      const existing = await tx.workoutExercise.findUnique({ where: { id } });
      const blocked = guard(existing, userId);
      if (blocked) return blocked;
      const workout = await tx.workout.findUnique({ where: { id: parsed.workoutId } });
      if (!(await parentIsUsable(workout, userId))) {
        return rejected("missing_parent", "Das Workout existiert nicht (mehr).");
      }
      let exerciseId = parsed.exerciseId;
      if (exerciseId) {
        const exercise = await tx.exercise.findUnique({ where: { id: exerciseId } });
        if (!exercise) exerciseId = null;
      }
      const data = { ...parsed, exerciseId };
      await tx.workoutExercise.upsert({
        where: { id },
        create: { id, userId, ...data },
        update: data,
      });
      return applied;
    }

    case "exerciseSet": {
      const data = exerciseSetSchema.parse(change.data);
      const existing = await tx.exerciseSet.findUnique({ where: { id } });
      const blocked = guard(existing, userId);
      if (blocked) return blocked;
      const parent = await tx.workoutExercise.findUnique({ where: { id: data.workoutExerciseId } });
      if (!(await parentIsUsable(parent, userId))) {
        return rejected("missing_parent", "Die Übung im Workout existiert nicht (mehr).");
      }
      await tx.exerciseSet.upsert({ where: { id }, create: { id, userId, ...data }, update: data });
      return applied;
    }

    case "achievement": {
      const data = achievementSchema.parse(change.data);
      const existing = await tx.achievement.findUnique({ where: { id } });
      const blocked = guard(existing, userId);
      if (blocked) return blocked;
      if (existing) {
        if (existing.key !== data.key) {
          return rejected("conflict", "Der Schlüssel eines Erfolgs lässt sich nicht ändern.");
        }
        await tx.achievement.update({ where: { id }, data: { unlockedAt: data.unlockedAt } });
        return applied;
      }
      // Pro Konto gibt es jeden Erfolg nur einmal. Hat ein anderes Gerät ihn
      // schon unter einer anderen ID gemeldet (oder wurde er entfernt), verwirft
      // die App ihre Zeile; die gültige kommt mit dem nächsten Pull.
      const sameKey = await tx.achievement.findUnique({
        where: { userId_key: { userId, key: data.key } },
      });
      if (sameKey) return deleted;
      await tx.achievement.create({ data: { id, userId, ...data } });
      return applied;
    }
  }
  // Unerreichbar; hält `now` für künftige Entitäten mit Zeitstempeln verfügbar.
  void now;
  return rejected("unknown_entity", "Unbekannte Entität.");
}

async function applyDelete(
  tx: Tx,
  userId: string,
  change: PushChange,
  now: Date,
): Promise<Outcome> {
  const { id } = change;
  const own = (row: OwnedRow): Outcome | "delete" | "noop" => {
    if (!row) return "noop";
    if (row.userId !== userId) {
      return rejected("forbidden", "Diese Zeile gehört zu einem anderen Konto.");
    }
    return row.deletedAt ? "noop" : "delete";
  };

  switch (change.entity) {
    case "profile":
      return rejected(
        "not_allowed",
        "Das Profil lässt sich nicht per Sync löschen. Dafür gibt es DELETE /me.",
      );
    case "food": {
      const row = await tx.food.findUnique({ where: { id } });
      // Globale Lebensmittel (OFF, ADMIN) bleiben für alle erhalten.
      if (row && row.userId === null) return applied;
      const decision = own(row);
      if (typeof decision === "object") return decision;
      if (decision === "delete") {
        await tx.food.update({ where: { id }, data: { deletedAt: now } });
      }
      return applied;
    }
    case "recipe": {
      const decision = own(await tx.recipe.findUnique({ where: { id } }));
      if (typeof decision === "object") return decision;
      if (decision === "delete") await softDeleteRecipe(tx, id, now);
      return applied;
    }
    case "recipeIngredient": {
      const decision = own(await tx.recipeIngredient.findUnique({ where: { id } }));
      if (typeof decision === "object") return decision;
      if (decision === "delete") {
        await tx.recipeIngredient.update({ where: { id }, data: { deletedAt: now } });
      }
      return applied;
    }
    case "foodEntry": {
      const decision = own(await tx.foodEntry.findUnique({ where: { id } }));
      if (typeof decision === "object") return decision;
      if (decision === "delete") {
        await tx.foodEntry.update({ where: { id }, data: { deletedAt: now } });
      }
      return applied;
    }
    case "waterEntry": {
      const decision = own(await tx.waterEntry.findUnique({ where: { id } }));
      if (typeof decision === "object") return decision;
      if (decision === "delete") {
        await tx.waterEntry.update({ where: { id }, data: { deletedAt: now } });
      }
      return applied;
    }
    case "weightEntry": {
      const decision = own(await tx.weightEntry.findUnique({ where: { id } }));
      if (typeof decision === "object") return decision;
      if (decision === "delete") {
        await tx.weightEntry.update({ where: { id }, data: { deletedAt: now } });
      }
      return applied;
    }
    case "workout": {
      const decision = own(await tx.workout.findUnique({ where: { id } }));
      if (typeof decision === "object") return decision;
      if (decision === "delete") await softDeleteWorkout(tx, id, now);
      return applied;
    }
    case "workoutExercise": {
      const decision = own(await tx.workoutExercise.findUnique({ where: { id } }));
      if (typeof decision === "object") return decision;
      if (decision === "delete") await softDeleteWorkoutExercise(tx, id, now);
      return applied;
    }
    case "exerciseSet": {
      const decision = own(await tx.exerciseSet.findUnique({ where: { id } }));
      if (typeof decision === "object") return decision;
      if (decision === "delete") {
        await tx.exerciseSet.update({ where: { id }, data: { deletedAt: now } });
      }
      return applied;
    }
    case "achievement": {
      const decision = own(await tx.achievement.findUnique({ where: { id } }));
      if (typeof decision === "object") return decision;
      if (decision === "delete") {
        await tx.achievement.update({ where: { id }, data: { deletedAt: now } });
      }
      return applied;
    }
  }
  return rejected("unknown_entity", "Unbekannte Entität.");
}

/**
 * Wendet einen Batch von Änderungen der App an. Idempotent über die `id`:
 * derselbe Batch darf beliebig oft gesendet werden. Konfliktregel: der zuletzt
 * beim Server eingegangene Upsert gewinnt, Löschungen gewinnen immer.
 */
export async function applyPush(userId: string, changes: PushChange[]): Promise<PushResult[]> {
  if (changes.length === 0) return [];
  // Ersetzte Profilbilder werden erst nach erfolgreichem Speichern entfernt.
  const replacedMedia: string[] = [];
  const results = await db.$transaction(
    async (tx) => {
      // OFF-Snapshots sind globale Zeilen; ihr Schreiben braucht die globale Sperre.
      const touchesGlobal = changes.some((change) => change.entity === "food");
      if (touchesGlobal) await lockScopeForWrite(tx, null);
      await lockScopeForWrite(tx, userId);

      const now = new Date();
      const results: PushResult[] = [];
      for (const change of changes) {
        let outcome: Outcome;
        try {
          outcome =
            change.op === "delete"
              ? await applyDelete(tx, userId, change, now)
              : await applyUpsert(tx, userId, change, now, replacedMedia);
        } catch (error) {
          if (error instanceof z.ZodError) {
            const issue = error.issues[0];
            outcome = rejected(
              "validation_failed",
              issue ? `${issue.path.join(".")}: ${issue.message}` : "Ungültige Daten.",
            );
          } else {
            throw error;
          }
        }
        results.push({ entity: change.entity, id: change.id, ...outcome });
      }
      return results;
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
  for (const mediaId of replacedMedia) {
    await removeMediaIfUnreferenced(mediaId).catch((error) => {
      console.error(`Ersetztes Profilbild ${mediaId} konnte nicht entfernt werden`, error);
    });
  }
  return results;
}
