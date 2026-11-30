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

    /// Was zu einem Wert aus Apple Health zu sagen ist.
    enum Note: Equatable, Sendable {
        /// Apple Health ist in der App nicht eingeschaltet.
        case healthOff
        /// Health ist verbunden, hat für heute aber nichts geliefert.
        case noData
        /// Der Wert stammt nicht aus Health, sondern ist aus den Schritten geschätzt.
        case estimated
    }

    let kind: Kind
    /// Erreichter Wert in der Einheit der Kennzahl; `nil`, wenn es keine Daten
    /// gibt (z. B. Apple Health nicht freigegeben).
    let value: Double?
    /// Tagesziel; `nil`, wenn keines festgelegt ist.
    let goal: Double?
    var note: Note? = nil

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
    ///   - healthConnected: Apple Health ist in der App eingeschaltet. iOS verrät
    ///     nicht, ob Lesen erlaubt wurde; ein fehlender Wert heisst dann «keine Daten».
    ///   - weightKg/heightCm: für die Schätzung der Aktivkalorien, falls Health
    ///     Schritte, aber keine Aktivkalorien liefert (z. B. ohne Apple Watch).
    ///   - completedSets/plannedSets: Sätze der heutigen Workouts.
    ///   - finishedWorkouts: heute abgeschlossene Workouts.
    static func make(
        summary: DaySummary,
        proteinGoalG: Int?,
        healthConnected: Bool = true,
        steps: Int?,
        activeEnergyKcal: Int?,
        sleepHours: Double?,
        weightKg: Double? = nil,
        heightCm: Double? = nil,
        completedSets: Int,
        plannedSets: Int,
        finishedWorkouts: Int
    ) -> [DailyMetric] {
        // Training: Anteil der erledigten Sätze; ein abgeschlossenes Workout zählt voll.
        let trainingGoal = Double(max(plannedSets, 1))
        let trainingValue = finishedWorkouts > 0 ? trainingGoal : Double(min(completedSets, plannedSets))
        let missing: DailyMetric.Note = healthConnected ? .noData : .healthOff

        var energy = DailyMetric(
            kind: .activeEnergy, value: activeEnergyKcal.map(Double.init), goal: activeEnergyGoalKcal,
            note: activeEnergyKcal == nil ? missing : nil
        )
        if activeEnergyKcal == nil, healthConnected, let steps, let weightKg,
           let estimate = ActiveEnergyEstimator.kcal(steps: steps, weightKg: weightKg, heightCm: heightCm) {
            energy = DailyMetric(kind: .activeEnergy, value: Double(estimate), goal: activeEnergyGoalKcal, note: .estimated)
        }

        return [
            DailyMetric(kind: .calories, value: summary.consumed.kcal, goal: summary.calorieGoal.map(Double.init)),
            DailyMetric(kind: .protein, value: summary.consumed.proteinG, goal: proteinGoalG.map(Double.init)),
            DailyMetric(kind: .water, value: Double(summary.waterMl), goal: Double(summary.waterGoalMl)),
            DailyMetric(kind: .steps, value: steps.map(Double.init), goal: stepGoal, note: steps == nil ? missing : nil),
            DailyMetric(kind: .training, value: trainingValue, goal: trainingGoal),
            energy,
            DailyMetric(kind: .sleep, value: sleepHours, goal: sleepGoalHours, note: sleepHours == nil ? missing : nil),
        ]
    }

    /// Mittlerer Fortschritt über alle Kennzahlen mit Daten; `nil` ohne Daten.
    static func overallProgress(_ metrics: [DailyMetric]) -> Double? {
        let available = metrics.filter(\.isAvailable)
        guard !available.isEmpty else { return nil }
        return available.reduce(0) { $0 + $1.progress } / Double(available.count)
    }
}

/// Schätzt die Aktivkalorien aus den Schritten, wenn Apple Health keine liefert.
/// Gehen kostet netto rund 0,5 kcal pro Kilogramm und Kilometer; die
/// Schrittlänge beträgt etwa 41,5 % der Körpergrösse (ohne Angabe 0,7 m).
enum ActiveEnergyEstimator {
    static func kcal(steps: Int, weightKg: Double, heightCm: Double?) -> Int? {
        guard steps >= 0, (30...300).contains(weightKg) else { return nil }
        let stepLengthM = heightCm.flatMap { (100...250).contains($0) ? $0 * 0.00415 : nil } ?? 0.7
        let kilometres = Double(steps) * stepLengthM / 1000
        return Int((kilometres * weightKg * 0.5).rounded())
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
