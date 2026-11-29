import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Db } from "@/lib/db";

const muscleGroup = z.enum([
  "CHEST",
  "BACK",
  "SHOULDERS",
  "BICEPS",
  "TRICEPS",
  "FOREARMS",
  "CORE",
  "GLUTES",
  "QUADRICEPS",
  "HAMSTRINGS",
  "CALVES",
  "FULL_BODY",
  "CARDIO",
]);

const exerciseSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  muscleGroup,
  secondaryMuscles: z.array(muscleGroup),
  equipment: z.string().nullable(),
  instructions: z.string().min(1),
  tips: z.array(z.string()),
});

const guideSchema = z.object({
  id: z.string().uuid(),
  slug: z.string().min(1),
  category: z.enum(["WEIGHT_LOSS", "MUSCLE_GAIN", "RECOVERY", "NUTRITION"]),
  title: z.string().min(1),
  summary: z.string().min(1),
  readingMinutes: z.number().int().positive(),
  position: z.number().int().nonnegative(),
  body: z.string().min(1),
});

export type LibraryExercise = z.infer<typeof exerciseSchema>;
export type LibraryGuide = z.infer<typeof guideSchema>;

/** Verzeichnis `content/` im Repository-Root (auch von der iOS-App gebündelt). */
function contentDir(): string {
  return path.resolve(process.cwd(), "..", "..", "content");
}

export async function readLibraryExercises(): Promise<LibraryExercise[]> {
  const raw = await readFile(path.join(contentDir(), "exercises.json"), "utf8");
  return z.array(exerciseSchema).parse(JSON.parse(raw));
}

export async function readLibraryGuides(): Promise<LibraryGuide[]> {
  const raw = await readFile(path.join(contentDir(), "guides.json"), "utf8");
  return z.array(guideSchema).parse(JSON.parse(raw));
}

/**
 * Spielt die mitgelieferte Übungsbibliothek und die Guides ein, sofern die
 * jeweilige Tabelle noch leer ist. Bestehende Inhalte (auch im Admin
 * bearbeitete oder gelöschte) werden nie überschrieben.
 */
export async function importLibraryIfEmpty(
  db: Db,
): Promise<{ exercises: number; guides: number }> {
  let exercises = 0;
  let guides = 0;

  if ((await db.exercise.count()) === 0) {
    const items = await readLibraryExercises();
    await db.exercise.createMany({ data: items });
    exercises = items.length;
  }

  if ((await db.guide.count()) === 0) {
    const items = await readLibraryGuides();
    await db.guide.createMany({ data: items });
    guides = items.length;
  }

  return { exercises, guides };
}
