import { db } from "@/lib/db";
import { lockScopesForPull } from "@/lib/sync/lock";
import {
  serializeAchievement,
  serializeExercise,
  serializeExerciseSet,
  serializeFood,
  serializeFoodEntry,
  serializeGuide,
  serializeProfile,
  serializeRecipe,
  serializeRecipeIngredient,
  serializeWaterEntry,
  serializeWeightEntry,
  serializeWorkout,
  serializeWorkoutExercise,
} from "@/lib/sync/serialize";

type Kind =
  | "profile"
  | "food"
  | "recipe"
  | "recipeIngredient"
  | "foodEntry"
  | "waterEntry"
  | "weightEntry"
  | "workout"
  | "workoutExercise"
  | "exerciseSet"
  | "achievement"
  | "exercise"
  | "guide";

export type PullResponse = {
  /** Höchste gelieferte Revision; beim nächsten Pull als `cursor` mitsenden. */
  cursor: string;
  hasMore: boolean;
  serverTime: string;
  changes: {
    profile: ReturnType<typeof serializeProfile> | null;
    foods: ReturnType<typeof serializeFood>[];
    recipes: ReturnType<typeof serializeRecipe>[];
    recipeIngredients: ReturnType<typeof serializeRecipeIngredient>[];
    foodEntries: ReturnType<typeof serializeFoodEntry>[];
    waterEntries: ReturnType<typeof serializeWaterEntry>[];
    weightEntries: ReturnType<typeof serializeWeightEntry>[];
    workouts: ReturnType<typeof serializeWorkout>[];
    workoutExercises: ReturnType<typeof serializeWorkoutExercise>[];
    exerciseSets: ReturnType<typeof serializeExerciseSet>[];
    achievements: ReturnType<typeof serializeAchievement>[];
    exercises: ReturnType<typeof serializeExercise>[];
    guides: ReturnType<typeof serializeGuide>[];
  };
};

/**
 * Liefert alle Änderungen mit `rev > cursor`, die für die Person sichtbar
 * sind: eigene Zeilen (inkl. Admin-Änderungen und Tombstones), verwendete
 * globale Lebensmittel, eigene Erfolge sowie Übungsbibliothek und Guides.
 */
export async function pullChanges(
  userId: string,
  cursor: bigint,
  limit: number,
): Promise<PullResponse> {
  return db.$transaction(
    async (tx) => {
      await lockScopesForPull(tx, userId);

      const page = await tx.$queryRaw<{ kind: Kind; id: string; rev: bigint }[]>`
        SELECT * FROM (
          SELECT 'profile' AS kind, "id", "rev" FROM "User"
            WHERE "id" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'food', f."id", f."rev" FROM "Food" f
            WHERE f."rev" > ${cursor} AND (
              f."userId" = ${userId}::uuid
              OR (f."userId" IS NULL AND (
                f."createdByUserId" = ${userId}::uuid
                OR f."id" IN (SELECT "foodId" FROM "FoodEntry"
                              WHERE "userId" = ${userId}::uuid AND "foodId" IS NOT NULL)
                OR f."id" IN (SELECT "foodId" FROM "RecipeIngredient"
                              WHERE "userId" = ${userId}::uuid)
              ))
            )
          UNION ALL
          SELECT 'recipe', "id", "rev" FROM "Recipe"
            WHERE "userId" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'recipeIngredient', "id", "rev" FROM "RecipeIngredient"
            WHERE "userId" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'foodEntry', "id", "rev" FROM "FoodEntry"
            WHERE "userId" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'waterEntry', "id", "rev" FROM "WaterEntry"
            WHERE "userId" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'weightEntry', "id", "rev" FROM "WeightEntry"
            WHERE "userId" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'workout', "id", "rev" FROM "Workout"
            WHERE "userId" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'workoutExercise', "id", "rev" FROM "WorkoutExercise"
            WHERE "userId" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'exerciseSet', "id", "rev" FROM "ExerciseSet"
            WHERE "userId" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'achievement', "id", "rev" FROM "Achievement"
            WHERE "userId" = ${userId}::uuid AND "rev" > ${cursor}
          UNION ALL
          SELECT 'exercise', "id", "rev" FROM "Exercise" WHERE "rev" > ${cursor}
          UNION ALL
          SELECT 'guide', "id", "rev" FROM "Guide" WHERE "rev" > ${cursor}
        ) changes
        ORDER BY "rev" ASC
        LIMIT ${limit + 1}
      `;

      const hasMore = page.length > limit;
      const rows = hasMore ? page.slice(0, limit) : page;
      const idsOf = (kind: Kind) => rows.filter((row) => row.kind === kind).map((row) => row.id);
      const byRev = <T extends { rev: bigint }>(items: T[]) =>
        [...items].sort((a, b) => (a.rev < b.rev ? -1 : a.rev > b.rev ? 1 : 0));
      const load = async <T extends { rev: bigint }>(
        kind: Kind,
        fetch: (ids: string[]) => Promise<T[]>,
      ): Promise<T[]> => {
        const ids = idsOf(kind);
        return ids.length === 0 ? [] : byRev(await fetch(ids));
      };

      const profileChanged = idsOf("profile").length > 0;
      const [
        profile,
        foods,
        recipes,
        recipeIngredients,
        foodEntries,
        waterEntries,
        weightEntries,
        workouts,
        workoutExercises,
        exerciseSets,
        achievements,
        exercises,
        guides,
      ] = [
        profileChanged ? await tx.user.findUnique({ where: { id: userId } }) : null,
        await load("food", (ids) => tx.food.findMany({ where: { id: { in: ids } } })),
        await load("recipe", (ids) => tx.recipe.findMany({ where: { id: { in: ids } } })),
        await load("recipeIngredient", (ids) =>
          tx.recipeIngredient.findMany({ where: { id: { in: ids } } }),
        ),
        await load("foodEntry", (ids) => tx.foodEntry.findMany({ where: { id: { in: ids } } })),
        await load("waterEntry", (ids) => tx.waterEntry.findMany({ where: { id: { in: ids } } })),
        await load("weightEntry", (ids) => tx.weightEntry.findMany({ where: { id: { in: ids } } })),
        await load("workout", (ids) => tx.workout.findMany({ where: { id: { in: ids } } })),
        await load("workoutExercise", (ids) =>
          tx.workoutExercise.findMany({ where: { id: { in: ids } } }),
        ),
        await load("exerciseSet", (ids) => tx.exerciseSet.findMany({ where: { id: { in: ids } } })),
        await load("achievement", (ids) => tx.achievement.findMany({ where: { id: { in: ids } } })),
        await load("exercise", (ids) => tx.exercise.findMany({ where: { id: { in: ids } } })),
        await load("guide", (ids) => tx.guide.findMany({ where: { id: { in: ids } } })),
      ];

      const lastRev = rows.length > 0 ? rows[rows.length - 1].rev : cursor;
      return {
        cursor: lastRev.toString(),
        hasMore,
        serverTime: new Date().toISOString(),
        changes: {
          profile: profile ? serializeProfile(profile) : null,
          foods: foods.map(serializeFood),
          recipes: recipes.map(serializeRecipe),
          recipeIngredients: recipeIngredients.map(serializeRecipeIngredient),
          foodEntries: foodEntries.map(serializeFoodEntry),
          waterEntries: waterEntries.map(serializeWaterEntry),
          weightEntries: weightEntries.map(serializeWeightEntry),
          workouts: workouts.map(serializeWorkout),
          workoutExercises: workoutExercises.map(serializeWorkoutExercise),
          exerciseSets: exerciseSets.map(serializeExerciseSet),
          achievements: achievements.map(serializeAchievement),
          exercises: exercises.map(serializeExercise),
          guides: guides.map(serializeGuide),
        },
      };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}
