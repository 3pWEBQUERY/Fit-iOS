import { connection } from "next/server";
import { db } from "@/lib/db";
import { isStorageConfigured } from "@/lib/env";
import { checkBucket } from "@/lib/storage";

type CheckResult = "ok" | "error" | "not_configured";

/**
 * Healthcheck für Railway. Antwortet nur mit 200, wenn die Datenbank
 * erreichbar ist. Der Bucket-Status wird mitgeliefert, entscheidet aber nicht
 * über den Statuscode, damit eine Bucket-Störung kein Deployment blockiert.
 */
export async function GET() {
  await connection();

  let database: CheckResult = "ok";
  try {
    await db.$queryRaw`SELECT 1`;
  } catch (error) {
    database = "error";
    console.error("Healthcheck: Datenbank nicht erreichbar", error);
  }

  let storage: CheckResult = "not_configured";
  if (isStorageConfigured()) {
    try {
      await checkBucket();
      storage = "ok";
    } catch (error) {
      storage = "error";
      console.error("Healthcheck: Bucket nicht erreichbar", error);
    }
  }

  const healthy = database === "ok";
  return Response.json(
    { status: healthy ? "ok" : "error", database, storage },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
