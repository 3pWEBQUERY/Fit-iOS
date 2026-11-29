import { db } from "@/lib/db";
import { formatDay } from "@/lib/dates";
import { isStorageConfigured } from "@/lib/env";
import { deleteObject } from "@/lib/storage";
import {
  serializeAchievement,
  serializeExerciseSet,
  serializeFood,
  serializeFoodEntry,
  serializeProfile,
  serializeRecipe,
  serializeRecipeIngredient,
  serializeWaterEntry,
  serializeWeightEntry,
  serializeWorkout,
  serializeWorkoutExercise,
} from "@/lib/sync/serialize";

export const EXPORT_FORMAT_VERSION = 1;

/**
 * Vollständiger Export aller Daten einer Person (Art. 25 nDSG, Art. 15/20
 * DSGVO). Bilder sind über `/api/media/{id}` abrufbar.
 */
export async function exportUserData(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) return null;

  const [
    foods,
    recipes,
    recipeIngredients,
    foodEntries,
    waterEntries,
    weightEntries,
    workouts,
    workoutExercises,
    exerciseSets,
    media,
    posts,
    comments,
    likes,
    participations,
    reports,
    blocks,
    sessions,
    achievements,
    following,
    followers,
    duels,
    storyViews,
    pushDevices,
  ] = await Promise.all([
    db.food.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.recipe.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.recipeIngredient.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.foodEntry.findMany({ where: { userId }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
    db.waterEntry.findMany({ where: { userId }, orderBy: { loggedAt: "asc" } }),
    db.weightEntry.findMany({ where: { userId }, orderBy: { date: "asc" } }),
    db.workout.findMany({ where: { userId }, orderBy: { date: "asc" } }),
    db.workoutExercise.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.exerciseSet.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.media.findMany({ where: { userId, deletedAt: null }, orderBy: { createdAt: "asc" } }),
    db.post.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.comment.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.like.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.challengeParticipation.findMany({
      where: { userId },
      include: { challenge: { select: { title: true } } },
    }),
    db.report.findMany({ where: { reporterId: userId }, orderBy: { createdAt: "asc" } }),
    db.block.findMany({ where: { blockerId: userId }, orderBy: { createdAt: "asc" } }),
    db.session.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    db.achievement.findMany({ where: { userId }, orderBy: { unlockedAt: "asc" } }),
    db.follow.findMany({ where: { followerId: userId }, orderBy: { createdAt: "asc" } }),
    db.follow.findMany({ where: { followingId: userId }, orderBy: { createdAt: "asc" } }),
    db.duel.findMany({
      where: { OR: [{ creatorId: userId }, { opponentId: userId }] },
      orderBy: { createdAt: "asc" },
    }),
    db.storyView.count({ where: { viewerId: userId } }),
    db.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
  ]);

  return {
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    profile: serializeProfile(user),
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
    media: media.map((item) => ({
      id: item.id,
      contentType: item.contentType,
      sizeBytes: item.sizeBytes,
      createdAt: item.createdAt.toISOString(),
      url: `/api/media/${item.id}`,
    })),
    community: {
      posts: posts.map((post) => ({
        id: post.id,
        createdAt: post.createdAt.toISOString(),
        deletedAt: post.deletedAt?.toISOString() ?? null,
        kind: post.kind,
        text: post.text,
        imageId: post.imageId,
        payload: post.payload,
        challengeId: post.challengeId,
        duelId: post.duelId,
      })),
      comments: comments.map((comment) => ({
        id: comment.id,
        postId: comment.postId,
        createdAt: comment.createdAt.toISOString(),
        deletedAt: comment.deletedAt?.toISOString() ?? null,
        text: comment.text,
      })),
      likes: likes.map((like) => ({
        postId: like.postId,
        createdAt: like.createdAt.toISOString(),
      })),
      challenges: participations.map((item) => ({
        challengeId: item.challengeId,
        title: item.challenge.title,
        joinedAt: item.joinedAt.toISOString(),
      })),
      reportsFiled: reports.map((report) => ({
        id: report.id,
        createdAt: report.createdAt.toISOString(),
        targetType: report.targetType,
        reason: report.reason,
        details: report.details,
        status: report.status,
      })),
      blockedUserIds: blocks.map((block) => block.blockedId),
      following: following.map((follow) => ({
        userId: follow.followingId,
        since: follow.createdAt.toISOString(),
      })),
      followers: followers.map((follow) => ({
        userId: follow.followerId,
        since: follow.createdAt.toISOString(),
      })),
      duels: duels.map((duel) => ({
        id: duel.id,
        createdAt: duel.createdAt.toISOString(),
        role: duel.creatorId === userId ? "creator" : "opponent",
        otherUserId: duel.creatorId === userId ? duel.opponentId : duel.creatorId,
        metric: duel.metric,
        startDate: formatDay(duel.startDate),
        endDate: formatDay(duel.endDate),
        status: duel.status,
        respondedAt: duel.respondedAt?.toISOString() ?? null,
      })),
      storyViewCount: storyViews,
    },
    // Das Geräte-Token selbst ist ein Zustellschlüssel und wird nicht exportiert.
    pushDevices: pushDevices.map((device) => ({
      environment: device.environment,
      createdAt: device.createdAt.toISOString(),
      lastSeenAt: device.lastSeenAt.toISOString(),
    })),
    sessions: sessions.map((session) => ({
      createdAt: session.createdAt.toISOString(),
      lastUsedAt: session.lastUsedAt.toISOString(),
      userAgent: session.userAgent,
      revoked: session.revokedAt !== null,
    })),
  };
}

export function exportFileName(userId: string, now: Date = new Date()): string {
  return `fit-export-${userId.slice(0, 8)}-${formatDay(now)}.json`;
}

/**
 * Löscht ein Konto mit allen Daten unwiderruflich: Zeilen in Postgres
 * (per Fremdschlüssel-Kaskade) und alle Bilder im Bucket.
 */
export async function deleteUserAccount(userId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) return false;

  const media = await db.media.findMany({ where: { userId }, select: { key: true } });

  await db.$transaction(async (tx) => {
    // Zutaten zuerst: ihr Verweis auf Lebensmittel ist mit RESTRICT geschützt.
    await tx.recipeIngredient.deleteMany({ where: { userId } });
    await tx.user.delete({ where: { id: userId } });
  });

  if (isStorageConfigured()) {
    const results = await Promise.allSettled(media.map((item) => deleteObject(item.key)));
    const failed = results.filter((result) => result.status === "rejected").length;
    if (failed > 0) {
      console.error(`Kontolöschung ${userId}: ${failed} Objekt(e) blieben im Bucket.`);
    }
  }
  return true;
}
