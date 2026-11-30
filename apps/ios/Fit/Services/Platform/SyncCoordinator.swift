import Foundation
import Observation
import SwiftData

/// Steuert die Synchronisation: registriert das Gerätekonto, stösst Push und
/// Pull an (App-Start, Vordergrund, Pull-to-Refresh, nach lokalen Änderungen)
/// und lädt ausstehende Fotos hoch.
@MainActor
@Observable
final class SyncCoordinator {
    enum Status: Equatable {
        case idle
        case syncing
        case offline
        case failed(String)
    }

    private(set) var status: Status = .idle
    private(set) var lastSyncAt: Date?
    private(set) var pendingChanges = 0
    /// Das Konto wurde vom Betreiber gesperrt; die App arbeitet nur noch lokal.
    private(set) var accountBlocked = false
    /// Das bisherige Konto ist nicht mehr erreichbar (gelöscht, abgemeldet oder
    /// an ein anderes Gerät gebunden); seine Daten wurden vom Gerät entfernt.
    private(set) var accountEndedNotice = false

    private let store: LocalStore
    private let api: APIClient
    private let keychain: KeychainStore
    private let images: ImageStore
    private let engine: SyncEngine
    /// Wird nach jeder lokalen Änderung bzw. nach jedem erfolgreichen Abgleich aufgerufen.
    @ObservationIgnored var onLocalChange: (() -> Void)?
    @ObservationIgnored var onSynced: (() -> Void)?
    private var isRunning = false
    private var runAgain = false
    private var scheduled: Task<Void, Never>?

    init(store: LocalStore, api: APIClient, keychain: KeychainStore, images: ImageStore) {
        self.store = store
        self.api = api
        self.keychain = keychain
        self.images = images
        self.engine = SyncEngine(store: store, transport: api)
        self.lastSyncAt = store.syncState().lastSyncAt
        self.pendingChanges = store.pendingCount
    }

    /// Nach einer lokalen Änderung: speichern und kurz darauf gebündelt senden.
    func localDataChanged() {
        store.save()
        onLocalChange?()
        pendingChanges = store.pendingCount
        scheduled?.cancel()
        scheduled = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            await self?.syncNow()
        }
    }

    /// Vollständiger Abgleich. Mehrere Aufrufe gleichzeitig fallen zusammen.
    func syncNow() async {
        if isRunning {
            runAgain = true
            return
        }
        isRunning = true
        status = .syncing
        defer {
            isRunning = false
            pendingChanges = store.pendingCount
        }

        repeat {
            runAgain = false
            do {
                guard try await ensureRegistered() else {
                    status = .idle
                    continue
                }
                await uploadPendingImages()
                try await engine.sync()
                let now = Date()
                store.syncState().lastSyncAt = now
                store.save()
                lastSyncAt = now
                accountBlocked = store.profile().isBlocked
                status = .idle
                onSynced?()
            } catch let error as APIError where error.isUnauthorized {
                // Das Token gilt nicht mehr: Das Konto wurde gelöscht oder die
                // Sitzung beendet. Löschungen gewinnen, deshalb verschwinden auch
                // die lokalen Daten; nichts davon wird in ein neues Konto geladen.
                dropLocalAccount()
                status = .idle
            } catch let error as APIError where error.isBlocked {
                accountBlocked = true
                store.profile().isBlocked = true
                store.save()
                status = .idle
            } catch is URLError {
                status = .offline
            } catch let error as APIError {
                status = .failed(error.message)
            } catch {
                status = .failed("Der Abgleich ist fehlgeschlagen. Die App versucht es später erneut.")
            }
        } while runAgain
    }

    /// Stellt sicher, dass ein Gerätekonto existiert. Liefert `false`, wenn
    /// (noch) nichts abzugleichen ist.
    private func ensureRegistered() async throws -> Bool {
        switch keychain.lookup() {
        case .token: return true
        // Schlüsselbund gerade nicht lesbar: später erneut versuchen, nichts anfassen.
        case .unavailable: return false
        case .missing: break
        }
        let profile = store.profile()
        if profile.isRegistered {
            // Daten eines Kontos ohne Token, etwa aus einem Geräte-Backup: Das
            // Token bleibt auf dem alten Gerät, das Konto ist hier nicht nutzbar.
            dropLocalAccount()
            return false
        }
        // Vor der Einwilligung im Onboarding entsteht kein Konto auf dem Server.
        guard profile.onboardingCompletedAt != nil else { return false }
        let registration = try await api.registerDevice()
        keychain.setToken(registration.token)
        profile.id = registration.profile.id
        profile.isRegistered = true
        // Lokal erfasste Profilangaben gehen an das neue Konto.
        store.markChanged(.profile, id: profile.id)
        store.save()
        return true
    }

    /// Entfernt Token und alle persönlichen Daten des bisherigen Kontos vom Gerät.
    private func dropLocalAccount() {
        scheduled?.cancel()
        keychain.setToken(nil)
        images.removeEverything()
        wipeKeepingDeviceSettings()
        lastSyncAt = nil
        accountBlocked = false
        accountEndedNotice = true
    }

    func acknowledgeAccountEnded() {
        accountEndedNotice = false
    }

    /// Meldet dieses Gerät ab: Sitzung auf dem Server beenden und alle Daten
    /// des Kontos vom Gerät entfernen. Das Konto selbst bleibt bestehen.
    func signOut() async {
        scheduled?.cancel()
        // Vorher senden, was noch aussteht.
        await syncNow()
        try? await api.logout()
        keychain.setToken(nil)
        images.removeEverything()
        wipeKeepingDeviceSettings()
        pendingChanges = 0
        lastSyncAt = nil
        accountBlocked = false
        status = .idle
    }

    /// Entfernt die Daten des Kontos. Was zum Gerät gehört und nicht zum Konto,
    /// bleibt: Der Zugriff auf Apple Health ist in iOS weiterhin erteilt.
    private func wipeKeepingDeviceSettings() {
        let healthKitEnabled = store.profile().healthKitEnabled
        store.wipePersonalData()
        if healthKitEnabled {
            store.profile().healthKitEnabled = true
            store.save()
        }
    }

    /// Übernimmt ein Konto nach Registrierung, Anmeldung oder Wiederherstellung:
    /// Die Daten dieses Geräts weichen denen des Kontos.
    func adoptAccount(token: String, profile: ProfileDTO) async {
        scheduled?.cancel()
        let healthKitEnabled = store.profile().healthKitEnabled
        keychain.setToken(token)
        images.removeEverything()
        store.wipePersonalData()
        let restored = store.profile()
        restored.apply(profile)
        restored.healthKitEnabled = healthKitEnabled
        store.save()
        pendingChanges = store.pendingCount
        lastSyncAt = nil
        accountBlocked = restored.isBlocked
        await syncNow()
    }

    // MARK: - Fotos

    /// Lädt Fotos hoch, die offline aufgenommen wurden: presign, direkter
    /// Upload in den Bucket, confirm. Fehlgeschlagene Uploads bleiben vorgemerkt.
    private func uploadPendingImages() async {
        let descriptor = FetchDescriptor<FoodEntryRecord>(predicate: #Predicate { $0.pendingImageFile != nil })
        guard let entries = try? store.context.fetch(descriptor) else { return }
        for entry in entries {
            guard let file = entry.pendingImageFile else { continue }
            guard let data = images.pendingData(named: file) else {
                // Die Datei ist weg (z. B. Speicher bereinigt): Vormerkung aufheben.
                entry.pendingImageFile = nil
                continue
            }
            do {
                let mediaID = try await images.upload(data, purpose: .foodEntry, api: api)
                images.promotePending(named: file, to: mediaID)
                entry.imageID = mediaID
                entry.pendingImageFile = nil
                store.markChanged(.foodEntry, id: entry.id)
                store.save()
            } catch {
                // Beim nächsten Abgleich erneut versuchen.
                continue
            }
        }
    }
}
