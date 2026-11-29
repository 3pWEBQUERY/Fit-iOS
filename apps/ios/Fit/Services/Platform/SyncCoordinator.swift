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

    private let store: LocalStore
    private let api: APIClient
    private let keychain: KeychainStore
    private let images: ImageStore
    private let engine: SyncEngine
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
                try await ensureRegistered()
                await uploadPendingImages()
                try await engine.sync()
                let now = Date()
                store.syncState().lastSyncAt = now
                store.save()
                lastSyncAt = now
                accountBlocked = store.profile().isBlocked
                status = .idle
            } catch let error as APIError where error.isUnauthorized {
                // Das Token gilt nicht mehr (z. B. Geräte abgemeldet). Die App
                // legt ein neues Konto an und lädt die lokalen Daten dorthin.
                keychain.setToken(nil)
                store.profile().isRegistered = false
                store.syncState().cursor = "0"
                store.enqueueEverything()
                store.save()
                runAgain = true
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

    /// Legt beim ersten Abgleich das anonyme Gerätekonto an.
    private func ensureRegistered() async throws {
        if let token = keychain.token, !token.isEmpty { return }
        let registration = try await api.registerDevice()
        keychain.setToken(registration.token)
        let profile = store.profile()
        profile.id = registration.profile.id
        profile.isRegistered = true
        // Lokal erfasste Profilangaben gehen an das neue Konto.
        store.markChanged(.profile, id: profile.id)
        store.save()
    }

    /// Übernimmt nach «Mit Apple anmelden» ein wiederhergestelltes Konto: Die
    /// Daten dieses Geräts weichen denen des gesicherten Kontos.
    func adoptRestoredAccount(token: String, profile: ProfileDTO) async {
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
