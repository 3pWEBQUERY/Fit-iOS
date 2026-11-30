/**
 * Nährwertberechnung. Dieselben Regeln gelten in der iOS-App
 * (apps/ios/Fit/Services/NutritionCalculator.swift).
 */

export const NUTRIENT_KEYS = [
  "kcal",
  "proteinG",
  "carbsG",
  "sugarG",
  "fatG",
  "saturatedFatG",
  "fiberG",
  "saltG",
] as const;

export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

/** Pflichtwerte eines Eintrags; die übrigen dürfen unbekannt (`null`) sein. */
export const REQUIRED_NUTRIENTS = ["kcal", "proteinG", "carbsG", "fatG"] as const;

/** Nährwerte pro 100 g. `null` bedeutet «unbekannt». */
export type NutrientsPer100g = { [K in NutrientKey]: number | null };

/** Nährwerte für eine konkrete Menge. */
export type NutrientTotals = {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  sugarG: number | null;
  saturatedFatG: number | null;
  fiberG: number | null;
  saltG: number | null;
};

const DECIMALS: Record<NutrientKey, number> = {
  kcal: 0,
  proteinG: 1,
  carbsG: 1,
  sugarG: 1,
  fatG: 1,
  saturatedFatG: 1,
  fiberG: 1,
  saltG: 2,
};

export function roundNutrient(key: NutrientKey, value: number): number {
  const factor = 10 ** DECIMALS[key];
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function isRequired(key: NutrientKey): boolean {
  return (REQUIRED_NUTRIENTS as readonly string[]).includes(key);
}

/** Nährwerte für `grams` Gramm eines Lebensmittels. */
export function computeTotals(per100g: NutrientsPer100g, grams: number): NutrientTotals {
  if (!Number.isFinite(grams) || grams < 0) {
    throw new RangeError("Die Menge muss eine Zahl grösser oder gleich 0 sein.");
  }
  const result: Record<string, number | null> = {};
  for (const key of NUTRIENT_KEYS) {
    const value = per100g[key];
    if (value === null || value === undefined) {
      result[key] = isRequired(key) ? 0 : null;
    } else {
      result[key] = roundNutrient(key, (value * grams) / 100);
    }
  }
  return result as NutrientTotals;
}

/**
 * Rechnet einen bestehenden Snapshot auf eine neue Menge um (z. B. wenn im
 * Admin nur die Gramm geändert werden und das Lebensmittel gleich bleibt).
 */
export function scaleTotals(
  totals: NutrientTotals,
  oldGrams: number,
  newGrams: number,
): NutrientTotals {
  if (!Number.isFinite(newGrams) || newGrams < 0) {
    throw new RangeError("Die Menge muss eine Zahl grösser oder gleich 0 sein.");
  }
  if (!(oldGrams > 0)) {
    throw new RangeError("Ohne bisherige Menge lässt sich nicht umrechnen.");
  }
  const factor = newGrams / oldGrams;
  const result: Record<string, number | null> = {};
  for (const key of NUTRIENT_KEYS) {
    const value = totals[key];
    result[key] = value === null ? null : roundNutrient(key, value * factor);
  }
  return result as NutrientTotals;
}

/** Summe mehrerer Snapshots. Ein unbekannter Wert zählt als 0. */
export function sumTotals(items: NutrientTotals[]): NutrientTotals {
  const result: Record<string, number | null> = {};
  for (const key of NUTRIENT_KEYS) {
    let sum = 0;
    let known = isRequired(key);
    for (const item of items) {
      const value = item[key];
      if (value !== null) {
        sum += value;
        known = true;
      }
    }
    result[key] = known ? roundNutrient(key, sum) : null;
  }
  return result as NutrientTotals;
}

export type RecipeIngredientInput = { grams: number; per100g: NutrientsPer100g };

/**
 * 100-g-Werte eines Rezepts aus seinen Zutaten. Liefert `null`, wenn das
 * Rezept kein Gewicht hat.
 */
export function recipePer100g(ingredients: RecipeIngredientInput[]): NutrientsPer100g | null {
  const totalGrams = ingredients.reduce((sum, item) => sum + item.grams, 0);
  if (!(totalGrams > 0)) return null;
  const totals = sumTotals(ingredients.map((item) => computeTotals(item.per100g, item.grams)));
  const result: Record<string, number | null> = {};
  for (const key of NUTRIENT_KEYS) {
    const value = totals[key];
    result[key] = value === null ? null : roundNutrient(key, (value * 100) / totalGrams);
  }
  return result as NutrientsPer100g;
}

/** Brennwert aus Makros (4/4/9 kcal pro Gramm). */
export function kcalFromMacros(proteinG: number, carbsG: number, fatG: number): number {
  return Math.round(proteinG * 4 + carbsG * 4 + fatG * 9);
}

export type Sex = "FEMALE" | "MALE" | "DIVERSE";
export type ActivityLevel = "SEDENTARY" | "LIGHT" | "MODERATE" | "ACTIVE" | "VERY_ACTIVE";
export type Goal = "LOSE" | "MAINTAIN" | "GAIN";

export const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  SEDENTARY: 1.2,
  LIGHT: 1.375,
  MODERATE: 1.55,
  ACTIVE: 1.725,
  VERY_ACTIVE: 1.9,
};

/** Untergrenzen für vorgeschlagene Kalorienziele (keine medizinische Beratung). */
export const CALORIE_FLOOR: Record<Sex, number> = { FEMALE: 1200, MALE: 1500, DIVERSE: 1350 };

const GOAL_ADJUSTMENT: Record<Goal, number> = { LOSE: -500, MAINTAIN: 0, GAIN: 300 };

/** Grundumsatz nach Mifflin-St Jeor in kcal pro Tag. */
export function basalMetabolicRate(input: {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  ageYears: number;
}): number {
  const base = 10 * input.weightKg + 6.25 * input.heightCm - 5 * input.ageYears;
  const offset = input.sex === "MALE" ? 5 : input.sex === "FEMALE" ? -161 : -78;
  return base + offset;
}

/** Vorschlag für das tägliche Kalorienziel, nie unter der Untergrenze. */
export function suggestCalorieGoal(input: {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  ageYears: number;
  activityLevel: ActivityLevel;
  goal: Goal;
}): { kcal: number; maintenanceKcal: number; flooredToMinimum: boolean } {
  const maintenance = basalMetabolicRate(input) * ACTIVITY_FACTORS[input.activityLevel];
  const target = maintenance + GOAL_ADJUSTMENT[input.goal];
  const floor = CALORIE_FLOOR[input.sex];
  const rounded = Math.round(target / 10) * 10;
  return {
    kcal: Math.max(rounded, floor),
    maintenanceKcal: Math.round(maintenance / 10) * 10,
    flooredToMinimum: rounded < floor,
  };
}

/** Makro-Vorschlag: 1,8 g Protein und 0,9 g Fett pro kg, Rest Kohlenhydrate. */
export function suggestMacroGoals(input: { calorieGoalKcal: number; weightKg: number }): {
  proteinG: number;
  carbsG: number;
  fatG: number;
} {
  const proteinG = Math.round(1.8 * input.weightKg);
  const fatG = Math.round(0.9 * input.weightKg);
  const remaining = input.calorieGoalKcal - proteinG * 4 - fatG * 9;
  return { proteinG, fatG, carbsG: Math.max(0, Math.round(remaining / 4)) };
}
