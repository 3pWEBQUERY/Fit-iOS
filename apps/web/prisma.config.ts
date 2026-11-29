import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 lädt .env nicht mehr selbst. Lokal übernimmt das Node (>= 22),
// auf Railway kommen die Variablen aus der Umgebung.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // `prisma generate` braucht keine Datenbank; darum kein harter Fehler,
    // wenn die Variable beim Build fehlt.
    url: process.env.DATABASE_URL ?? "",
  },
});
