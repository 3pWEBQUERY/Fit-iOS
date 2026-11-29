/** Deutsche Bezeichnungen für Enum-Werte (Admin). */
export const MEAL_LABELS = {
  BREAKFAST: "Frühstück",
  LUNCH: "Mittagessen",
  DINNER: "Abendessen",
  SNACK: "Snacks",
} as const;

export const FOOD_SOURCE_LABELS = {
  OFF: "Open Food Facts",
  CUSTOM: "Eigenes (Nutzer)",
  ADMIN: "Admin",
} as const;

export const MUSCLE_GROUP_LABELS = {
  CHEST: "Brust",
  BACK: "Rücken",
  SHOULDERS: "Schultern",
  BICEPS: "Bizeps",
  TRICEPS: "Trizeps",
  FOREARMS: "Unterarme",
  CORE: "Rumpf",
  GLUTES: "Gesäss",
  QUADRICEPS: "Oberschenkel vorne",
  HAMSTRINGS: "Oberschenkel hinten",
  CALVES: "Waden",
  FULL_BODY: "Ganzkörper",
  CARDIO: "Ausdauer",
} as const;

export const GUIDE_CATEGORY_LABELS = {
  WEIGHT_LOSS: "Abnehmen",
  MUSCLE_GAIN: "Muskelaufbau",
  RECOVERY: "Regeneration",
  NUTRITION: "Ernährung",
} as const;

export const SEX_LABELS = { FEMALE: "Weiblich", MALE: "Männlich", DIVERSE: "Divers" } as const;

export const ACTIVITY_LABELS = {
  SEDENTARY: "Kaum aktiv",
  LIGHT: "Leicht aktiv",
  MODERATE: "Mässig aktiv",
  ACTIVE: "Sehr aktiv",
  VERY_ACTIVE: "Extrem aktiv",
} as const;

export const GOAL_LABELS = { LOSE: "Abnehmen", MAINTAIN: "Halten", GAIN: "Zunehmen" } as const;

export const POST_KIND_LABELS = {
  TEXT: "Text",
  MACROS: "Makros",
  WATER_STREAK: "Wasser-Streak",
  WEIGHT_MILESTONE: "Gewichts-Meilenstein",
  WORKOUT: "Workout",
  ACHIEVEMENT: "Erfolg",
  DUEL: "Wettkampf",
} as const;

export const CHALLENGE_METRIC_LABELS = {
  TRACKING_DAYS: "Tage mit Foodtracker-Eintrag",
  WATER_GOAL_DAYS: "Tage mit erreichtem Wasserziel",
  WORKOUTS: "Abgeschlossene Workouts",
  TRAINING_VOLUME_KG: "Trainingsvolumen in kg",
} as const;

export const DUEL_STATUS_LABELS = {
  PENDING: "Offen",
  ACTIVE: "Angenommen",
  DECLINED: "Abgelehnt",
  CANCELLED: "Zurückgezogen",
} as const;

export const STORY_SCOPE_LABELS = { FOLLOWING: "Gefolgte Konten", EVERYONE: "Alle" } as const;

export const PUSH_SCOPE_LABELS = {
  OFF: "Aus",
  FOLLOWING: "Gefolgte Konten",
  EVERYONE: "Alle",
} as const;

export const REPORT_REASON_LABELS = {
  SPAM: "Spam",
  HARASSMENT: "Belästigung",
  INAPPROPRIATE: "Unangemessen",
  DANGEROUS_ADVICE: "Gefährlicher Rat",
  OTHER: "Anderes",
} as const;

export const REPORT_STATUS_LABELS = {
  OPEN: "Offen",
  RESOLVED: "Erledigt",
  DISMISSED: "Abgewiesen",
} as const;

export const REPORT_TARGET_LABELS = { POST: "Beitrag", COMMENT: "Kommentar", USER: "Konto" } as const;

export function options<T extends Record<string, string>>(labels: T) {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

const numberFormatter = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });
const integerFormatter = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

/** Zahl mit höchstens einer Nachkommastelle, `–` für unbekannt. */
export function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined ? "–" : numberFormatter.format(value);
}

export function formatInteger(value: number | null | undefined): string {
  return value === null || value === undefined ? "–" : integerFormatter.format(value);
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}
