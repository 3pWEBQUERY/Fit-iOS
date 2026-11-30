import Foundation
import Observation

/// Prüft nach jeder Änderung, ob neue Erfolge verdient sind, schaltet sie frei
/// und stellt sie zum Feiern an.
@MainActor
@Observable
final class AchievementCenter {
    /// Erfolge, die noch gefeiert werden (der erste wird gerade gezeigt).
    private(set) var celebrationQueue: [AchievementDefinition] = []

    private let store: LocalStore

    init(store: LocalStore) {
        self.store = store
    }

    var current: AchievementDefinition? { celebrationQueue.first }

    /// Vergleicht die Daten mit den freigeschalteten Erfolgen.
    /// - Parameter celebrate: `false` nach einem Abgleich mit dem Server: Was
    ///   von einem anderen Gerät kommt, wird nicht noch einmal gefeiert.
    func evaluate(celebrate: Bool = true) {
        let profile = store.profile()
        // Erst nach dem Einrichten; vorher gibt es nichts zu feiern.
        guard profile.onboardingCompletedAt != nil else { return }
        let unlocked = Set(store.achievements().map(\.key))
        let newKeys = AchievementEvaluator.earnedKeys(store.achievementInput()).subtracting(unlocked)
        guard !newKeys.isEmpty else { return }

        let toCelebrate = celebrate ? AchievementEvaluator.toCelebrate(newKeys: newKeys) : []
        let celebratedKeys = Set(toCelebrate.map(\.key))
        for key in newKeys {
            // Nicht gezeigte Erfolge gelten als gefeiert, damit sie später nicht nachkommen.
            store.unlockAchievement(key: key, celebrated: !celebratedKeys.contains(key))
        }
        store.save()
        celebrationQueue.append(contentsOf: toCelebrate)
    }

    /// Die gezeigte Feier ist vorbei.
    func dismissCurrent() {
        guard let current else { return }
        for record in store.achievements() where record.key == current.key {
            record.celebrated = true
        }
        store.save()
        celebrationQueue.removeFirst()
    }

    func reset() {
        celebrationQueue = []
    }
}
