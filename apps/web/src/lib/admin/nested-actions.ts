"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminMutation } from "@/lib/admin/action";
import type { ActionResult } from "@/lib/admin/resource-actions";
import { db } from "@/lib/db";
import { softDeleteWorkoutExercise } from "@/lib/sync/soft-delete";
import { isUuid } from "@/lib/uuid";

const decimal = (label: string, min: number, max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" ? value.replace(",", ".").trim() : value),
    z.coerce
      .number({ error: `${label} muss eine Zahl sein.` })
      .min(min, `${label}: mindestens ${min}.`)
      .max(max, `${label}: höchstens ${max}.`),
  );

const optionalDecimal = (label: string, min: number, max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    decimal(label, min, max).nullable(),
  );

function firstIssue(error: z.ZodError): ActionResult {
  return { ok: false, message: error.issues[0]?.message ?? "Ungültige Eingabe." };
}

const notFound: ActionResult = { ok: false, message: "Der Datensatz wurde nicht gefunden." };

function done(message: string): ActionResult {
  revalidatePath("/admin", "layout");
  return { ok: true, message };
}

// ───────────────────────── Rezept-Zutaten ─────────────────────────

export async function updateIngredient(id: string, formData: FormData): Promise<ActionResult> {
  const parsed = z.object({ grams: decimal("Menge", 0.1, 100000) }).safeParse({
    grams: formData.get("grams"),
  });
  if (!parsed.success) return firstIssue(parsed.error);
  const ingredient = isUuid(id) ? await db.recipeIngredient.findUnique({ where: { id } }) : null;
  if (!ingredient || ingredient.deletedAt) return notFound;

  await adminMutation({
    action: "recipeIngredient.update",
    entityType: "recipeIngredient",
    lockUserId: ingredient.userId,
    run: async (tx) => {
      const after = await tx.recipeIngredient.update({ where: { id }, data: { grams: parsed.data.grams } });
      return {
        result: null,
        entityId: id,
        targetUserId: ingredient.userId,
        summary: "Menge einer Rezeptzutat geändert",
        before: ingredient,
        after,
      };
    },
  });
  return done("Zutat gespeichert.");
}

export async function deleteIngredient(id: string): Promise<ActionResult> {
  const ingredient = isUuid(id) ? await db.recipeIngredient.findUnique({ where: { id } }) : null;
  if (!ingredient || ingredient.deletedAt) return notFound;
  await adminMutation({
    action: "recipeIngredient.delete",
    entityType: "recipeIngredient",
    lockUserId: ingredient.userId,
    run: async (tx) => {
      await tx.recipeIngredient.update({ where: { id }, data: { deletedAt: new Date() } });
      return {
        result: null,
        entityId: id,
        targetUserId: ingredient.userId,
        summary: "Rezeptzutat entfernt",
        before: ingredient,
      };
    },
  });
  return done("Zutat entfernt.");
}

export async function addIngredient(recipeId: string, formData: FormData): Promise<ActionResult> {
  const parsed = z
    .object({ foodId: z.uuid("Bitte wähle ein Lebensmittel aus."), grams: decimal("Menge", 0.1, 100000) })
    .safeParse({ foodId: formData.get("foodId"), grams: formData.get("grams") });
  if (!parsed.success) return firstIssue(parsed.error);
  const recipe = isUuid(recipeId) ? await db.recipe.findUnique({ where: { id: recipeId } }) : null;
  if (!recipe || recipe.deletedAt) return notFound;
  const food = await db.food.findUnique({ where: { id: parsed.data.foodId } });
  if (!food || food.deletedAt || (food.userId !== null && food.userId !== recipe.userId)) {
    return { ok: false, message: "Dieses Lebensmittel ist für diese Person nicht verfügbar." };
  }

  await adminMutation({
    action: "recipeIngredient.create",
    entityType: "recipeIngredient",
    lockUserId: recipe.userId,
    run: async (tx) => {
      const last = await tx.recipeIngredient.findFirst({
        where: { recipeId, deletedAt: null },
        orderBy: { position: "desc" },
        select: { position: true },
      });
      const after = await tx.recipeIngredient.create({
        data: {
          id: randomUUID(),
          userId: recipe.userId,
          recipeId,
          foodId: food.id,
          grams: parsed.data.grams,
          position: (last?.position ?? -1) + 1,
        },
      });
      return {
        result: null,
        entityId: after.id,
        targetUserId: recipe.userId,
        summary: `Zutat «${food.name}» zum Rezept «${recipe.name}» hinzugefügt`,
        after,
      };
    },
  });
  return done("Zutat hinzugefügt.");
}

// ───────────────────────── Workout-Sätze ─────────────────────────

export async function updateSet(id: string, formData: FormData): Promise<ActionResult> {
  const parsed = z
    .object({
      reps: optionalDecimal("Wiederholungen", 0, 10000),
      weightKg: optionalDecimal("Gewicht", 0, 2000),
      completed: z.boolean(),
    })
    .safeParse({
      reps: formData.get("reps"),
      weightKg: formData.get("weightKg"),
      completed: formData.get("completed") === "on",
    });
  if (!parsed.success) return firstIssue(parsed.error);
  if (parsed.data.reps !== null && !Number.isInteger(parsed.data.reps)) {
    return { ok: false, message: "Wiederholungen müssen eine ganze Zahl sein." };
  }
  const set = isUuid(id) ? await db.exerciseSet.findUnique({ where: { id } }) : null;
  if (!set || set.deletedAt) return notFound;

  await adminMutation({
    action: "exerciseSet.update",
    entityType: "exerciseSet",
    lockUserId: set.userId,
    run: async (tx) => {
      const after = await tx.exerciseSet.update({ where: { id }, data: parsed.data });
      return {
        result: null,
        entityId: id,
        targetUserId: set.userId,
        summary: "Satz eines Workouts geändert",
        before: set,
        after,
      };
    },
  });
  return done("Satz gespeichert.");
}

export async function deleteSet(id: string): Promise<ActionResult> {
  const set = isUuid(id) ? await db.exerciseSet.findUnique({ where: { id } }) : null;
  if (!set || set.deletedAt) return notFound;
  await adminMutation({
    action: "exerciseSet.delete",
    entityType: "exerciseSet",
    lockUserId: set.userId,
    run: async (tx) => {
      await tx.exerciseSet.update({ where: { id }, data: { deletedAt: new Date() } });
      return {
        result: null,
        entityId: id,
        targetUserId: set.userId,
        summary: "Satz eines Workouts gelöscht",
        before: set,
      };
    },
  });
  return done("Satz gelöscht.");
}

export async function deleteWorkoutExercise(id: string): Promise<ActionResult> {
  const item = isUuid(id) ? await db.workoutExercise.findUnique({ where: { id } }) : null;
  if (!item || item.deletedAt) return notFound;
  await adminMutation({
    action: "workoutExercise.delete",
    entityType: "workoutExercise",
    lockUserId: item.userId,
    run: async (tx) => {
      await softDeleteWorkoutExercise(tx, id, new Date());
      return {
        result: null,
        entityId: id,
        targetUserId: item.userId,
        summary: `Übung «${item.exerciseName}» mit allen Sätzen aus dem Workout entfernt`,
        before: item,
      };
    },
  });
  return done("Übung entfernt.");
}
