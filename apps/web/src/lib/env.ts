import { z } from "zod";

const serverSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL fehlt"),
  APP_URL: z
    .string()
    .url()
    .transform((value) => value.replace(/\/+$/, ""))
    .default("http://localhost:3000"),
  CONTACT_EMAIL: z.string().email().optional(),
  APPLE_BUNDLE_ID: z.string().min(1).default("ch.3pwebquery.fit"),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(12).optional(),
  // E-Mail-Versand für «Passwort vergessen» (Resend, HTTPS-API). Ohne diese
  // Werte ist das Zurücksetzen per E-Mail nicht verfügbar.
  // Leere Werte (wie in .env.example) gelten als nicht gesetzt.
  RESEND_API_KEY: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  MAIL_FROM: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  // Push-Mitteilungen über den Apple Push Notification service (Schlüssel
  // «.p8» aus dem Apple-Developer-Konto). Ohne diese Werte versendet der
  // Server keine Mitteilungen. Leere Werte gelten als nicht gesetzt.
  APNS_KEY_ID: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  APNS_TEAM_ID: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  APNS_PRIVATE_KEY: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
});

const storageSchema = z.object({
  BUCKET: z.string().min(1),
  ACCESS_KEY_ID: z.string().min(1),
  SECRET_ACCESS_KEY: z.string().min(1),
  REGION: z.string().min(1).default("auto"),
  ENDPOINT: z.string().url(),
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export type ServerEnv = z.infer<typeof serverSchema>;
export type StorageEnv = z.infer<typeof storageSchema>;

let cachedServer: ServerEnv | undefined;
let cachedStorage: StorageEnv | undefined;

function describe(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
}

/**
 * Validierte Server-Umgebung. Wird erst beim ersten Zugriff gelesen, damit
 * `next build` ohne Datenbank-Variablen durchläuft.
 */
export function env(): ServerEnv {
  if (!cachedServer) {
    const parsed = serverSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Ungültige Umgebungsvariablen: ${describe(parsed.error)}`);
    }
    cachedServer = parsed.data;
  }
  return cachedServer;
}

/** Bucket-Konfiguration. Wirft, wenn der Bucket nicht konfiguriert ist. */
export function storageEnv(): StorageEnv {
  if (!cachedStorage) {
    const parsed = storageSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Bucket nicht konfiguriert: ${describe(parsed.error)}`);
    }
    cachedStorage = parsed.data;
  }
  return cachedStorage;
}

export function isStorageConfigured(): boolean {
  return storageSchema.safeParse(process.env).success;
}

/** Nur für Tests: verwirft die zwischengespeicherten Werte. */
export function resetEnvCache(): void {
  cachedServer = undefined;
  cachedStorage = undefined;
}
