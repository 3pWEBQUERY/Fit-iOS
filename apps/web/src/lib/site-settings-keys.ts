/** Schlüssel der Tabelle `SiteSetting`. */
export const SITE_SETTING_KEYS = {
  appStoreUrl: "appStoreUrl",
  contactEmail: "contactEmail",
  operatorName: "operatorName",
  operatorAddress: "operatorAddress",
} as const;

export type SiteSettingKey = (typeof SITE_SETTING_KEYS)[keyof typeof SITE_SETTING_KEYS];
