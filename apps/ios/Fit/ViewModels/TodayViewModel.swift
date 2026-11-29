import Foundation
import Observation

/// Aktionen des Tabs «Heute».
@MainActor
@Observable
final class TodayViewModel {
    var showsShareComposer = false

    func addWater(_ amountMl: Int, day: Day, summary: DaySummary, environment: AppEnvironment) {
        let entry = WaterEntryRecord(day: day, amountMl: amountMl)
        environment.store.context.insert(entry)
        environment.store.markChanged(.waterEntry, id: entry.id)
        environment.sync.localDataChanged()

        let reachedNow = !summary.waterGoalReached && summary.waterMl + amountMl >= summary.waterGoalMl
        if reachedNow {
            Haptics.success()
        } else {
            Haptics.tap()
        }
    }

    /// Macht den letzten Wasser-Eintrag des Tages rückgängig.
    func undoLastWater(_ entries: [WaterEntryRecord], environment: AppEnvironment) {
        guard let last = entries.max(by: { $0.loggedAt < $1.loggedAt }) else { return }
        environment.store.markDeleted(.waterEntry, id: last.id)
        environment.store.context.delete(last)
        environment.sync.localDataChanged()
        Haptics.tap()
    }
}
