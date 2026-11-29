import Foundation
import Observation

/// Gemeinsame Fehlermeldungen der sozialen Funktionen.
enum SocialError {
    static func message(for error: Error) -> String {
        if let api = error as? APIError {
            return api.isBlocked ? "Dein Konto wurde gesperrt. Diese Funktion ist nicht verfügbar." : api.message
        }
        if error is URLError { return "Keine Verbindung. Dafür braucht die App Internet." }
        if case APIClientError.missingToken = error {
            return "Die App ist noch nicht mit dem Server verbunden. Versuche es gleich noch einmal."
        }
        return "Das hat nicht geklappt. Versuche es noch einmal."
    }
}

/// Stories der letzten 24 Stunden für die Leiste auf «Heute».
@MainActor
@Observable
final class StoriesViewModel {
    private(set) var groups: [StoryGroup] = []
    private(set) var isLoading = false
    private(set) var hasLoaded = false
    var errorMessage: String?

    func load(environment: AppEnvironment) async {
        guard !isLoading, environment.keychain.token != nil else { return }
        isLoading = true
        defer { isLoading = false }
        do {
            groups = try await environment.api.stories(
                scope: environment.store.profile().storyScope, today: Day.today()
            ).groups
            errorMessage = nil
        } catch {
            // Die Leiste bleibt bei einem Fehler einfach leer; die Meldung steht bereit.
            errorMessage = SocialError.message(for: error)
        }
        hasLoaded = true
    }

    /// Merkt die Beiträge einer Gruppe als gesehen (lokal sofort, auf dem Server im Hintergrund).
    func markSeen(_ group: StoryGroup, environment: AppEnvironment) {
        guard let index = groups.firstIndex(where: { $0.id == group.id }), !groups[index].seen else { return }
        groups[index].seen = true
        let ids = group.items.map(\.id)
        Task { try? await environment.api.markStoriesSeen(postIDs: ids) }
    }
}

/// Personen suchen und folgen.
@MainActor
@Observable
final class PeopleViewModel {
    var query = "" {
        didSet { if query != oldValue { scheduleSearch() } }
    }

    private(set) var results: [UserSummary] = []
    private(set) var following: [UserSummary] = []
    private(set) var isSearching = false
    var errorMessage: String?

    private var searchTask: Task<Void, Never>?
    private let environment: AppEnvironment

    init(environment: AppEnvironment) {
        self.environment = environment
    }

    var trimmedQuery: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

    func loadFollowing() async {
        do {
            following = try await environment.api.following()
        } catch {
            errorMessage = SocialError.message(for: error)
        }
    }

    private func scheduleSearch() {
        searchTask?.cancel()
        let term = trimmedQuery
        guard term.count >= 2 else {
            results = []
            isSearching = false
            return
        }
        isSearching = true
        searchTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            await self?.search(term)
        }
    }

    private func search(_ term: String) async {
        do {
            let found = try await environment.api.searchUsers(term)
            guard term == trimmedQuery else { return }
            results = found
            errorMessage = nil
        } catch {
            guard term == trimmedQuery else { return }
            results = []
            errorMessage = SocialError.message(for: error)
        }
        isSearching = false
    }

    /// Folgt einer Person oder hört damit auf und aktualisiert beide Listen.
    func setFollowing(_ user: UserSummary, _ follow: Bool) async {
        do {
            let state = try await environment.api.setFollow(userID: user.id, following: follow)
            var updated = user
            updated.followedByMe = state.followedByMe
            if let index = results.firstIndex(where: { $0.id == user.id }) { results[index] = updated }
            following.removeAll { $0.id == user.id }
            if state.followedByMe {
                following.insert(updated, at: 0)
                await environment.push.activateAfterFollowing(profile: environment.store.profile())
            }
            Haptics.tap()
        } catch {
            errorMessage = SocialError.message(for: error)
        }
    }
}

/// Wettkämpfe zu zweit.
@MainActor
@Observable
final class DuelsViewModel {
    enum Phase: Equatable {
        case loading
        case loaded
        case failed(String)
    }

    private(set) var duels: [DuelDTO] = []
    private(set) var phase: Phase = .loading
    private(set) var isWorking = false
    var errorMessage: String?

    var invitations: [DuelDTO] { duels.filter(\.isIncomingInvitation) }
    var running: [DuelDTO] { duels.filter { $0.state == .active || ($0.state == .pending && !$0.isIncomingInvitation) } }
    var finished: [DuelDTO] { duels.filter { $0.state == .finished } }

    func load(environment: AppEnvironment) async {
        do {
            duels = try await environment.api.duels(today: Day.today())
            phase = .loaded
        } catch {
            if duels.isEmpty { phase = .failed(SocialError.message(for: error)) }
        }
    }

    private func replace(_ duel: DuelDTO) {
        if let index = duels.firstIndex(where: { $0.id == duel.id }) {
            duels[index] = duel
        } else {
            duels.insert(duel, at: 0)
        }
    }

    func respond(to duel: DuelDTO, accept: Bool, environment: AppEnvironment) async {
        await run { self.replace(try await environment.api.respondToDuel(id: duel.id, accept: accept)) }
    }

    func cancel(_ duel: DuelDTO, environment: AppEnvironment) async {
        await run {
            try await environment.api.cancelDuel(id: duel.id)
            self.duels.removeAll { $0.id == duel.id }
        }
    }

    /// Fordert jemanden heraus. Liefert den angelegten Wettkampf.
    func create(
        opponent: UUID, metric: ChallengeMetric, days: Int, environment: AppEnvironment
    ) async -> DuelDTO? {
        var created: DuelDTO?
        await run {
            let start = Day.today()
            let duel = try await environment.api.createDuel(
                NewDuel(id: UUID(), opponentId: opponent, metric: metric, startDate: start, endDate: start.adding(days: max(days, 1) - 1))
            )
            self.replace(duel)
            created = duel
        }
        return created
    }

    private func run(_ work: () async throws -> Void) async {
        errorMessage = nil
        isWorking = true
        defer { isWorking = false }
        do {
            try await work()
            Haptics.success()
        } catch {
            errorMessage = SocialError.message(for: error)
        }
    }
}
