import Foundation

/// Eine Kennzahl der Tagesgrafik auf «Heute» (ein Blütenblatt).
struct DailyMetric: Equatable, Identifiable, Sendable {
    /// Reihenfolge = Reihenfolge der Blätter im Uhrzeigersinn. Sie ist auf die
    /// Farben abgestimmt: Nachbarn bleiben auch bei Farbsehschwäche unterscheidbar.
    enum Kind: String, CaseIterable, Sendable {
        case calories
        case protein
        case water
        case steps
        case training
        case activeEnergy
        case sleep
    }

    let kind: Kind
    /// Erreichter Wert in der Einheit der Kennzahl; `nil`, wenn es keine Daten
    /// gibt (z. B. Apple Health nicht freigegeben).
    let value: Double?
    /// Tagesziel; `nil`, wenn keines festgelegt ist.
    let goal: Double?

    var id: Kind { kind }

    /// `true`, wenn Wert und Ziel bekannt sind.
    var isAvailable: Bool { value != nil && (goal ?? 0) > 0 }

    /// Anteil am Ziel, 0…1. Ohne Wert oder Ziel 0.
    var progress: Double {
        guard let value, let goal, goal > 0, value.isFinite else { return 0 }
        return min(1, max(0, value / goal))
    }

    var isGoalReached: Bool { isAvailable && progress >= 1 }
}

enum DailyMetrics {
    static let stepGoal = 10_000.0
    static let activeEnergyGoalKcal = 400.0
    static let sleepGoalHours = 8.0

    /// Stellt die sieben Kennzahlen des Tages zusammen.
    /// - Parameters:
    ///   - completedSets/plannedSets: Sätze der heutigen Workouts.
    ///   - finishedWorkouts: heute abgeschlossene Workouts.
    static func make(
        summary: DaySummary,
        proteinGoalG: Int?,
        steps: Int?,
        activeEnergyKcal: Int?,
        sleepHours: Double?,
        completedSets: Int,
        plannedSets: Int,
        finishedWorkouts: Int
    ) -> [DailyMetric] {
        // Training: Anteil der erledigten Sätze; ein abgeschlossenes Workout zählt voll.
        let trainingGoal = Double(max(plannedSets, 1))
        let trainingValue = finishedWorkouts > 0 ? trainingGoal : Double(min(completedSets, plannedSets))

        return [
            DailyMetric(kind: .calories, value: summary.consumed.kcal, goal: summary.calorieGoal.map(Double.init)),
            DailyMetric(kind: .protein, value: summary.consumed.proteinG, goal: proteinGoalG.map(Double.init)),
            DailyMetric(kind: .water, value: Double(summary.waterMl), goal: Double(summary.waterGoalMl)),
            DailyMetric(kind: .steps, value: steps.map(Double.init), goal: stepGoal),
            DailyMetric(kind: .training, value: trainingValue, goal: trainingGoal),
            DailyMetric(kind: .activeEnergy, value: activeEnergyKcal.map(Double.init), goal: activeEnergyGoalKcal),
            DailyMetric(kind: .sleep, value: sleepHours, goal: sleepGoalHours),
        ]
    }

    /// Mittlerer Fortschritt über alle Kennzahlen mit Daten; `nil` ohne Daten.
    static func overallProgress(_ metrics: [DailyMetric]) -> Double? {
        let available = metrics.filter(\.isAvailable)
        guard !available.isEmpty else { return nil }
        return available.reduce(0) { $0 + $1.progress } / Double(available.count)
    }
}

/// Schlafdauer aus einzelnen Schlafphasen. Mehrere Quellen (Uhr und iPhone)
/// melden dieselbe Nacht doppelt; überlappende Abschnitte zählen nur einmal.
enum SleepCalculator {
    static func asleepHours(intervals: [(start: Date, end: Date)]) -> Double {
        let sorted = intervals.filter { $0.end > $0.start }.sorted { $0.start < $1.start }
        var total: TimeInterval = 0
        var current: (start: Date, end: Date)?
        for interval in sorted {
            if let open = current, interval.start <= open.end {
                current = (open.start, max(open.end, interval.end))
            } else {
                if let open = current { total += open.end.timeIntervalSince(open.start) }
                current = interval
            }
        }
        if let open = current { total += open.end.timeIntervalSince(open.start) }
        return total / 3600
    }
}
