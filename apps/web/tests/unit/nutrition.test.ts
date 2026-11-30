import { describe, expect, it } from "vitest";
import {
  basalMetabolicRate,
  computeTotals,
  kcalFromMacros,
  recipePer100g,
  scaleTotals,
  suggestCalorieGoal,
  suggestMacroGoals,
  sumTotals,
  type NutrientsPer100g,
} from "@/lib/nutrition";

const oats: NutrientsPer100g = {
  kcal: 372,
  proteinG: 13.5,
  carbsG: 58.7,
  sugarG: 0.7,
  fatG: 7,
  saturatedFatG: 1.3,
  fiberG: 10,
  saltG: 0.02,
};

const milk: NutrientsPer100g = {
  kcal: 64,
  proteinG: 3.3,
  carbsG: 4.8,
  sugarG: 4.8,
  fatG: 3.5,
  saturatedFatG: 2.3,
  fiberG: null,
  saltG: 0.1,
};

describe("computeTotals", () => {
  it("rechnet 100-g-Werte auf die Menge um und rundet sinnvoll", () => {
    expect(computeTotals(oats, 60)).toEqual({
      kcal: 223,
      proteinG: 8.1,
      carbsG: 35.2,
      sugarG: 0.4,
      fatG: 4.2,
      saturatedFatG: 0.8,
      fiberG: 6,
      saltG: 0.01,
    });
  });

  it("behält unbekannte optionale Werte als null und setzt Pflichtwerte auf 0", () => {
    const totals = computeTotals(
      {
        kcal: null,
        proteinG: null,
        carbsG: 10,
        sugarG: null,
        fatG: null,
        saturatedFatG: null,
        fiberG: null,
        saltG: null,
      },
      50,
    );
    expect(totals).toMatchObject({ kcal: 0, proteinG: 0, carbsG: 5, fatG: 0 });
    expect(totals.sugarG).toBeNull();
    expect(totals.fiberG).toBeNull();
  });

  it("liefert für 0 g lauter Nullen und lehnt negative Mengen ab", () => {
    expect(computeTotals(oats, 0).kcal).toBe(0);
    expect(() => computeTotals(oats, -1)).toThrow(RangeError);
    expect(() => computeTotals(oats, Number.NaN)).toThrow(RangeError);
  });
});

describe("scaleTotals", () => {
  it("skaliert einen Snapshot auf eine neue Menge", () => {
    const original = computeTotals(oats, 60);
    const scaled = scaleTotals(original, 60, 120);
    expect(scaled.kcal).toBe(446);
    expect(scaled.proteinG).toBe(16.2);
    expect(scaled.fiberG).toBe(12);
  });

  it("lässt unbekannte Werte unbekannt", () => {
    const scaled = scaleTotals(computeTotals(milk, 200), 200, 100);
    expect(scaled.fiberG).toBeNull();
    expect(scaled.kcal).toBe(64);
  });

  it("verweigert das Umrechnen ohne bisherige Menge", () => {
    expect(() => scaleTotals(computeTotals(oats, 60), 0, 100)).toThrow(RangeError);
  });
});

describe("sumTotals", () => {
  it("addiert Einträge und behandelt unbekannte Werte als 0", () => {
    const sum = sumTotals([computeTotals(oats, 60), computeTotals(milk, 200)]);
    expect(sum.kcal).toBe(223 + 128);
    expect(sum.proteinG).toBe(14.7);
    expect(sum.fiberG).toBe(6);
  });

  it("liefert für eine leere Liste 0 bei Pflichtwerten und null bei optionalen", () => {
    expect(sumTotals([])).toEqual({
      kcal: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
      sugarG: null,
      saturatedFatG: null,
      fiberG: null,
      saltG: null,
    });
  });
});

describe("recipePer100g", () => {
  it("berechnet die 100-g-Werte eines Rezepts aus den Zutaten", () => {
    const per100 = recipePer100g([
      { grams: 60, per100g: oats },
      { grams: 200, per100g: milk },
    ]);
    expect(per100).not.toBeNull();
    // (223 + 128) kcal auf 260 g
    expect(per100?.kcal).toBe(135);
    expect(per100?.proteinG).toBe(5.7);
  });

  it("liefert null für ein Rezept ohne Gewicht", () => {
    expect(recipePer100g([])).toBeNull();
  });
});

describe("Kalorienziel", () => {
  it("berechnet den Grundumsatz nach Mifflin-St Jeor", () => {
    expect(basalMetabolicRate({ sex: "MALE", weightKg: 80, heightCm: 180, ageYears: 30 })).toBe(1780);
    expect(basalMetabolicRate({ sex: "FEMALE", weightKg: 65, heightCm: 168, ageYears: 35 })).toBe(
      1364,
    );
  });

  it("schlägt ein Ziel aus Aktivität und Ziel vor", () => {
    const suggestion = suggestCalorieGoal({
      sex: "MALE",
      weightKg: 80,
      heightCm: 180,
      ageYears: 30,
      activityLevel: "MODERATE",
      goal: "LOSE",
    });
    expect(suggestion.maintenanceKcal).toBe(2760);
    expect(suggestion.kcal).toBe(2260);
    expect(suggestion.flooredToMinimum).toBe(false);
  });

  it("unterschreitet nie die Untergrenze", () => {
    const suggestion = suggestCalorieGoal({
      sex: "FEMALE",
      weightKg: 45,
      heightCm: 150,
      ageYears: 70,
      activityLevel: "SEDENTARY",
      goal: "LOSE",
    });
    expect(suggestion.kcal).toBe(1200);
    expect(suggestion.flooredToMinimum).toBe(true);
  });

  it("verteilt die Makros und rechnet sie in kcal zurück", () => {
    const macros = suggestMacroGoals({ calorieGoalKcal: 2260, weightKg: 80 });
    expect(macros).toEqual({ proteinG: 144, fatG: 72, carbsG: 259 });
    expect(kcalFromMacros(macros.proteinG, macros.carbsG, macros.fatG)).toBe(2260);
  });
});
