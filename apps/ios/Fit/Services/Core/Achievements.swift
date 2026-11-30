import Foundation

/// Ein Erfolg, den man sich verdienen kann (Plakette).
struct AchievementDefinition: Equatable, Identifiable, Sendable {
    enum Tier: Int, Comparable, Sendable {
        case bronze
        case silver
        case gold

        static func < (lhs: Tier, rhs: Tier) -> Bool { lhs.rawValue < rhs.rawValue }
    }

    /// Stabiler Schlüssel; wird synchronisiert (`[a-z0-9_]`, 3 bis 40 Zeichen).
    let key: String
    let title: String
    /// Wofür es die Plakette gibt.
    let detail: String
    let systemImage: String
    let tier: Tier

    var id: String { key }
}

enum AchievementCatalog {
    static let all: [AchievementDefinition] = [
        .init(key: "first_meal", title: "Erster Bissen", detail: "Erste Mahlzeit erfasst", systemImage: "fork.knife", tier: .bronze),
        .init(key: "tracking_streak_3", title: "Dranbleiben", detail: "3 Tage in Folge Essen erfasst", systemImage: "calendar", tier: .bronze),
        .init(key: "tracking_streak_7", title: "Wochenheld", detail: "7 Tage in Folge Essen erfasst", systemImage: "calendar.badge.checkmark", tier: .silver),
        .init(key: "tracking_streak_30", title: "Monatsmeister", detail: "30 Tage in Folge Essen erfasst", systemImage: "calendar.badge.clock", tier: .gold),
        .init(key: "calorie_goal_day", title: "Punktlandung", detail: "Einen Tag lang das Kalorienziel getroffen", systemImage: "target", tier: .bronze),
        .init(key: "water_goal_first", title: "Gut getrunken", detail: "Wasserziel zum ersten Mal erreicht", systemImage: "drop.fill", tier: .bronze),
        .init(key: "water_streak_3", title: "Im Fluss", detail: "3 Tage in Folge das Wasserziel erreicht", systemImage: "drop.circle.fill", tier: .bronze),
        .init(key: "water_streak_7", title: "Quelle", detail: "7 Tage in Folge das Wasserziel erreicht", systemImage: "water.waves", tier: .silver),
        .init(key: "water_streak_30", title: "Wasserfall", detail: "30 Tage in Folge das Wasserziel erreicht", systemImage: "drop.triangle.fill", tier: .gold),
        .init(key: "first_workout", title: "Erstes Workout", detail: "Erstes Workout abgeschlossen", systemImage: "dumbbell.fill", tier: .bronze),
        .init(key: "workouts_10", title: "Routine", detail: "10 Workouts abgeschlossen", systemImage: "figure.strengthtraining.traditional", tier: .silver),
        .init(key: "workouts_50", title: "Eisern", detail: "50 Workouts abgeschlossen", systemImage: "trophy.fill", tier: .gold),
        .init(key: "volume_10t", title: "Zehn Tonnen", detail: "Insgesamt 10 000 kg bewegt", systemImage: "scalemass.fill", tier: .silver),
        .init(key: "volume_100t", title: "Hundert Tonnen", detail: "Insgesamt 100 000 kg bewegt", systemImage: "mountain.2.fill", tier: .gold),
        .init(key: "first_weight", title: "Auf der Waage", detail: "Erstes Gewicht erfasst", systemImage: "scalemass", tier: .bronze),
        .init(key: "weight_goal_reached", title: "Ziel erreicht", detail: "Dein Zielgewicht erreicht", systemImage: "flag.checkered", tier: .gold),
    ]

    static func definition(for key: String) -> AchievementDefinition? {
        all.first { $0.key == key }
    }
}

/// Daten, aus denen sich die Erfolge ergeben. Schlichte Werte, damit die
/// Auswertung ohne SwiftData testbar ist.
struct AchievementInput: Equatable, Sendable {
    var today: Day
    /// Kalorien pro Tag mit mindestens einem Foodtracker-Eintrag.
    var caloriesByDay: [Day: Double] = [:]
    var calorieGoal: Int?
    var waterByDay: [Day: Int] = [:]
    var waterGoalMl: Int = StatsCalculator.defaultWaterGoalMl
    var finishedWorkouts = 0
    /// Insgesamt bewegtes Gewicht (abgeschlossene Sätze).
    var totalVolumeKg = 0.0
    /// Letztes erfasstes Gewicht.
    var latestWeightKg: Double?
    var weightEntryCount = 0
    var weightGoalKg: Double?
    var goal: Goal?
}

enum AchievementEvaluator {
    /// Toleranz um das Kalorienziel für «Punktlandung».
    static let calorieTolerance = 0.1

    /// Schlüssel aller Erfolge, die mit diesen Daten verdient sind.
    static func earnedKeys(_ input: AchievementInput) -> Set<String> {
        var earned = Set<String>()

        let trackedDays = Set(input.caloriesByDay.keys)
        if !trackedDays.isEmpty { earned.insert("first_meal") }
        let tracking = StatsCalculator.streak(days: trackedDays, today: input.today).longest
        if tracking >= 3 { earned.insert("tracking_streak_3") }
        if tracking >= 7 { earned.insert("tracking_streak_7") }
        if tracking >= 30 { earned.insert("tracking_streak_30") }

        if let goal = input.calorieGoal, goal > 0 {
            let range = (Double(goal) * (1 - calorieTolerance))...(Double(goal) * (1 + calorieTolerance))
            if input.caloriesByDay.values.contains(where: { range.contains($0) }) {
                earned.insert("calorie_goal_day")
            }
        }

        let waterDays = StatsCalculator.daysReachingGoal(amountsByDay: input.waterByDay, goal: input.waterGoalMl)
        if !waterDays.isEmpty { earned.insert("water_goal_first") }
        let water = StatsCalculator.streak(days: waterDays, today: input.today).longest
        if water >= 3 { earned.insert("water_streak_3") }
        if water >= 7 { earned.insert("water_streak_7") }
        if water >= 30 { earned.insert("water_streak_30") }

        if input.finishedWorkouts >= 1 { earned.insert("first_workout") }
        if input.finishedWorkouts >= 10 { earned.insert("workouts_10") }
        if input.finishedWorkouts >= 50 { earned.insert("workouts_50") }
        if input.totalVolumeKg >= 10_000 { earned.insert("volume_10t") }
        if input.totalVolumeKg >= 100_000 { earned.insert("volume_100t") }

        if input.weightEntryCount >= 1 { earned.insert("first_weight") }
        if let latest = input.latestWeightKg, let target = input.weightGoalKg, let goal = input.goal {
            let reached: Bool
            switch goal {
            case .lose: reached = latest <= target
            case .gain: reached = latest >= target
            case .maintain: reached = abs(latest - target) <= 1
            }
            // Ein einzelner Eintrag am Ziel ist noch kein erreichtes Ziel.
            if reached, input.weightEntryCount >= 2 { earned.insert("weight_goal_reached") }
        }

        return earned
    }

    /// Welche der neu verdienten Erfolge gefeiert werden: höchstens `limit`,
    /// die wertvollsten zuerst, in der Reihenfolge des Katalogs.
    static func toCelebrate(newKeys: Set<String>, limit: Int = 3) -> [AchievementDefinition] {
        let definitions = AchievementCatalog.all.filter { newKeys.contains($0.key) }
        guard definitions.count > limit else { return definitions }
        let chosen = Set(definitions.sorted { $0.tier > $1.tier }.prefix(limit).map(\.key))
        return definitions.filter { chosen.contains($0.key) }
    }
}
