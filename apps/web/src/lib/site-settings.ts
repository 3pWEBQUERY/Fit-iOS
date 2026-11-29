import { db } from "@/lib/db";
import { SITE_SETTING_KEYS, type SiteSettingKey } from "@/lib/site-settings-keys";

export type SiteSettings = Record<SiteSettingKey, string | null>;

/** Alle Site-Einstellungen; fehlende Schlüssel sind `null`. */
export async function getSiteSettings(): Promise<SiteSettings> {
  const rows = await db.siteSetting.findMany();
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  const settings = {} as SiteSettings;
  for (const key of Object.values(SITE_SETTING_KEYS)) {
    const value = byKey.get(key)?.trim();
    settings[key] = value ? value : null;
  }
  return settings;
}
