import type { Tx } from "@/lib/db";

/**
 * Soft Delete mit Weitergabe an abhängige Zeilen, damit die App auch für
 * Sätze, Übungen und Zutaten Tombstones erhält. Gilt für API und Admin.
 */
export async function softDeleteWorkout(tx: Tx, workoutId: string, now: Date): Promise<void> {
  const exercises = await tx.workoutExercise.findMany({
    where: { workoutId, deletedAt: null },
    select: { id: true },
  });
  const exerciseIds = exercises.map((item) => item.id);
  if (exerciseIds.length > 0) {
    await tx.exerciseSet.updateMany({
      where: { workoutExerciseId: { in: exerciseIds }, deletedAt: null },
      data: { deletedAt: now },
    });
    await tx.workoutExercise.updateMany({
      where: { id: { in: exerciseIds } },
      data: { deletedAt: now },
    });
  }
  await tx.workout.updateMany({ where: { id: workoutId, deletedAt: null }, data: { deletedAt: now } });
}

export async function softDeleteWorkoutExercise(tx: Tx, id: string, now: Date): Promise<void> {
  await tx.exerciseSet.updateMany({
    where: { workoutExerciseId: id, deletedAt: null },
    data: { deletedAt: now },
  });
  await tx.workoutExercise.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: now } });
}

export async function softDeleteRecipe(tx: Tx, recipeId: string, now: Date): Promise<void> {
  await tx.recipeIngredient.updateMany({
    where: { recipeId, deletedAt: null },
    data: { deletedAt: now },
  });
  await tx.recipe.updateMany({ where: { id: recipeId, deletedAt: null }, data: { deletedAt: now } });
}
