import { execFileSync } from "node:child_process";
import { hash } from "@node-rs/argon2";
import pg from "pg";
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  DUEL_ID,
  E2E_DATABASE_URL,
  ENTRY_ID,
  OATS_ID,
  OPPONENT_ID,
  QUARK_ID,
  USER_ID,
} from "./constants";

/** Migriert die E2E-Datenbank und legt einen definierten Ausgangszustand an. */
export default async function globalSetup() {
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL },
    stdio: "pipe",
  });

  const client = new pg.Client({ connectionString: E2E_DATABASE_URL });
  await client.connect();
  try {
    const tables = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'",
    );
    await client.query(
      `TRUNCATE TABLE ${tables.rows.map((row) => `"${row.tablename}"`).join(", ")} CASCADE`,
    );

    const passwordHash = await hash(ADMIN_PASSWORD, {
      algorithm: 2,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    await client.query(
      `INSERT INTO "AdminUser" ("id", "email", "name", "passwordHash", "updatedAt")
       VALUES (gen_random_uuid(), $1, 'E2E-Admin', $2, now())`,
      [ADMIN_EMAIL, passwordHash],
    );
    await client.query(
      `INSERT INTO "User" ("id", "displayName", "updatedAt") VALUES ($1, 'Lena Testerin', now())`,
      [USER_ID],
    );
    await client.query(
      `INSERT INTO "Food" ("id", "source", "name", "brand", "verified", "kcal", "proteinG", "carbsG",
                           "sugarG", "fatG", "saturatedFatG", "fiberG", "saltG", "updatedAt")
       VALUES ($1, 'ADMIN', 'Haferflocken zart', 'Migros', true, 372, 13.5, 58.7, 0.7, 7, 1.3, 10, 0.02, now()),
              ($2, 'ADMIN', 'Magerquark', 'Coop', true, 67, 12, 4, 4, 0.2, 0.1, 0, 0.1, now())`,
      [OATS_ID, QUARK_ID],
    );
    // 60 g Haferflocken zum Frühstück.
    await client.query(
      `INSERT INTO "FoodEntry" ("id", "userId", "date", "meal", "foodId", "grams", "foodName", "brand",
                                "kcal", "proteinG", "carbsG", "sugarG", "fatG", "saturatedFatG",
                                "fiberG", "saltG", "updatedAt")
       VALUES ($1, $2, CURRENT_DATE, 'BREAKFAST', $3, 60, 'Haferflocken zart', 'Migros',
               223, 8.1, 35.2, 0.4, 4.2, 0.8, 6, 0.01, now())`,
      [ENTRY_ID, USER_ID, OATS_ID],
    );
    await client.query(
      `INSERT INTO "FoodEntry" ("id", "userId", "date", "meal", "foodId", "grams", "foodName",
                                "kcal", "proteinG", "carbsG", "fatG", "updatedAt")
       VALUES (gen_random_uuid(), $1, CURRENT_DATE, 'DINNER', $2, 250, 'Magerquark',
               168, 30, 10, 0.5, now())`,
      [USER_ID, QUARK_ID],
    );
    // Community: ein zweites Konto, das Lena folgt und mit ihr im Wettkampf steht.
    await client.query(
      `INSERT INTO "User" ("id", "displayName", "updatedAt") VALUES ($1, 'Marco Gegner', now())`,
      [OPPONENT_ID],
    );
    await client.query(`INSERT INTO "Follow" ("followerId", "followingId") VALUES ($1, $2)`, [
      OPPONENT_ID,
      USER_ID,
    ]);
    await client.query(
      `INSERT INTO "Achievement" ("id", "userId", "key", "unlockedAt", "updatedAt")
       VALUES (gen_random_uuid(), $1, 'first_workout', now(), now())`,
      [USER_ID],
    );
    await client.query(
      `INSERT INTO "Duel" ("id", "creatorId", "opponentId", "metric", "startDate", "endDate",
                           "status", "respondedAt", "updatedAt")
       VALUES ($1, $2, $3, 'WORKOUTS', CURRENT_DATE, CURRENT_DATE + 6, 'ACTIVE', now(), now())`,
      [DUEL_ID, USER_ID, OPPONENT_ID],
    );
    await client.query(
      `INSERT INTO "PushDevice" ("id", "userId", "token", "environment")
       VALUES (gen_random_uuid(), $1, $2, 'SANDBOX')`,
      [USER_ID, "ab".repeat(32)],
    );
  } finally {
    await client.end();
  }
}
