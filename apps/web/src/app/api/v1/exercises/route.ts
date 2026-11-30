import { authenticate, handle, json } from "@/lib/api/http";
import { db } from "@/lib/db";
import { serializeExercise } from "@/lib/sync/serialize";

/** Veröffentlichte Übungsbibliothek. */
export const GET = handle(async (request: Request) => {
  await authenticate(request);
  const exercises = await db.exercise.findMany({
    where: { deletedAt: null, isPublished: true },
    orderBy: [{ muscleGroup: "asc" }, { name: "asc" }],
  });
  return json({ exercises: exercises.map(serializeExercise) });
});
