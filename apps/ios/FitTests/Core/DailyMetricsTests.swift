import Foundation
import XCTest
#if canImport(Fit)
@testable import Fit
#else
@testable import FitCore
#endif

final class DailyMetricsTests: XCTestCase {
    private func summary(kcal: Double = 1340, protein: Double = 90, waterMl: Int = 1500) -> DaySummary {
        DaySummary(
            consumed: NutrientTotals(kcal: kcal, proteinG: protein, carbsG: 100, fatG: 40),
            calorieGoal: 2680, waterMl: waterMl, waterGoalMl: 3000
        )
    }

    private func metric(_ kind: DailyMetric.Kind, in metrics: [DailyMetric]) -> DailyMetric {
        metrics.first { $0.kind == kind }!
    }

    func testBuildsSevenMetricsInFixedOrderWithProgress() {
        let metrics = DailyMetrics.make(
            summary: summary(), proteinGoalG: 180, steps: 5000, activeEnergyKcal: 600, sleepHours: 6,
            completedSets: 3, plannedSets: 12, finishedWorkouts: 0
        )
        XCTAssertEqual(metrics.map(\.kind), DailyMetric.Kind.allCases)
        XCTAssertEqual(metric(.calories, in: metrics).progress, 0.5, accuracy: 0.0001)
        XCTAssertEqual(metric(.protein, in: metrics).progress, 0.5, accuracy: 0.0001)
        XCTAssertEqual(metric(.water, in: metrics).progress, 0.5, accuracy: 0.0001)
        XCTAssertEqual(metric(.steps, in: metrics).progress, 0.5, accuracy: 0.0001)
        XCTAssertEqual(metric(.training, in: metrics).progress, 0.25, accuracy: 0.0001)
        // Über dem Ziel wird bei 1 gekappt.
        XCTAssertEqual(metric(.activeEnergy, in: metrics).progress, 1)
        XCTAssertTrue(metric(.activeEnergy, in: metrics).isGoalReached)
        XCTAssertEqual(metric(.sleep, in: metrics).progress, 0.75, accuracy: 0.0001)
    }

    func testMissingHealthDataIsUnavailableNotZeroProgressInTheAverage() throws {
        let metrics = DailyMetrics.make(
            summary: summary(), proteinGoalG: nil, steps: nil, activeEnergyKcal: nil, sleepHours: nil,
            completedSets: 0, plannedSets: 0, finishedWorkouts: 0
        )
        XCTAssertFalse(metric(.steps, in: metrics).isAvailable)
        XCTAssertFalse(metric(.sleep, in: metrics).isAvailable)
        XCTAssertFalse(metric(.protein, in: metrics).isAvailable, "Ohne Proteinziel gibt es keinen Anteil")
        XCTAssertEqual(metric(.steps, in: metrics).progress, 0)
        // Im Mittel zählen nur Kalorien, Wasser und Training (0 von 1).
        let overall = try XCTUnwrap(DailyMetrics.overallProgress(metrics))
        XCTAssertEqual(overall, (0.5 + 0.5 + 0) / 3, accuracy: 0.0001)
    }

    func testConnectedHealthWithoutActiveEnergyEstimatesFromSteps() {
        // Health verbunden, Schritte da, aber keine Aktivkalorien (z. B. ohne Apple Watch).
        let metrics = DailyMetrics.make(
            summary: summary(), proteinGoalG: 180, healthConnected: true, steps: 8000, activeEnergyKcal: nil,
            sleepHours: nil, weightKg: 70, heightCm: 170, completedSets: 0, plannedSets: 0, finishedWorkouts: 0
        )
        let energy = metric(.activeEnergy, in: metrics)
        // 8000 Schritte × 0,7055 m = 5,644 km × 70 kg × 0,5 kcal ≈ 198 kcal.
        XCTAssertEqual(energy.value, 198)
        XCTAssertEqual(energy.note, .estimated)
        XCTAssertTrue(energy.isAvailable)
        XCTAssertEqual(metric(.sleep, in: metrics).note, .noData)
        XCTAssertNil(metric(.steps, in: metrics).note)

        // Ein echter Wert aus Health hat Vorrang und trägt keinen Hinweis.
        let measured = DailyMetrics.make(
            summary: summary(), proteinGoalG: 180, healthConnected: true, steps: 8000, activeEnergyKcal: 310,
            sleepHours: 7, weightKg: 70, heightCm: 170, completedSets: 0, plannedSets: 0, finishedWorkouts: 0
        )
        XCTAssertEqual(metric(.activeEnergy, in: measured).value, 310)
        XCTAssertNil(metric(.activeEnergy, in: measured).note)
    }

    func testHealthSwitchedOffIsNamedAsSuchAndNeverEstimated() {
        let metrics = DailyMetrics.make(
            summary: summary(), proteinGoalG: 180, healthConnected: false, steps: nil, activeEnergyKcal: nil,
            sleepHours: nil, weightKg: 70, heightCm: 170, completedSets: 0, plannedSets: 0, finishedWorkouts: 0
        )
        for kind in [DailyMetric.Kind.steps, .activeEnergy, .sleep] {
            XCTAssertEqual(metric(kind, in: metrics).note, .healthOff)
            XCTAssertFalse(metric(kind, in: metrics).isAvailable)
        }
        // Ohne Gewicht oder ohne Schritte gibt es keine Schätzung.
        XCTAssertNil(ActiveEnergyEstimator.kcal(steps: 5000, weightKg: 0, heightCm: 170))
        let noSteps = DailyMetrics.make(
            summary: summary(), proteinGoalG: 180, healthConnected: true, steps: nil, activeEnergyKcal: nil,
            sleepHours: nil, weightKg: 70, heightCm: 170, completedSets: 0, plannedSets: 0, finishedWorkouts: 0
        )
        XCTAssertEqual(metric(.activeEnergy, in: noSteps).note, .noData)
        XCTAssertNil(metric(.activeEnergy, in: noSteps).value)
    }

    func testFinishedWorkoutCountsAsFullTraining() {
        let metrics = DailyMetrics.make(
            summary: summary(), proteinGoalG: 180, steps: nil, activeEnergyKcal: nil, sleepHours: nil,
            completedSets: 4, plannedSets: 9, finishedWorkouts: 1
        )
        XCTAssertEqual(metric(.training, in: metrics).progress, 1)
        let without = DailyMetrics.make(
            summary: summary(), proteinGoalG: 180, steps: nil, activeEnergyKcal: nil, sleepHours: nil,
            completedSets: 0, plannedSets: 0, finishedWorkouts: 1
        )
        XCTAssertEqual(metric(.training, in: without).progress, 1)
    }

    func testOverallProgressIsNilWithoutAnyGoal() {
        let empty = [DailyMetric(kind: .steps, value: nil, goal: 10_000), DailyMetric(kind: .calories, value: 100, goal: nil)]
        XCTAssertNil(DailyMetrics.overallProgress(empty))
    }

    func testSleepMergesOverlappingStagesFromSeveralSources() {
        let base = Date(timeIntervalSince1970: 1_800_000_000)
        func hours(_ value: Double) -> Date { base.addingTimeInterval(value * 3600) }
        let intervals: [(start: Date, end: Date)] = [
            (hours(0), hours(2)),       // Uhr: Kernschlaf
            (hours(1), hours(3)),       // iPhone: überlappt
            (hours(3), hours(4.5)),     // schliesst direkt an
            (hours(6), hours(7)),       // nach einer Wachphase
            (hours(8), hours(8)),       // leer
        ]
        XCTAssertEqual(SleepCalculator.asleepHours(intervals: intervals), 5.5, accuracy: 0.0001)
        XCTAssertEqual(SleepCalculator.asleepHours(intervals: []), 0)
    }
}
