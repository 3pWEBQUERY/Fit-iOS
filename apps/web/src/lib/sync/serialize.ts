import type {
  Achievement,
  Exercise,
  ExerciseSet,
  Food,
  FoodEntry,
  Guide,
  Recipe,
  RecipeIngredient,
  User,
  WaterEntry,
  WeightEntry,
  Workout,
  WorkoutExercise,
} from "@/generated/prisma/client";
import { formatDay } from "@/lib/dates";

type Base = { id: string; createdAt: Date; updatedAt: Date; deletedAt: Date | null; rev: bigint };

function base(row: Base) {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
    rev: row.rev.toString(),
  };
}

const iso = (value: Date | null) => value?.toISOString() ?? null;

export function serializeProfile(user: User) {
  return {
    ...base(user),
    displayName: user.displayName,
    appleLinked: user.appleSub !== null,
    // Nur lesbar: E-Mail und Passwort ändern die Anmelde-Endpunkte, nicht der Sync.
    email: user.email,
    hasPassword: user.passwordHash !== null,
    birthYear: user.birthYear,
    sex: user.sex,
    heightCm: user.heightCm,
    activityLevel: user.activityLevel,
    goal: user.goal,
    calorieGoalKcal: user.calorieGoalKcal,
    proteinGoalG: user.proteinGoalG,
    carbsGoalG: user.carbsGoalG,
    fatGoalG: user.fatGoalG,
    waterGoalMl: user.waterGoalMl,
    weightGoalKg: user.weightGoalKg,
    consentAt: iso(user.consentAt),
    consentVersion: user.consentVersion,
    onboardingCompletedAt: iso(user.onboardingCompletedAt),
    avatarId: user.avatarId,
    storyScope: user.storyScope,
    pushScope: user.pushScope,
    blocked: user.blockedAt !== null,
  };
}

export function serializeFood(food: Food) {
  return {
    ...base(food),
    // `true`, wenn das Lebensmittel der anfragenden Person gehört (CUSTOM).
    owned: food.userId !== null,
    source: food.source,
    barcode: food.barcode,
    name: food.name,
    brand: food.brand,
    servingSizeG: food.servingSizeG,
    servingLabel: food.servingLabel,
    kcal: food.kcal,
    proteinG: food.proteinG,
    carbsG: food.carbsG,
    sugarG: food.sugarG,
    fatG: food.fatG,
    saturatedFatG: food.saturatedFatG,
    fiberG: food.fiberG,
    saltG: food.saltG,
    imageId: food.imageId,
    verified: food.verified,
  };
}

export function serializeRecipe(recipe: Recipe) {
  return {
    ...base(recipe),
    name: recipe.name,
    servings: recipe.servings,
    notes: recipe.notes,
    imageId: recipe.imageId,
  };
}

export function serializeRecipeIngredient(item: RecipeIngredient) {
  return {
    ...base(item),
    recipeId: item.recipeId,
    foodId: item.foodId,
    grams: item.grams,
    position: item.position,
  };
}

export function serializeFoodEntry(entry: FoodEntry) {
  return {
    ...base(entry),
    date: formatDay(entry.date),
    meal: entry.meal,
    foodId: entry.foodId,
    recipeId: entry.recipeId,
    grams: entry.grams,
    foodName: entry.foodName,
    brand: entry.brand,
    kcal: entry.kcal,
    proteinG: entry.proteinG,
    carbsG: entry.carbsG,
    sugarG: entry.sugarG,
    fatG: entry.fatG,
    saturatedFatG: entry.saturatedFatG,
    fiberG: entry.fiberG,
    saltG: entry.saltG,
    imageId: entry.imageId,
    note: entry.note,
  };
}

export function serializeWaterEntry(entry: WaterEntry) {
  return {
    ...base(entry),
    date: formatDay(entry.date),
    amountMl: entry.amountMl,
    loggedAt: entry.loggedAt.toISOString(),
  };
}

export function serializeWeightEntry(entry: WeightEntry) {
  return {
    ...base(entry),
    date: formatDay(entry.date),
    weightKg: entry.weightKg,
    note: entry.note,
  };
}

export function serializeWorkout(workout: Workout) {
  return {
    ...base(workout),
    name: workout.name,
    date: formatDay(workout.date),
    startedAt: iso(workout.startedAt),
    finishedAt: iso(workout.finishedAt),
    notes: workout.notes,
  };
}

export function serializeWorkoutExercise(item: WorkoutExercise) {
  return {
    ...base(item),
    workoutId: item.workoutId,
    exerciseId: item.exerciseId,
    exerciseName: item.exerciseName,
    position: item.position,
    notes: item.notes,
  };
}

export function serializeExerciseSet(set: ExerciseSet) {
  return {
    ...base(set),
    workoutExerciseId: set.workoutExerciseId,
    position: set.position,
    reps: set.reps,
    weightKg: set.weightKg,
    durationSec: set.durationSec,
    completed: set.completed,
  };
}

export function serializeAchievement(achievement: Achievement) {
  return {
    ...base(achievement),
    key: achievement.key,
    unlockedAt: achievement.unlockedAt.toISOString(),
  };
}

/** Nicht veröffentlichte Bibliotheksinhalte erscheinen für die App als gelöscht. */
function libraryDeletedAt(row: { deletedAt: Date | null; isPublished: boolean; updatedAt: Date }) {
  if (row.deletedAt) return row.deletedAt.toISOString();
  return row.isPublished ? null : row.updatedAt.toISOString();
}

export function serializeExercise(exercise: Exercise) {
  return {
    ...base(exercise),
    deletedAt: libraryDeletedAt(exercise),
    name: exercise.name,
    muscleGroup: exercise.muscleGroup,
    secondaryMuscles: exercise.secondaryMuscles,
    equipment: exercise.equipment,
    instructions: exercise.instructions,
    tips: exercise.tips,
    imageId: exercise.imageId,
  };
}

export function serializeGuide(guide: Guide) {
  return {
    ...base(guide),
    deletedAt: libraryDeletedAt(guide),
    slug: guide.slug,
    category: guide.category,
    title: guide.title,
    summary: guide.summary,
    body: guide.body,
    readingMinutes: guide.readingMinutes,
    position: guide.position,
    imageId: guide.imageId,
  };
}
