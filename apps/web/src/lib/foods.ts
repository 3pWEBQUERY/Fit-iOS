import type { z } from "zod";
import type { Food } from "@/generated/prisma/client";
import { db, type Db, type Tx } from "@/lib/db";
import type { foodSchema } from "@/lib/sync/schemas";
import { normalizeBarcode, offFoodId } from "@/lib/uuid";

export type FoodInput = z.infer<typeof foodSchema>;

export type SaveFoodResult =
  | { status: "applied"; food: Food }
  | { status: "deleted" }
  | { status: "rejected"; code: string; message: string };

function nutrientData(input: FoodInput) {
  return {
    kcal: input.kcal,
    proteinG: input.proteinG,
    carbsG: input.carbsG,
    sugarG: input.sugarG,
    fatG: input.fatG,
    saturatedFatG: input.saturatedFatG,
    fiberG: input.fiberG,
    saltG: input.saltG,
  };
}

/**
 * Speichert ein eigenes Lebensmittel (CUSTOM, gehört der Person) oder einen
 * Open-Food-Facts-Snapshot (OFF, global, ID aus dem Barcode abgeleitet).
 * Idempotent über die ID. Wird von `POST /foods` und vom Sync-Push verwendet.
 */
export async function saveFood(
  tx: Tx,
  userId: string,
  id: string,
  input: FoodInput,
): Promise<SaveFoodResult> {
  if (input.source === "OFF") {
    const barcode = input.barcode ? normalizeBarcode(input.barcode) : null;
    if (!barcode) {
      return {
        status: "rejected",
        code: "barcode_required",
        message: "Open-Food-Facts-Produkte brauchen einen Barcode.",
      };
    }
    if (id !== offFoodId(barcode)) {
      return {
        status: "rejected",
        code: "invalid_id",
        message: "Die ID passt nicht zum Barcode.",
      };
    }
    const existing = await tx.food.findUnique({ where: { id } });
    const data = {
      name: input.name,
      brand: input.brand,
      barcode,
      servingSizeG: input.servingSizeG,
      servingLabel: input.servingLabel,
      ...nutrientData(input),
    };
    if (!existing) {
      const food = await tx.food.create({
        data: { id, source: "OFF", userId: null, createdByUserId: userId, ...data },
      });
      return { status: "applied", food };
    }
    if (existing.source !== "OFF") {
      return { status: "rejected", code: "conflict", message: "Die ID ist bereits vergeben." };
    }
    // Vom Admin geprüfte oder entfernte Snapshots überschreibt die App nicht.
    if (existing.verified || existing.deletedAt) {
      return { status: "applied", food: existing };
    }
    const food = await tx.food.update({ where: { id }, data });
    return { status: "applied", food };
  }

  const existing = await tx.food.findUnique({ where: { id } });
  const image = await resolveOwnedImage(tx, userId, input.imageId);
  if (image === "invalid") {
    return { status: "rejected", code: "invalid_media", message: "Das Bild ist nicht verfügbar." };
  }
  const data = {
    name: input.name,
    brand: input.brand,
    barcode: input.barcode ? normalizeBarcode(input.barcode) : null,
    servingSizeG: input.servingSizeG,
    servingLabel: input.servingLabel,
    imageId: input.imageId,
    ...nutrientData(input),
  };
  if (!existing) {
    const food = await tx.food.create({ data: { id, source: "CUSTOM", userId, ...data } });
    return { status: "applied", food };
  }
  if (existing.userId !== userId || existing.source !== "CUSTOM") {
    return {
      status: "rejected",
      code: "forbidden",
      message: "Dieses Lebensmittel kann nicht geändert werden.",
    };
  }
  if (existing.deletedAt) return { status: "deleted" };
  const food = await tx.food.update({ where: { id }, data });
  return { status: "applied", food };
}

/** Prüft, dass ein Bild der Person gehört und fertig hochgeladen ist. */
export async function resolveOwnedImage(
  tx: Tx,
  userId: string,
  imageId: string | null,
): Promise<"ok" | "invalid"> {
  if (!imageId) return "ok";
  const media = await tx.media.findUnique({ where: { id: imageId } });
  if (!media || media.deletedAt || media.status !== "READY" || media.userId !== userId) {
    return "invalid";
  }
  return "ok";
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * Volltextsuche über eigene und globale Lebensmittel (pg_trgm). Eigene und
 * geprüfte Treffer stehen oben, danach zählt die Ähnlichkeit.
 */
export async function searchFoods(
  userId: string | null,
  query: string,
  limit = 25,
  client: Db | Tx = db,
): Promise<Food[]> {
  const term = query.trim().toLowerCase().slice(0, 100);
  if (term.length < 2) return [];
  const pattern = `%${escapeLike(term)}%`;
  const prefix = `${escapeLike(term)}%`;
  const ranked = await client.$queryRaw<{ id: string }[]>`
    SELECT f."id"
    FROM "Food" f
    WHERE f."deletedAt" IS NULL
      AND (f."userId" IS NULL OR f."userId" = ${userId}::uuid)
      AND (
        food_search_text(f."name", f."brand") LIKE ${pattern}
        OR ${term} <% food_search_text(f."name", f."brand")
        OR f."barcode" = ${term}
      )
    ORDER BY
      (lower(f."name") LIKE ${prefix}) DESC,
      (f."userId" IS NOT NULL) DESC,
      f."verified" DESC,
      word_similarity(${term}, food_search_text(f."name", f."brand")) DESC,
      f."name" ASC
    LIMIT ${limit}
  `;
  if (ranked.length === 0) return [];
  const ids = ranked.map((row) => row.id);
  const foods = await client.food.findMany({ where: { id: { in: ids } } });
  const byId = new Map(foods.map((food) => [food.id, food]));
  return ids.map((foodId) => byId.get(foodId)).filter((food): food is Food => Boolean(food));
}

/** Barcode-Suche in der eigenen Datenbank: eigene, geprüfte, dann OFF-Snapshots. */
export async function findFoodByBarcode(
  userId: string,
  rawBarcode: string,
  client: Db | Tx = db,
): Promise<Food | null> {
  const barcode = normalizeBarcode(rawBarcode);
  if (!barcode) return null;
  const candidates = await client.food.findMany({
    where: { barcode, deletedAt: null, OR: [{ userId: null }, { userId }] },
  });
  if (candidates.length === 0) return null;
  const rank = (food: Food) =>
    (food.userId === userId ? 0 : 10) + (food.verified ? 0 : 2) + (food.source === "ADMIN" ? 0 : 1);
  return [...candidates].sort((a, b) => rank(a) - rank(b))[0];
}
