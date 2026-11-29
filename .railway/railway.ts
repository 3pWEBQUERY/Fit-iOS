/**
 * Railway Infrastructure as Code.
 * Doku: https://docs.railway.com/infrastructure-as-code/reference
 *
 *   railway link                 # Projekt «fit» und Environment wählen
 *   railway config plan          # Änderungen anzeigen
 *   railway config apply         # Änderungen anwenden
 *
 * Die Datei beschreibt beide Environments (`production`, `staging`); Unterschiede
 * hängen an `ctx.environment`. Secrets stehen nie hier: `preserve()` behält den
 * in Railway gesetzten Wert.
 */
import {
  bucket,
  defineRailway,
  github,
  postgres,
  preserve,
  project,
  ref,
  service,
} from "railway/iac";

/** EU West (Amsterdam) für Dienste, `ams` für Buckets. */
const SERVICE_REGION = "europe-west4-drams3a";
const BUCKET_REGION = "ams";

const REPOSITORY = "3pWEBQUERY/Fit-iOS";

/**
 * Sobald eine eigene Domain vorhanden ist, hier eintragen. Sie wird dann an den
 * Service gehängt; die nötigen DNS-Einträge zeigt `railway domain`.
 */
const PRODUCTION_DOMAINS: string[] = [];

export default defineRailway((ctx) => {
  const production = ctx.environment === "production";

  // Volume-Backups (täglich und wöchentlich) sind am Volume-Mount des Dienstes
  // «Postgres» aktiviert. Der Datenbank-Helper kennt dafür kein Feld; die
  // Einstellung lebt in Railway und wird von `config apply` nicht angetastet.
  const db = postgres("Postgres", { region: SERVICE_REGION });
  const media = bucket("media", { region: BUCKET_REGION });

  const web = service("web", {
    source: github(REPOSITORY, {
      // Solange es keinen Release-Branch gibt, deployen beide Environments vom
      // Entwicklungs-Branch. Nach dem ersten Merge: production → "main".
      branch: "claude/serene-hawking-4bd4ro",
    }),
    build: {
      buildCommand: "pnpm --filter web build",
      // Nur Änderungen an der Web-App lösen ein Deployment aus, nicht an der iOS-App.
      watchPatterns: [
        "apps/web/**",
        "content/**",
        "package.json",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
      ],
    },
    start: "pnpm --filter web start",
    preDeploy: "pnpm --filter web predeploy",
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    replicas: { [SERVICE_REGION]: 1 },
    domains: production ? PRODUCTION_DOMAINS : [],
    env: {
      NODE_ENV: "production",
      DATABASE_URL: db.env.DATABASE_URL,
      BUCKET: ref(media, "BUCKET"),
      ACCESS_KEY_ID: ref(media, "ACCESS_KEY_ID"),
      SECRET_ACCESS_KEY: ref(media, "SECRET_ACCESS_KEY"),
      REGION: ref(media, "REGION"),
      ENDPOINT: ref(media, "ENDPOINT"),
      APP_URL: "https://${{RAILWAY_PUBLIC_DOMAIN}}",
      APPLE_BUNDLE_ID: "ch.3pwebquery.fit",
      CONTACT_EMAIL: "a.sulschani@icloud.com",
      ADMIN_EMAIL: "a.sulschani@icloud.com",
      ADMIN_PASSWORD: preserve(),
      // E-Mail-Versand für «Passwort vergessen» (Resend). Beide Werte werden in
      // Railway gesetzt; ohne sie ist das Zurücksetzen per E-Mail nicht verfügbar.
      RESEND_API_KEY: preserve(),
      MAIL_FROM: preserve(),
      // Push-Mitteilungen (APNs). Die drei Werte werden in Railway gesetzt; ohne
      // sie versendet der Server keine Mitteilungen.
      APNS_KEY_ID: preserve(),
      APNS_TEAM_ID: preserve(),
      APNS_PRIVATE_KEY: preserve(),
    },
  });

  return project("fit", {
    resources: [db, media, web],
  });
});
