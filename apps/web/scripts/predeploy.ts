/**
 * Läuft auf Railway als Pre-Deploy-Schritt nach `prisma migrate deploy`.
 * Alle Schritte sind idempotent.
 */
import { existsSync } from "node:fs";

for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

async function main() {
  const { db, disconnectDb } = await import("../src/lib/db");
  const { env, isStorageConfigured } = await import("../src/lib/env");
  const { syncBootstrapAdmin } = await import("../src/lib/auth/bootstrap-admin");
  const { importLibraryIfEmpty } = await import("../src/lib/content/library");
  const { configureBucketCors } = await import("../src/lib/storage");
  const { cleanupOrphanMedia } = await import("../src/lib/media");
  const { SITE_SETTING_KEYS } = await import("../src/lib/site-settings-keys");
  const { purgeStaleSessions } = await import("../src/lib/auth/session");
  const { purgeOldStoryViews } = await import("../src/lib/stories");

  try {
    const config = env();

    // 1. Admin-Konto aus ADMIN_EMAIL und ADMIN_PASSWORD anlegen oder, wenn
    //    die Variable geändert wurde, das Passwort übernehmen.
    const adminResult = await syncBootstrapAdmin(db, {
      email: config.ADMIN_EMAIL,
      password: config.ADMIN_PASSWORD,
    });
    if (adminResult === "created") {
      console.log(`Pre-Deploy: Admin ${config.ADMIN_EMAIL} angelegt.`);
    } else if (adminResult === "password_reset") {
      console.log(`Pre-Deploy: Passwort von ${config.ADMIN_EMAIL} aus ADMIN_PASSWORD übernommen.`);
    } else if (adminResult === "skipped" && (await db.adminUser.count()) === 0) {
      console.warn("Pre-Deploy: Kein Admin vorhanden und ADMIN_EMAIL/ADMIN_PASSWORD nicht gesetzt.");
    }

    // 2. Übungsbibliothek und Guides, falls noch leer.
    const imported = await importLibraryIfEmpty(db);
    if (imported.exercises || imported.guides) {
      console.log(
        `Pre-Deploy: ${imported.exercises} Übungen und ${imported.guides} Guides importiert.`,
      );
    }

    // 3. Kontaktadresse als Site-Einstellung vorbelegen.
    if (config.CONTACT_EMAIL) {
      await db.siteSetting.upsert({
        where: { key: SITE_SETTING_KEYS.contactEmail },
        update: {},
        create: { key: SITE_SETTING_KEYS.contactEmail, value: config.CONTACT_EMAIL },
      });
    }

    // 4. CORS für direkte Admin-Uploads in den Bucket.
    if (isStorageConfigured()) {
      try {
        await configureBucketCors([config.APP_URL]);
        console.log(`Pre-Deploy: Bucket-CORS für ${config.APP_URL} gesetzt.`);
      } catch (error) {
        console.error("Pre-Deploy: Bucket-CORS konnte nicht gesetzt werden.", error);
      }

      // 5. Verwaiste Uploads entfernen.
      try {
        const removed = await cleanupOrphanMedia();
        if (removed > 0) console.log(`Pre-Deploy: ${removed} verwaiste Uploads entfernt.`);
      } catch (error) {
        console.error("Pre-Deploy: Aufräumen verwaister Uploads fehlgeschlagen.", error);
      }
    }

    // 6. Längst abgelaufene oder widerrufene Sitzungen entfernen.
    const purged = await purgeStaleSessions();
    if (purged > 0) console.log(`Pre-Deploy: ${purged} alte Sitzungen entfernt.`);

    // 7. «Gesehen»-Einträge zu Beiträgen, die längst keine Story mehr sind.
    const views = await purgeOldStoryViews();
    if (views > 0) console.log(`Pre-Deploy: ${views} alte Story-Einträge entfernt.`);
  } finally {
    await disconnectDb();
  }
}

main().catch((error) => {
  console.error("Pre-Deploy fehlgeschlagen:", error);
  process.exit(1);
});
