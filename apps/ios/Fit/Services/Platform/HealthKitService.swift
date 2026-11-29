import Foundation
import HealthKit
import Observation

/// Kapselt Apple Health: Schritte, Aktivkalorien und Gewicht lesen, Gewicht
/// schreiben. Die gelesenen Werte bleiben auf dem Gerät und werden nie an den
/// Server übertragen.
@MainActor
@Observable
final class HealthKitService {
    struct Snapshot: Equatable {
        var steps: Int?
        var activeEnergyKcal: Int?
        var latestWeightKg: Double?
        /// Schlaf der letzten Nacht in Stunden.
        var sleepHours: Double?
    }

    private(set) var today = Snapshot()
    private(set) var isAuthorizationRequested = false

    private let store: HKHealthStore?

    init() {
        store = HKHealthStore.isHealthDataAvailable() ? HKHealthStore() : nil
    }

    var isAvailable: Bool { store != nil }

    private var readTypes: Set<HKObjectType> {
        [
            HKQuantityType(.stepCount),
            HKQuantityType(.activeEnergyBurned),
            HKQuantityType(.bodyMass),
            HKCategoryType(.sleepAnalysis),
        ]
    }

    private var writeTypes: Set<HKSampleType> { [HKQuantityType(.bodyMass)] }

    /// Fragt den Zugriff an. Liefert `false`, wenn Health nicht verfügbar ist
    /// oder die Anfrage scheitert. Ob Lesen erlaubt wurde, verrät iOS nicht.
    @discardableResult
    func requestAuthorization() async -> Bool {
        guard let store else { return false }
        do {
            try await store.requestAuthorization(toShare: writeTypes, read: readTypes)
            isAuthorizationRequested = true
            await refresh()
            return true
        } catch {
            return false
        }
    }

    /// Liest die heutigen Werte neu.
    func refresh(now: Date = Date()) async {
        guard let store else { return }
        // Kommt ein neuer Datentyp dazu (z. B. Schlaf), fragt iOS einmal nach.
        if (try? await store.statusForAuthorizationRequest(toShare: writeTypes, read: readTypes)) == .shouldRequest {
            try? await store.requestAuthorization(toShare: writeTypes, read: readTypes)
            isAuthorizationRequested = true
        }
        let start = Calendar.current.startOfDay(for: now)
        async let steps = sum(.stepCount, unit: .count(), from: start, to: now, store: store)
        async let energy = sum(.activeEnergyBurned, unit: .kilocalorie(), from: start, to: now, store: store)
        async let weight = latestWeight(store: store)
        async let sleep = sleepHours(endingAt: now, store: store)
        let (stepValue, energyValue, weightValue, sleepValue) = await (steps, energy, weight, sleep)
        today = Snapshot(
            steps: stepValue.map { Int($0.rounded()) },
            activeEnergyKcal: energyValue.map { Int($0.rounded()) },
            latestWeightKg: weightValue,
            sleepHours: sleepValue
        )
    }

    /// Schlaf der letzten Nacht: Schlafphasen seit gestern 18 Uhr. `nil`, wenn
    /// keine Daten vorliegen oder der Zugriff nicht erlaubt ist.
    private func sleepHours(endingAt now: Date, store: HKHealthStore) async -> Double? {
        let calendar = Calendar.current
        let startOfToday = calendar.startOfDay(for: now)
        guard let start = calendar.date(byAdding: .hour, value: -6, to: startOfToday) else { return nil }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: now, options: [])
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        return await withCheckedContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: HKCategoryType(.sleepAnalysis),
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: nil
            ) { _, samples, _ in
                let intervals = (samples ?? [])
                    .compactMap { $0 as? HKCategorySample }
                    .filter { asleep.contains($0.value) }
                    .map { (start: max($0.startDate, start), end: min($0.endDate, now)) }
                let hours = SleepCalculator.asleepHours(intervals: intervals)
                continuation.resume(returning: hours > 0 ? hours : nil)
            }
            store.execute(query)
        }
    }

    private func sum(
        _ identifier: HKQuantityTypeIdentifier,
        unit: HKUnit,
        from start: Date,
        to end: Date,
        store: HKHealthStore
    ) async -> Double? {
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
        return await withCheckedContinuation { continuation in
            let query = HKStatisticsQuery(
                quantityType: HKQuantityType(identifier),
                quantitySamplePredicate: predicate,
                options: .cumulativeSum
            ) { _, statistics, _ in
                continuation.resume(returning: statistics?.sumQuantity()?.doubleValue(for: unit))
            }
            store.execute(query)
        }
    }

    private func latestWeight(store: HKHealthStore) async -> Double? {
        await withCheckedContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: HKQuantityType(.bodyMass),
                predicate: nil,
                limit: 1,
                sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)]
            ) { _, samples, _ in
                let sample = samples?.first as? HKQuantitySample
                continuation.resume(returning: sample?.quantity.doubleValue(for: .gramUnit(with: .kilo)))
            }
            store.execute(query)
        }
    }

    /// Schreibt ein in der App erfasstes Gewicht nach Apple Health.
    func saveWeight(_ kilograms: Double, at date: Date) async {
        guard let store else { return }
        let type = HKQuantityType(.bodyMass)
        guard store.authorizationStatus(for: type) == .sharingAuthorized else { return }
        let sample = HKQuantitySample(
            type: type,
            quantity: HKQuantity(unit: .gramUnit(with: .kilo), doubleValue: kilograms),
            start: date,
            end: date
        )
        try? await store.save(sample)
        today.latestWeightKg = kilograms
    }
}
