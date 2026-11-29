import Foundation

/// Eine ausstehende lokale Änderung (Zeile der Outbox). Die Nutzdaten werden
/// erst beim Senden aus dem aktuellen Stand der Zeile gebildet; mehrere
/// Änderungen derselben Zeile fallen so automatisch zusammen.
struct PendingOperation: Identifiable, Equatable, Sendable {
    enum Kind: String, Codable, Sendable {
        case upsert
        case delete
    }

    let id: UUID
    let entity: SyncEntity
    let recordID: UUID
    let kind: Kind
}

/// Lokaler Speicher aus Sicht der Synchronisation. Die App implementiert das
/// Protokoll mit SwiftData, die Tests mit einem Speicher im Arbeitsspeicher.
/// Alles läuft auf dem Main Actor, weil der SwiftData-Kontext der App dort lebt.
@MainActor
protocol SyncLocalStore: AnyObject {
    /// Ausstehende Änderungen, älteste zuerst.
    func pendingOperations(limit: Int) throws -> [PendingOperation]
    /// Aktueller Stand der Zeile oder `nil`, wenn sie lokal nicht mehr existiert.
    func currentRecord(entity: SyncEntity, id: UUID) throws -> SyncRecord?
    /// Entfernt verarbeitete Änderungen aus der Outbox.
    func removeOperations(_ ids: [UUID]) throws
    func hasPendingOperation(entity: SyncEntity, id: UUID) throws -> Bool
    /// Übernimmt eine Zeile vom Server (anlegen oder überschreiben).
    func upsertFromServer(_ record: SyncRecord) throws
    /// Entfernt eine Zeile lokal, weil sie auf dem Server gelöscht ist.
    func deleteFromServer(entity: SyncEntity, id: UUID) throws
    /// Übernimmt Bibliotheksinhalte (Tombstones entfernen den Inhalt lokal).
    func applyLibrary(exercises: [ExerciseDTO], guides: [GuideDTO]) throws
    func loadCursor() throws -> String
    func saveCursor(_ cursor: String) throws
    /// Schreibt alle Änderungen dauerhaft.
    func commit() throws
}

protocol SyncTransport: Sendable {
    func push(_ changes: [PushChange]) async throws -> [PushResult]
    func pull(cursor: String, limit: Int) async throws -> PullResponse
}

extension APIClient: SyncTransport {}

struct SyncReport: Equatable, Sendable {
    var pushed = 0
    var pulled = 0
    /// Vom Server abgelehnte Änderungen (ungültig oder nicht erlaubt).
    var rejected: [PushResult] = []
    /// Zeilen, die auf dem Server gelöscht waren und lokal entfernt wurden.
    var removedLocally = 0
}

/// Gleicht den lokalen Speicher mit dem Server ab.
///
/// Ablauf: zuerst alle ausstehenden Änderungen senden (Push), danach alle
/// Änderungen seit dem Cursor holen (Pull). Regeln:
/// - Zeilen mit ausstehender lokaler Änderung werden beim Pull nicht
///   überschrieben; ihre Änderung geht mit dem nächsten Push an den Server.
/// - Meldet der Server «deleted», gewinnt die Löschung: die Zeile wird lokal
///   entfernt.
/// - Abgelehnte Änderungen werden verworfen; danach holt ein vollständiger
///   Pull den Serverstand zurück.
@MainActor
final class SyncEngine {
    static let pushBatchSize = 200
    static let pullPageSize = 500

    private let store: SyncLocalStore
    private let transport: SyncTransport

    init(store: SyncLocalStore, transport: SyncTransport) {
        self.store = store
        self.transport = transport
    }

    /// Führt Push und Pull aus. Wirft bei Netzwerkfehlern; die Outbox bleibt
    /// dann unverändert und der nächste Versuch setzt nahtlos fort.
    @discardableResult
    func sync() async throws -> SyncReport {
        var report = SyncReport()
        try await pushPending(into: &report)
        if !report.rejected.isEmpty {
            // Lokaler und Serverstand können auseinanderliegen: alles neu holen.
            try store.saveCursor("0")
            try store.commit()
        }
        try await pullChanges(into: &report)
        return report
    }

    /// Nur senden (z. B. direkt nach einer Eingabe).
    @discardableResult
    func pushOnly() async throws -> SyncReport {
        var report = SyncReport()
        try await pushPending(into: &report)
        return report
    }

    private func pushPending(into report: inout SyncReport) async throws {
        while true {
            let operations = try store.pendingOperations(limit: Self.pushBatchSize)
            if operations.isEmpty { return }

            // Pro Zeile zählt die letzte Absicht, an der Position der ersten
            // Änderung (so bleiben Eltern vor ihren Kindern).
            var order: [String] = []
            var lastKind: [String: PendingOperation] = [:]
            for operation in operations {
                let key = "\(operation.entity.rawValue):\(operation.recordID.uuidString)"
                if lastKind[key] == nil { order.append(key) }
                lastKind[key] = operation
            }

            var changes: [PushChange] = []
            for key in order {
                guard let operation = lastKind[key] else { continue }
                switch operation.kind {
                case .delete:
                    changes.append(.delete(operation.entity, id: operation.recordID))
                case .upsert:
                    // Existiert die Zeile lokal nicht mehr, gibt es nichts zu senden.
                    if let record = try store.currentRecord(entity: operation.entity, id: operation.recordID) {
                        changes.append(.upsert(record))
                    }
                }
            }

            if !changes.isEmpty {
                let results = try await transport.push(changes)
                for result in results {
                    switch result.status {
                    case .applied:
                        report.pushed += 1
                    case .deleted:
                        try store.deleteFromServer(entity: result.entity, id: result.id)
                        report.removedLocally += 1
                    case .rejected:
                        report.rejected.append(result)
                    }
                }
            }

            try store.removeOperations(operations.map(\.id))
            try store.commit()
            if operations.count < Self.pushBatchSize { return }
        }
    }

    private func pullChanges(into report: inout SyncReport) async throws {
        var cursor = try store.loadCursor()
        while true {
            let page = try await transport.pull(cursor: cursor, limit: Self.pullPageSize)
            for record in page.changes.records {
                // Lokale, noch nicht gesendete Änderungen haben Vorrang.
                if try store.hasPendingOperation(entity: record.entity, id: record.id) { continue }
                if record.isDeleted {
                    try store.deleteFromServer(entity: record.entity, id: record.id)
                } else {
                    try store.upsertFromServer(record)
                }
                report.pulled += 1
            }
            if !page.changes.exercises.isEmpty || !page.changes.guides.isEmpty {
                try store.applyLibrary(exercises: page.changes.exercises, guides: page.changes.guides)
                report.pulled += page.changes.exercises.count + page.changes.guides.count
            }
            cursor = page.cursor
            try store.saveCursor(cursor)
            try store.commit()
            if !page.hasMore { return }
        }
    }
}
