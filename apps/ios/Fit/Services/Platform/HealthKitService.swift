import Foundation
import HealthKit
import Observation

/// Kapselt Apple Health: Schritte, Aktivkalorien, Schlaf und Gewicht lesen,
/// Gewicht schreiben. Die gelesenen Werte bleiben auf dem Gerät und werden nie
/// an den Server übertragen.
///
/// Aktualisiert wird beim Start, bei der Rückkehr in den Vordergrund, sobald
/// Health neue Werte meldet (`startObserving`) und, solange «Heute» offen ist,
/// alle 30 Sekunden.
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

    /// Ergebnis einer Abfrage: Wert, keine Daten oder gescheitert (z. B.
    /// gesperrtes Gerät). Bei «gescheitert» bleibt der bisherige Wert stehen.
    private enum Reading<Value: Sendable>: Sendable {
        case value(Value)
        case empty
        case failed

        func resolved(keeping previous: Value?) -> Value? {
            switch self {
            case .value(let value): return value
            case .empty: return nil
            case .failed: return previous
            }
        }
    }

    private(set) var today = Snapshot()
    private(set) var isAuthorizationRequested = false

    private let store: HKHealthStore?
    @ObservationIgnored private var observers: [HKObserverQuery] = []
    @ObservationIgnored private var isRefreshing = false
    @ObservationIgnored private var refreshRequestedMeanwhile = false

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

    /// Liest die heutigen Werte neu. Mehrere Aufrufe zur selben Zeit (Health
    /// meldet oft mehrere Datentypen auf einmal) werden zu einem zusammengefasst.
    func refresh() async {
        guard let store else { return }
        if isRefreshing {
            refreshRequestedMeanwhile = true
            return
        }
        isRefreshing = true
        defer { isRefreshing = false }
        // Kommt ein neuer Datentyp dazu (z. B. Schlaf), fragt iOS einmal nach.
        if (try? await store.statusForAuthorizationRequest(toShare: writeTypes, read: readTypes)) == .shouldRequest {
            try? await store.requestAuthorization(toShare: writeTypes, read: readTypes)
            isAuthorizationRequested = true
        }
        repeat {
            refreshRequestedMeanwhile = false
            await load(now: Date(), store: store)
        } while refreshRequestedMeanwhile
        startObserving()
    }

    private func load(now: Date, store: HKHealthStore) async {
        let start = Calendar.current.startOfDay(for: now)
        async let steps = sum(.stepCount, unit: .count(), from: start, to: now, store: store)
        async let energy = sum(.activeEnergyBurned, unit: .kilocalorie(), from: start, to: now, store: store)
        async let weight = latestWeight(store: store)
        async let sleep = sleepHours(endingAt: now, store: store)
        let (stepValue, energyValue, weightValue, sleepValue) = await (steps, energy, weight, sleep)
        let previous = today
        let updated = Snapshot(
            steps: stepValue.resolved(keeping: previous.steps.map(Double.init)).map { Int($0.rounded()) },
            activeEnergyKcal: energyValue.resolved(keeping: previous.activeEnergyKcal.map(Double.init)).map { Int($0.rounded()) },
            latestWeightKg: weightValue.resolved(keeping: previous.latestWeightKg),
            sleepHours: sleepValue.resolved(keeping: previous.sleepHours)
        )
        if updated != today { today = updated }
    }

    // MARK: - Laufende Aktualisierung

    /// Lässt Health melden, sobald neue Schritte, Aktivkalorien, Schlafdaten
    /// oder ein Gewicht gespeichert werden; dann wird neu gelesen.
    func startObserving() {
        guard let store, observers.isEmpty else { return }
        let types: [HKSampleType] = [
            HKQuantityType(.stepCount),
            HKQuantityType(.activeEnergyBurned),
            HKQuantityType(.bodyMass),
            HKCategoryType(.sleepAnalysis),
        ]
        observers = types.map { type in
            let query = HKObserverQuery(sampleType: type, predicate: nil) { [weak self] _, completion, _ in
                completion()
                Task { @MainActor in await self?.refresh() }
            }
            store.execute(query)
            return query
        }
    }

    /// Beendet die Meldungen (Apple Health in der App ausgeschaltet).
    func stopObserving() {
        for query in observers { store?.stop(query) }
        observers = []
    }

    /// Schlaf der letzten Nacht: Schlafphasen seit gestern 18 Uhr. Leer, wenn
    /// keine Daten vorliegen oder der Zugriff nicht erlaubt ist.
    private func sleepHours(endingAt now: Date, store: HKHealthStore) async -> Reading<Double> {
        let calendar = Calendar.current
        let startOfToday = calendar.startOfDay(for: now)
        guard let start = calendar.date(byAdding: .hour, value: -6, to: startOfToday) else { return .empty }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: now, options: [])
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        return await withCheckedContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: HKCategoryType(.sleepAnalysis),
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: nil
            ) { _, samples, error in
                guard let samples else {
                    continuation.resume(returning: Self.isNoData(error) ? .empty : .failed)
                    return
                }
                let intervals = samples
                    .compactMap { $0 as? HKCategorySample }
                    .filter { asleep.contains($0.value) }
                    .map { (start: max($0.startDate, start), end: min($0.endDate, now)) }
                let hours = SleepCalculator.asleepHours(intervals: intervals)
                continuation.resume(returning: hours > 0 ? .value(hours) : .empty)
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
    ) async -> Reading<Double> {
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)
        return await withCheckedContinuation { continuation in
            let query = HKStatisticsQuery(
                quantityType: HKQuantityType(identifier),
                quantitySamplePredicate: predicate,
                options: .cumulativeSum
            ) { _, statistics, error in
                if let sum = statistics?.sumQuantity()?.doubleValue(for: unit) {
                    continuation.resume(returning: .value(sum))
                } else {
                    // Ohne Messwerte im Zeitraum meldet Health «keine Daten»; alles andere ist ein Fehler.
                    continuation.resume(returning: error == nil || Self.isNoData(error) ? .empty : .failed)
                }
            }
            store.execute(query)
        }
    }

    private nonisolated static func isNoData(_ error: Error?) -> Bool {
        (error as? HKError)?.code == .errorNoData
    }

    private func latestWeight(store: HKHealthStore) async -> Reading<Double> {
        await withCheckedContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: HKQuantityType(.bodyMass),
                predicate: nil,
                limit: 1,
                sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)]
            ) { _, samples, error in
                guard let samples else {
                    continuation.resume(returning: Self.isNoData(error) ? .empty : .failed)
                    return
                }
                let sample = samples.first as? HKQuantitySample
                continuation.resume(returning: sample.map { .value($0.quantity.doubleValue(for: .gramUnit(with: .kilo))) } ?? .empty)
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
