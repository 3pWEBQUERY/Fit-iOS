import { z } from "zod";
import { daySchema } from "@/lib/dates";

const id = z.uuid();
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform(emptyToNull);
const timestamp = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const nullableTimestamp = timestamp.nullish().transform((value) => value ?? null);
const nutrient = z.number().finite().min(0).max(100_000);
const optionalNutrient = nutrient.nullish().transform((value) => value ?? null);

function emptyToNull(value: string | null | undefined): string | null {
  return value === undefined || value === null || value.length === 0 ? null : value;
}

const currentYear = new Date().getUTCFullYear();

export const profileSchema = z.object({
  displayName: optionalText(40),
  birthYear: z.number().int().min(1900).max(currentYear).nullish().transform((v) => v ?? null),
  sex: z.enum(["FEMALE", "MALE", "DIVERSE"]).nullish().transform((v) => v ?? null),
  heightCm: z.number().min(80).max(260).nullish().transform((v) => v ?? null),
  activityLevel: z
    .enum(["SEDENTARY", "LIGHT", "MODERATE", "ACTIVE", "VERY_ACTIVE"])
    .nullish()
    .transform((v) => v ?? null),
  goal: z.enum(["LOSE", "MAINTAIN", "GAIN"]).nullish().transform((v) => v ?? null),
  calorieGoalKcal: z.number().int().min(800).max(10_000).nullish().transform((v) => v ?? null),
  proteinGoalG: z.number().int().min(0).max(1000).nullish().transform((v) => v ?? null),
  carbsGoalG: z.number().int().min(0).max(2000).nullish().transform((v) => v ?? null),
  fatGoalG: z.number().int().min(0).max(1000).nullish().transform((v) => v ?? null),
  waterGoalMl: z.number().int().min(250).max(10_000).nullish().transform((v) => v ?? null),
  weightGoalKg: z.number().min(25).max(400).nullish().transform((v) => v ?? null),
  consentAt: nullableTimestamp,
  consentVersion: optionalText(40),
  onboardingCompletedAt: nullableTimestamp,
  // Community-Einstellungen. Anders als die Felder oben bleiben sie unverändert,
  // wenn eine ältere App-Version sie nicht mitsendet; `avatarId: null` entfernt
  // das Profilbild.
  avatarId: id.nullable().optional(),
  storyScope: z.enum(["FOLLOWING", "EVERYONE"]).optional(),
  pushScope: z.enum(["OFF", "FOLLOWING", "EVERYONE"]).optional(),
});

export const foodSchema = z.object({
  source: z.enum(["CUSTOM", "OFF"]).default("CUSTOM"),
  name: z.string().trim().min(1).max(200),
  brand: optionalText(200),
  barcode: z
    .string()
    .trim()
    .regex(/^\d{6,14}$/)
    .nullish()
    .transform((v) => v ?? null),
  servingSizeG: z.number().positive().max(10_000).nullish().transform((v) => v ?? null),
  servingLabel: optionalText(80),
  kcal: optionalNutrient,
  proteinG: optionalNutrient,
  carbsG: optionalNutrient,
  sugarG: optionalNutrient,
  fatG: optionalNutrient,
  saturatedFatG: optionalNutrient,
  fiberG: optionalNutrient,
  saltG: optionalNutrient,
  imageId: id.nullish().transform((v) => v ?? null),
});

export const recipeSchema = z.object({
  name: z.string().trim().min(1).max(200),
  servings: z.number().positive().max(1000).default(1),
  notes: optionalText(4000),
  imageId: id.nullish().transform((v) => v ?? null),
});

export const recipeIngredientSchema = z.object({
  recipeId: id,
  foodId: id,
  grams: z.number().positive().max(100_000),
  position: z.number().int().min(0).max(10_000).default(0),
});

export const foodEntrySchema = z.object({
  date: daySchema,
  meal: z.enum(["BREAKFAST", "LUNCH", "DINNER", "SNACK"]),
  foodId: id.nullish().transform((v) => v ?? null),
  recipeId: id.nullish().transform((v) => v ?? null),
  grams: z.number().positive().max(100_000),
  foodName: z.string().trim().min(1).max(200),
  brand: optionalText(200),
  kcal: nutrient,
  proteinG: nutrient,
  carbsG: nutrient,
  sugarG: optionalNutrient,
  fatG: nutrient,
  saturatedFatG: optionalNutrient,
  fiberG: optionalNutrient,
  saltG: optionalNutrient,
  imageId: id.nullish().transform((v) => v ?? null),
  note: optionalText(1000),
});

export const waterEntrySchema = z.object({
  date: daySchema,
  amountMl: z.number().int().min(1).max(10_000),
  loggedAt: timestamp,
});

export const weightEntrySchema = z.object({
  date: daySchema,
  weightKg: z.number().min(20).max(500),
  note: optionalText(500),
});

export const workoutSchema = z.object({
  name: z.string().trim().min(1).max(120),
  date: daySchema,
  startedAt: nullableTimestamp,
  finishedAt: nullableTimestamp,
  notes: optionalText(4000),
});

export const workoutExerciseSchema = z.object({
  workoutId: id,
  exerciseId: id.nullish().transform((v) => v ?? null),
  exerciseName: z.string().trim().min(1).max(200),
  position: z.number().int().min(0).max(10_000).default(0),
  notes: optionalText(2000),
});

export const exerciseSetSchema = z.object({
  workoutExerciseId: id,
  position: z.number().int().min(0).max(10_000).default(0),
  reps: z.number().int().min(0).max(10_000).nullish().transform((v) => v ?? null),
  weightKg: z.number().min(0).max(2000).nullish().transform((v) => v ?? null),
  durationSec: z.number().int().min(0).max(86_400).nullish().transform((v) => v ?? null),
  completed: z.boolean().default(false),
});

export const achievementSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{3,40}$/),
  unlockedAt: timestamp,
});

export const SYNC_ENTITIES = [
  "profile",
  "food",
  "recipe",
  "recipeIngredient",
  "foodEntry",
  "waterEntry",
  "weightEntry",
  "workout",
  "workoutExercise",
  "exerciseSet",
  "achievement",
] as const;

export type SyncEntity = (typeof SYNC_ENTITIES)[number];

export const MAX_PUSH_CHANGES = 500;

const changeSchema = z.object({
  entity: z.enum(SYNC_ENTITIES),
  op: z.enum(["upsert", "delete"]),
  id,
  data: z.unknown().optional(),
});

export const pushSchema = z.object({
  changes: z.array(changeSchema).max(MAX_PUSH_CHANGES),
});

export type PushChange = z.infer<typeof changeSchema>;

export const pullQuerySchema = z.object({
  cursor: z
    .string()
    .regex(/^\d{1,18}$/)
    .default("0")
    .transform((value) => BigInt(value)),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});
