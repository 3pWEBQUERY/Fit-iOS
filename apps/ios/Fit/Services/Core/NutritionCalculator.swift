import Foundation

/// Nährwertberechnung. Dieselben Regeln gelten im Backend
/// (`apps/web/src/lib/nutrition.ts`); die Tests prüfen dieselben Werte.
enum NutritionCalculator {
    enum CalculationError: Error, Equatable {
        case invalidAmount
        case missingPreviousAmount
    }

    private static func round(_ value: Double, decimals: Int) -> Double {
        let factor = pow(10, Double(decimals))
        return ((value + Double.ulpOfOne) * factor).rounded() / factor
    }

    static func roundKcal(_ value: Double) -> Double { round(value, decimals: 0) }
    static func roundGrams(_ value: Double) -> Double { round(value, decimals: 1) }
    static func roundSalt(_ value: Double) -> Double { round(value, decimals: 2) }

    /// Nährwerte für `grams` Gramm eines Lebensmittels.
    static func totals(per100g: NutrientsPer100g, grams: Double) throws -> NutrientTotals {
        guard grams.isFinite, grams >= 0 else { throw CalculationError.invalidAmount }
        let factor = grams / 100
        func optional(_ value: Double?, _ rounding: (Double) -> Double) -> Double? {
            value.map { rounding($0 * factor) }
        }
        return NutrientTotals(
            kcal: roundKcal((per100g.kcal ?? 0) * factor),
            proteinG: roundGrams((per100g.proteinG ?? 0) * factor),
            carbsG: roundGrams((per100g.carbsG ?? 0) * factor),
            fatG: roundGrams((per100g.fatG ?? 0) * factor),
            sugarG: optional(per100g.sugarG, roundGrams),
            saturatedFatG: optional(per100g.saturatedFatG, roundGrams),
            fiberG: optional(per100g.fiberG, roundGrams),
            saltG: optional(per100g.saltG, roundSalt)
        )
    }

    /// Rechnet einen bestehenden Snapshot auf eine neue Menge um.
    static func scale(_ totals: NutrientTotals, from oldGrams: Double, to newGrams: Double) throws -> NutrientTotals {
        guard newGrams.isFinite, newGrams >= 0 else { throw CalculationError.invalidAmount }
        guard oldGrams > 0 else { throw CalculationError.missingPreviousAmount }
        let factor = newGrams / oldGrams
        return NutrientTotals(
            kcal: roundKcal(totals.kcal * factor),
            proteinG: roundGrams(totals.proteinG * factor),
            carbsG: roundGrams(totals.carbsG * factor),
            fatG: roundGrams(totals.fatG * factor),
            sugarG: totals.sugarG.map { roundGrams($0 * factor) },
            saturatedFatG: totals.saturatedFatG.map { roundGrams($0 * factor) },
            fiberG: totals.fiberG.map { roundGrams($0 * factor) },
            saltG: totals.saltG.map { roundSalt($0 * factor) }
        )
    }

    /// Summe mehrerer Snapshots. Ein unbekannter Wert zählt als 0; sind alle
    /// unbekannt, bleibt die Summe unbekannt.
    static func sum(_ items: [NutrientTotals]) -> NutrientTotals {
        func optionalSum(_ keyPath: KeyPath<NutrientTotals, Double?>, _ rounding: (Double) -> Double) -> Double? {
            let known = items.compactMap { $0[keyPath: keyPath] }
            return known.isEmpty ? nil : rounding(known.reduce(0, +))
        }
        return NutrientTotals(
            kcal: roundKcal(items.reduce(0) { $0 + $1.kcal }),
            proteinG: roundGrams(items.reduce(0) { $0 + $1.proteinG }),
            carbsG: roundGrams(items.reduce(0) { $0 + $1.carbsG }),
            fatG: roundGrams(items.reduce(0) { $0 + $1.fatG }),
            sugarG: optionalSum(\.sugarG, roundGrams),
            saturatedFatG: optionalSum(\.saturatedFatG, roundGrams),
            fiberG: optionalSum(\.fiberG, roundGrams),
            saltG: optionalSum(\.saltG, roundSalt)
        )
    }

    /// 100-g-Werte eines Rezepts aus seinen Zutaten; `nil` ohne Gewicht.
    static func recipePer100g(ingredients: [(grams: Double, per100g: NutrientsPer100g)]) -> NutrientsPer100g? {
        let totalGrams = ingredients.reduce(0) { $0 + $1.grams }
        guard totalGrams > 0 else { return nil }
        let parts = ingredients.compactMap { try? totals(per100g: $0.per100g, grams: $0.grams) }
        let total = sum(parts)
        let factor = 100 / totalGrams
        return NutrientsPer100g(
            kcal: roundKcal(total.kcal * factor),
            proteinG: roundGrams(total.proteinG * factor),
            carbsG: roundGrams(total.carbsG * factor),
            sugarG: total.sugarG.map { roundGrams($0 * factor) },
            fatG: roundGrams(total.fatG * factor),
            saturatedFatG: total.saturatedFatG.map { roundGrams($0 * factor) },
            fiberG: total.fiberG.map { roundGrams($0 * factor) },
            saltG: total.saltG.map { roundSalt($0 * factor) }
        )
    }

    /// Brennwert aus Makros (4/4/9 kcal pro Gramm).
    static func kcal(proteinG: Double, carbsG: Double, fatG: Double) -> Double {
        (proteinG * 4 + carbsG * 4 + fatG * 9).rounded()
    }
}

/// Vorschlag für das Kalorienziel nach Mifflin-St Jeor. Keine medizinische
/// Beratung; das Ergebnis unterschreitet nie eine Untergrenze.
enum CalorieGoalCalculator {
    struct Suggestion: Equatable, Sendable {
        /// Vorgeschlagenes Tagesziel in kcal.
        let kcal: Int
        /// Geschätzter Erhaltungsbedarf in kcal.
        let maintenanceKcal: Int
        /// `true`, wenn das Ziel auf die Untergrenze angehoben wurde.
        let flooredToMinimum: Bool
    }

    struct MacroGoals: Equatable, Sendable {
        let proteinG: Int
        let carbsG: Int
        let fatG: Int
    }

    static func floor(for sex: Sex) -> Int {
        switch sex {
        case .female: return 1200
        case .male: return 1500
        case .diverse: return 1350
        }
    }

    /// Grundumsatz in kcal pro Tag.
    static func basalMetabolicRate(sex: Sex, weightKg: Double, heightCm: Double, ageYears: Int) -> Double {
        let base = 10 * weightKg + 6.25 * heightCm - 5 * Double(ageYears)
        switch sex {
        case .male: return base + 5
        case .female: return base - 161
        case .diverse: return base - 78
        }
    }

    static func suggest(
        sex: Sex,
        weightKg: Double,
        heightCm: Double,
        ageYears: Int,
        activity: ActivityLevel,
        goal: Goal
    ) -> Suggestion {
        let maintenance = basalMetabolicRate(sex: sex, weightKg: weightKg, heightCm: heightCm, ageYears: ageYears)
            * activity.factor
        let target = maintenance + goal.calorieAdjustment
        let rounded = Int((target / 10).rounded()) * 10
        let minimum = floor(for: sex)
        return Suggestion(
            kcal: max(rounded, minimum),
            maintenanceKcal: Int((maintenance / 10).rounded()) * 10,
            flooredToMinimum: rounded < minimum
        )
    }

    /// 1,8 g Protein und 0,9 g Fett pro kg Körpergewicht, Rest Kohlenhydrate.
    static func macroGoals(calorieGoalKcal: Int, weightKg: Double) -> MacroGoals {
        let protein = Int((1.8 * weightKg).rounded())
        let fat = Int((0.9 * weightKg).rounded())
        let remaining = Double(calorieGoalKcal - protein * 4 - fat * 9)
        return MacroGoals(proteinG: protein, carbsG: max(0, Int((remaining / 4).rounded())), fatG: fat)
    }

    /// Wasserziel: rund 33 ml pro kg, auf 250 ml gerundet, zwischen 1,5 und 4 l.
    static func waterGoalMl(weightKg: Double) -> Int {
        let raw = (weightKg * 33 / 250).rounded() * 250
        return Int(min(max(raw, 1500), 4000))
    }
}
