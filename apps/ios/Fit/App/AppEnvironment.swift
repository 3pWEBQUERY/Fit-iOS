import Foundation
import Observation
import SwiftData

/// Alle Dienste der App an einer Stelle. Wird einmal beim Start erzeugt und
/// über die SwiftUI-Umgebung weitergereicht.
@MainActor
@Observable
final class AppEnvironment {
    let config: AppConfig
    let keychain: KeychainStore
    let api: APIClient
    let store: LocalStore
    let images: ImageStore
    let sync: SyncCoordinator
    let health: HealthKitService
    let openFoodFacts: OpenFoodFactsService
    let community: CommunityRepository
    let achievements: AchievementCenter
    let push: PushService

    /// - Parameter transport: Netzwerkzugriff; Tests setzen hier eine Attrappe ein.
    init(
        container: ModelContainer,
        config: AppConfig = .current,
        transport: HTTPTransport = URLSessionTransport()
    ) {
        self.config = config
        let keychain = KeychainStore()
        self.keychain = keychain
        let api = APIClient(
            baseURL: config.apiBaseURL,
            transport: transport,
            userAgent: config.userAgent,
            tokenProvider: { keychain.token }
        )
        self.api = api
        let store = LocalStore(context: container.mainContext)
        self.store = store
        let images = ImageStore()
        self.images = images
        self.sync = SyncCoordinator(store: store, api: api, keychain: keychain, images: images)
        self.health = HealthKitService()
        self.openFoodFacts = OpenFoodFactsService(transport: transport, userAgent: config.userAgent)
        self.community = APICommunityRepository(api: api)
        self.push = PushService(api: api, keychain: keychain)
        let achievements = AchievementCenter(store: store)
        self.achievements = achievements
        // Nach jeder lokalen Änderung prüfen, ob ein Erfolg dazugekommen ist.
        sync.onLocalChange = { [weak achievements] in achievements?.evaluate() }
        sync.onSynced = { [weak achievements] in achievements?.evaluate(celebrate: false) }
    }

    /// Beim Start und bei jeder Rückkehr in den Vordergrund.
    func becameActive() async {
        store.seedLibraryIfNeeded()
        if store.profile().healthKitEnabled {
            await health.refresh()
        }
        await sync.syncNow()
        // Mitteilungen: Token auffrischen, falls erlaubt und gewünscht.
        let profile = store.profile()
        if profile.onboardingCompletedAt != nil, profile.pushScope != .off {
            await push.activate(prompt: false)
        }
    }

    /// Löscht das Konto auf dem Server und alle Daten auf diesem Gerät.
    func deleteAccount() async throws {
        if keychain.token != nil {
            do {
                try await api.deleteAccount()
            } catch let error as APIError where error.isUnauthorized {
                // Das Konto existiert auf dem Server nicht mehr; lokal trotzdem aufräumen.
            }
        }
        keychain.setToken(nil)
        images.removeEverything()
        store.wipePersonalData()
    }
}
