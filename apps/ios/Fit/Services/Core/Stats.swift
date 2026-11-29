import Foundation

/// Auswertungen für «Heute» und «Fortschritt». Reine Funktionen über einfache
/// Werte, damit sie ohne SwiftData testbar sind.

struct DaySummary: Equatable, Sendable {
    let consumed: NutrientTotals
    let calorieGoal: Int?
    let waterMl: Int
    let waterGoalMl: Int

    /// Verbleibende kcal; negativ, wenn das Ziel überschritten ist.
    var remainingKcal: Int? {
        calorieGoal.map { $0 - Int(consumed.kcal.rounded()) }
    }

    /// Anteil des Kalorienziels (0…1, gekappt) für den Ring.
    var calorieProgress: Double {
        guard let calorieGoal, calorieGoal > 0 else { return 0 }
        return min(1, max(0, consumed.kcal / Double(calorieGoal)))
    }

    var isOverCalorieGoal: Bool {
        guard let calorieGoal else { return false }
        return consumed.kcal > Double(calorieGoal)
    }

    var waterProgress: Double {
        guard waterGoalMl > 0 else { return 0 }
        return min(1, Double(waterMl) / Double(waterGoalMl))
    }

    var waterGoalReached: Bool { waterGoalMl > 0 && waterMl >= waterGoalMl }
}

struct DayValue: Equatable, Identifiable, Sendable {
    let day: Day
    let value: Double

    var id: Day { day }
}

struct MacroShare: Equatable, Sendable {
    /// Anteile an den Makro-Kalorien (Summe 1, oder alle 0 ohne Daten).
    let protein: Double
    let carbs: Double
    let fat: Double
}

struct Streak: Equatable, Sendable {
    /// Aktuelle Serie bis heute (oder bis gestern, wenn heute noch offen ist).
    let current: Int
    let longest: Int
}

struct TrainingSetValue: Equatable, Sendable {
    let day: Day
    let reps: Int?
    let weightKg: Double?
    let completed: Bool

    var volume: Double {
        guard completed else { return 0 }
        return Double(reps ?? 0) * (weightKg ?? 0)
    }
}

enum StatsCalculator {
    static let defaultWaterGoalMl = 2000

    static func daySummary(
        entries: [NutrientTotals],
        waterAmountsMl: [Int],
        calorieGoal: Int?,
        waterGoalMl: Int?
    ) -> DaySummary {
        DaySummary(
            consumed: NutritionCalculator.sum(entries),
            calorieGoal: calorieGoal,
            waterMl: waterAmountsMl.reduce(0, +),
            waterGoalMl: waterGoalMl ?? defaultWaterGoalMl
        )
    }

    /// Serie aufeinanderfolgender Tage. Ist heute noch nichts erfasst, zählt
    /// die Serie bis gestern weiter (sie reisst erst nach einem ganzen Tag).
    static func streak(days: Set<Day>, today: Day) -> Streak {
        guard !days.isEmpty else { return Streak(current: 0, longest: 0) }

        var current = 0
        var cursor = days.contains(today) ? today : today.adding(days: -1)
        while days.contains(cursor) {
            current += 1
            cursor = cursor.adding(days: -1)
        }

        var longest = 0
        var run = 0
        var previous: Day?
        for day in days.sorted() {
            if let previous, previous.adding(days: 1) == day {
                run += 1
            } else {
                run = 1
            }
            longest = max(longest, run)
            previous = day
        }
        return Streak(current: current, longest: max(longest, current))
    }

    /// Tage, an denen die Summe das Ziel erreicht.
    static func daysReachingGoal(amountsByDay: [Day: Int], goal: Int) -> Set<Day> {
        guard goal > 0 else { return [] }
        return Set(amountsByDay.filter { $0.value >= goal }.keys)
    }

    /// Summe pro Tag für jeden Tag im Zeitraum (fehlende Tage mit 0).
    static func dailyTotals(values: [(day: Day, value: Double)], from start: Day, through end: Day) -> [DayValue] {
        var totals: [Day: Double] = [:]
        for item in values where item.day >= start && item.day <= end {
            totals[item.day, default: 0] += item.value
        }
        return start.through(end).map { DayValue(day: $0, value: totals[$0] ?? 0) }
    }

    /// Kalorienbilanz pro Tag: verzehrt minus Ziel. Tage ohne Einträge
    /// bleiben aussen vor, damit sie die Bilanz nicht verfälschen.
    static func calorieBalance(consumed: [DayValue], goal: Int) -> [DayValue] {
        consumed.filter { $0.value > 0 }.map { DayValue(day: $0.day, value: $0.value - Double(goal)) }
    }

    static func macroShare(_ totals: NutrientTotals) -> MacroShare {
        let protein = totals.proteinG * 4
        let carbs = totals.carbsG * 4
        let fat = totals.fatG * 9
        let sum = protein + carbs + fat
        guard sum > 0 else { return MacroShare(protein: 0, carbs: 0, fat: 0) }
        return MacroShare(protein: protein / sum, carbs: carbs / sum, fat: fat / sum)
    }

    /// Bewegtes Gewicht pro Tag (Wiederholungen × Gewicht abgeschlossener Sätze).
    static func trainingVolume(sets: [TrainingSetValue], from start: Day, through end: Day) -> [DayValue] {
        dailyTotals(values: sets.map { (day: $0.day, value: $0.volume) }, from: start, through: end)
    }

    /// Veränderung zwischen erstem und letztem Wert des Zeitraums.
    static func change(in values: [DayValue]) -> Double? {
        guard let first = values.first, let last = values.last, values.count > 1 else { return nil }
        return last.value - first.value
    }

    static func average(_ values: [DayValue]) -> Double? {
        guard !values.isEmpty else { return nil }
        return values.reduce(0) { $0 + $1.value } / Double(values.count)
    }
}
