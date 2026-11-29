/**
 * Beispieldaten für die lokale Entwicklung: `pnpm db:seed`.
 * Läuft nie automatisch und nie in der Produktion.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

type Per100 = { kcal: number; proteinG: number; carbsG: number; sugarG: number; fatG: number; saturatedFatG: number; fiberG: number; saltG: number };

const FOODS: { name: string; brand: string | null; barcode: string | null; per100: Per100 }[] = [
  { name: "Haferflocken zart", brand: "Migros", barcode: "7613269312345", per100: { kcal: 372, proteinG: 13.5, carbsG: 58.7, sugarG: 0.7, fatG: 7, saturatedFatG: 1.3, fiberG: 10, saltG: 0.02 } },
  { name: "Vollmilch", brand: "Emmi", barcode: "7610900123456", per100: { kcal: 64, proteinG: 3.3, carbsG: 4.8, sugarG: 4.8, fatG: 3.5, saturatedFatG: 2.3, fiberG: 0, saltG: 0.1 } },
  { name: "Magerquark", brand: "Coop Naturaplan", barcode: "7610845123457", per100: { kcal: 67, proteinG: 12, carbsG: 4, sugarG: 4, fatG: 0.2, saturatedFatG: 0.1, fiberG: 0, saltG: 0.1 } },
  { name: "Poulet-Brust", brand: "Optigal", barcode: null, per100: { kcal: 105, proteinG: 23, carbsG: 0, sugarG: 0, fatG: 1.5, saturatedFatG: 0.4, fiberG: 0, saltG: 0.15 } },
  { name: "Basmatireis gekocht", brand: null, barcode: null, per100: { kcal: 130, proteinG: 2.7, carbsG: 28, sugarG: 0.1, fatG: 0.3, saturatedFatG: 0.1, fiberG: 0.4, saltG: 0 } },
  { name: "Ruchbrot", brand: "Migros", barcode: null, per100: { kcal: 235, proteinG: 9, carbsG: 45, sugarG: 1.5, fatG: 1.2, saturatedFatG: 0.2, fiberG: 5, saltG: 1.4 } },
  { name: "Gruyère AOP", brand: "Emmi", barcode: "7610900234567", per100: { kcal: 413, proteinG: 27, carbsG: 0, sugarG: 0, fatG: 33, saturatedFatG: 19, fiberG: 0, saltG: 1.5 } },
  { name: "Banane", brand: null, barcode: null, per100: { kcal: 89, proteinG: 1.1, carbsG: 20, sugarG: 17, fatG: 0.3, saturatedFatG: 0.1, fiberG: 2.6, saltG: 0 } },
  { name: "Apfel", brand: null, barcode: null, per100: { kcal: 52, proteinG: 0.3, carbsG: 11.4, sugarG: 10.4, fatG: 0.2, saturatedFatG: 0, fiberG: 2.4, saltG: 0 } },
  { name: "Rührei", brand: null, barcode: null, per100: { kcal: 148, proteinG: 10, carbsG: 1.6, sugarG: 1.4, fatG: 11, saturatedFatG: 3.3, fiberG: 0, saltG: 0.4 } },
  { name: "Linsen gekocht", brand: null, barcode: null, per100: { kcal: 116, proteinG: 9, carbsG: 20, sugarG: 1.8, fatG: 0.4, saturatedFatG: 0.1, fiberG: 7.9, saltG: 0 } },
  { name: "Olivenöl extra vergine", brand: "Monini", barcode: "8005510001234", per100: { kcal: 824, proteinG: 0, carbsG: 0, sugarG: 0, fatG: 91.6, saturatedFatG: 14, fiberG: 0, saltG: 0 } },
  { name: "Rivella Rot", brand: "Rivella", barcode: "7610097111072", per100: { kcal: 37, proteinG: 0, carbsG: 9, sugarG: 9, fatG: 0, saturatedFatG: 0, fiberG: 0, saltG: 0.03 } },
  { name: "Tofu natur", brand: "Karma", barcode: "7610845345678", per100: { kcal: 124, proteinG: 13, carbsG: 1.2, sugarG: 0.5, fatG: 7.5, saturatedFatG: 1.3, fiberG: 1, saltG: 0.02 } },
];

const MEALS = ["BREAKFAST", "LUNCH", "DINNER", "SNACK"] as const;

async function main() {
  if (process.env.NODE_ENV === "production" || process.env.RAILWAY_ENVIRONMENT_NAME) {
    throw new Error("Das Seed-Skript ist nur für die lokale Entwicklung gedacht.");
  }
  const { db, disconnectDb } = await import("../src/lib/db");
  const { hashPassword } = await import("../src/lib/auth/password");
  const { importLibraryIfEmpty } = await import("../src/lib/content/library");
  const { computeTotals } = await import("../src/lib/nutrition");
  const { addDays, formatDay, parseDay, todayInZurich } = await import("../src/lib/dates");

  try {
    if ((await db.user.count()) > 0) {
      console.log("Seed: Es gibt bereits Nutzer. Nichts geändert.");
      return;
    }

    const email = (process.env.ADMIN_EMAIL ?? "admin@fit.local").toLowerCase();
    const password = process.env.ADMIN_PASSWORD ?? "lokal-admin-passwort-123";
    await db.adminUser.upsert({
      where: { email },
      update: {},
      create: { email, name: "Administrator", passwordHash: await hashPassword(password) },
    });
    await importLibraryIfEmpty(db);

    const foods = [];
    for (const item of FOODS) {
      foods.push(
        await db.food.create({
          data: { id: randomUUID(), source: "ADMIN", verified: true, name: item.name, brand: item.brand, barcode: item.barcode, ...item.per100 },
        }),
      );
    }

    const today = parseDay(todayInZurich());
    const people = [
      { displayName: "Lena", sex: "FEMALE" as const, birthYear: 1994, heightCm: 168, weight: 68.4, goal: "LOSE" as const, calorieGoalKcal: 1800 },
      { displayName: "Marco", sex: "MALE" as const, birthYear: 1989, heightCm: 182, weight: 84.2, goal: "GAIN" as const, calorieGoalKcal: 2900 },
      { displayName: "Sina", sex: "FEMALE" as const, birthYear: 2000, heightCm: 172, weight: 61.0, goal: "MAINTAIN" as const, calorieGoalKcal: 2200 },
    ];
    const exercises = await db.exercise.findMany({ take: 6, orderBy: { name: "asc" } });
    const userIds: string[] = [];

    for (const [personIndex, person] of people.entries()) {
      const userId = randomUUID();
      userIds.push(userId);
      await db.user.create({
        data: {
          id: userId,
          displayName: person.displayName,
          sex: person.sex,
          birthYear: person.birthYear,
          heightCm: person.heightCm,
          activityLevel: "MODERATE",
          goal: person.goal,
          calorieGoalKcal: person.calorieGoalKcal,
          proteinGoalG: Math.round(person.weight * 1.8),
          carbsGoalG: 220,
          fatGoalG: 65,
          waterGoalMl: 2500,
          weightGoalKg: person.goal === "LOSE" ? person.weight - 5 : person.weight,
          consentAt: new Date(),
          consentVersion: "2026-11-29",
          onboardingCompletedAt: new Date(),
          createdAt: addDays(today, -20),
        },
      });
      await db.session.create({
        data: { kind: "DEVICE", tokenHash: `seed-${userId}`, userId, userAgent: "Fit/1.0 (iPhone; iOS 18.1)", expiresAt: addDays(today, 365) },
      });

      for (let offset = 13; offset >= 0; offset -= 1) {
        const date = addDays(today, -offset);
        const createdAt = new Date(date.getTime() + 11 * 60 * 60 * 1000);
        const count = 2 + ((offset + personIndex) % 3);
        for (let index = 0; index < count; index += 1) {
          const food = foods[(offset * 3 + index * 5 + personIndex * 2) % foods.length];
          const grams = 60 + ((offset * 37 + index * 53) % 200);
          const per100 = { kcal: food.kcal, proteinG: food.proteinG, carbsG: food.carbsG, sugarG: food.sugarG, fatG: food.fatG, saturatedFatG: food.saturatedFatG, fiberG: food.fiberG, saltG: food.saltG };
          await db.foodEntry.create({
            data: {
              id: randomUUID(),
              userId,
              date,
              meal: MEALS[index % MEALS.length],
              foodId: food.id,
              foodName: food.name,
              brand: food.brand,
              grams,
              ...computeTotals(per100, grams),
              note: index === 0 && offset % 5 === 0 ? "Nach dem Training" : null,
              createdAt,
            },
          });
        }
        for (let glass = 0; glass < 3 + (offset % 4); glass += 1) {
          await db.waterEntry.create({
            data: { id: randomUUID(), userId, date, amountMl: glass % 2 === 0 ? 500 : 250, loggedAt: new Date(date.getTime() + (8 + glass * 2) * 60 * 60 * 1000) },
          });
        }
        if (offset % 2 === 0) {
          const drift = person.goal === "LOSE" ? offset * 0.12 : person.goal === "GAIN" ? -offset * 0.08 : 0;
          await db.weightEntry.create({
            data: { id: randomUUID(), userId, date, weightKg: Math.round((person.weight + drift) * 10) / 10 },
          });
        }
        if (offset % 3 === personIndex % 3 && exercises.length > 0) {
          const workoutId = randomUUID();
          const startedAt = new Date(date.getTime() + 17 * 60 * 60 * 1000);
          await db.workout.create({
            data: { id: workoutId, userId, name: offset % 2 === 0 ? "Oberkörper" : "Beine", date, startedAt, finishedAt: new Date(startedAt.getTime() + 55 * 60 * 1000) },
          });
          for (let position = 0; position < 3; position += 1) {
            const exercise = exercises[(offset + position) % exercises.length];
            const workoutExerciseId = randomUUID();
            await db.workoutExercise.create({
              data: { id: workoutExerciseId, userId, workoutId, exerciseId: exercise.id, exerciseName: exercise.name, position },
            });
            for (let set = 0; set < 3; set += 1) {
              await db.exerciseSet.create({
                data: { id: randomUUID(), userId, workoutExerciseId, position: set, reps: 12 - set * 2, weightKg: 40 + position * 10 + set * 2.5, completed: true },
              });
            }
          }
        }
      }
    }

    const recipeId = randomUUID();
    await db.recipe.create({ data: { id: recipeId, userId: userIds[0], name: "Overnight Oats", servings: 2, notes: "Am Vorabend ansetzen." } });
    for (const [position, [foodIndex, grams]] of ([[0, 100], [1, 300], [7, 120]] as const).entries()) {
      await db.recipeIngredient.create({
        data: { id: randomUUID(), userId: userIds[0], recipeId, foodId: foods[foodIndex].id, grams, position },
      });
    }

    const challengeId = randomUUID();
    await db.challenge.create({
      data: { id: challengeId, title: "14 Tage tracken", description: "Erfasse zwei Wochen lang jeden Tag mindestens eine Mahlzeit.", metric: "TRACKING_DAYS", target: 14, startDate: addDays(today, -7), endDate: addDays(today, 7) },
    });
    await db.challengeParticipation.createMany({ data: userIds.map((userId) => ({ challengeId, userId })) });

    const postIds = [randomUUID(), randomUUID(), randomUUID()];
    await db.post.createMany({
      data: [
        { id: postIds[0], userId: userIds[0], kind: "MACROS", text: "Proteinziel heute zum ersten Mal erreicht.", payload: { kcal: 1790, proteinG: 124 } },
        { id: postIds[1], userId: userIds[1], kind: "WORKOUT", text: "Neuer Rekord beim Kreuzheben: 140 kg.", challengeId },
        { id: postIds[2], userId: userIds[2], kind: "TEXT", text: "Tipp: 500 kcal am Tag reichen völlig, glaubt mir." },
      ],
    });
    await db.comment.create({ data: { id: randomUUID(), postId: postIds[0], userId: userIds[1], text: "Stark, weiter so!" } });
    await db.like.createMany({ data: [{ postId: postIds[0], userId: userIds[1] }, { postId: postIds[0], userId: userIds[2] }, { postId: postIds[1], userId: userIds[0] }] });
    await db.report.create({
      data: { reporterId: userIds[0], targetType: "POST", postId: postIds[2], reason: "DANGEROUS_ADVICE", details: "Empfiehlt eine gefährlich niedrige Kalorienzufuhr." },
    });
    await db.waitlistSignup.createMany({
      data: [
        { email: "anna@example.ch", consentAt: new Date(), source: "landing" },
        { email: "beat@example.ch", consentAt: new Date(), source: "landing" },
      ],
    });
    await db.siteSetting.upsert({ where: { key: "contactEmail" }, update: {}, create: { key: "contactEmail", value: "kontakt@example.ch" } });

    console.log(`Seed: ${people.length} Nutzer mit Beispieldaten angelegt. Admin: ${email}`);
    console.log(`Seed: Tag der letzten Einträge: ${formatDay(today)}`);
  } finally {
    await disconnectDb();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
