import Foundation
import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
#if canImport(Fit)
@testable import Fit
#else
@testable import FitCore
#endif

enum Fixtures {
    /// Aufgezeichnete Antworten von Open Food Facts (`FitTests/Fixtures`).
    static func data(_ name: String) throws -> Data {
        #if SWIFT_PACKAGE
        let bundle = Bundle.module
        let url = bundle.url(forResource: name, withExtension: "json", subdirectory: "Fixtures")
        #else
        let bundle = Bundle(for: FixtureAnchor.self)
        let url = bundle.url(forResource: name, withExtension: "json")
        #endif
        guard let url else {
            throw XCTSkip("Fixture \(name).json fehlt im Test-Bundle")
        }
        return try Data(contentsOf: url)
    }
}

final class FixtureAnchor {}

/// Netzwerk-Attrappe: liefert vorbereitete Antworten und merkt sich Anfragen.
final class StubTransport: HTTPTransport, @unchecked Sendable {
    struct Stub {
        let status: Int
        let body: Data
        let headers: [String: String]
    }

    private let lock = NSLock()
    private var stubs: [Stub] = []
    private var routes: [(fragment: String, stub: Stub)] = []
    private(set) var requests: [URLRequest] = []
    var error: Error?

    /// Feste Antwort für jede Anfrage, deren URL `fragment` enthält. Hat
    /// Vorrang vor der Warteschlange und wird nicht verbraucht.
    func route(_ fragment: String, status: Int = 200, data: Data = Data()) {
        lock.lock()
        defer { lock.unlock() }
        routes.append((fragment, Stub(status: status, body: data, headers: [:])))
    }

    func enqueue(status: Int = 200, json: String, headers: [String: String] = [:]) {
        lock.lock()
        defer { lock.unlock() }
        stubs.append(Stub(status: status, body: Data(json.utf8), headers: headers))
    }

    func enqueue(status: Int = 200, data: Data) {
        lock.lock()
        defer { lock.unlock() }
        stubs.append(Stub(status: status, body: data, headers: [:]))
    }

    private func next(for request: URLRequest) throws -> Stub {
        try lock.withLock {
            requests.append(request)
            if let error { throw error }
            let url = request.url?.absoluteString ?? ""
            if let route = routes.first(where: { url.contains($0.fragment) }) { return route.stub }
            guard !stubs.isEmpty else { throw URLError(.badServerResponse) }
            return stubs.removeFirst()
        }
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let stub = try next(for: request)
        let response = HTTPURLResponse(
            url: request.url ?? URL(string: "https://example.invalid")!,
            statusCode: stub.status,
            httpVersion: "HTTP/1.1",
            headerFields: stub.headers
        )!
        return (stub.body, response)
    }
}

extension SyncRecord {
    /// Kopie als Tombstone bzw. wieder aktiv (für den Test-Server).
    func settingDeletedAt(_ date: Date?) -> SyncRecord {
        switch self {
        case .profile(var dto): dto.deletedAt = date; return .profile(dto)
        case .food(var dto): dto.deletedAt = date; return .food(dto)
        case .recipe(var dto): dto.deletedAt = date; return .recipe(dto)
        case .recipeIngredient(var dto): dto.deletedAt = date; return .recipeIngredient(dto)
        case .foodEntry(var dto): dto.deletedAt = date; return .foodEntry(dto)
        case .waterEntry(var dto): dto.deletedAt = date; return .waterEntry(dto)
        case .weightEntry(var dto): dto.deletedAt = date; return .weightEntry(dto)
        case .workout(var dto): dto.deletedAt = date; return .workout(dto)
        case .workoutExercise(var dto): dto.deletedAt = date; return .workoutExercise(dto)
        case .exerciseSet(var dto): dto.deletedAt = date; return .exerciseSet(dto)
        case .achievement(var dto): dto.deletedAt = date; return .achievement(dto)
        }
    }
}

struct RecordKey: Hashable {
    let entity: SyncEntity
    let id: UUID
}

/// Lokaler Speicher im Arbeitsspeicher mit Outbox, wie ihn die App mit
/// SwiftData umsetzt.
final class InMemoryStore: SyncLocalStore {
    private(set) var records: [RecordKey: SyncRecord] = [:]
    private(set) var outbox: [PendingOperation] = []
    private(set) var exercises: [UUID: ExerciseDTO] = [:]
    private(set) var guides: [UUID: GuideDTO] = [:]
    private(set) var cursor = "0"
    private(set) var commits = 0

    // Aktionen der App

    /// Speichert lokal und merkt die Änderung für den nächsten Push vor.
    func save(_ record: SyncRecord) {
        records[RecordKey(entity: record.entity, id: record.id)] = record
        outbox.append(PendingOperation(id: UUID(), entity: record.entity, recordID: record.id, kind: .upsert))
    }

    /// Löscht lokal und merkt die Löschung für den nächsten Push vor.
    func delete(_ entity: SyncEntity, id: UUID) {
        records[RecordKey(entity: entity, id: id)] = nil
        outbox.append(PendingOperation(id: UUID(), entity: entity, recordID: id, kind: .delete))
    }

    func record(_ entity: SyncEntity, _ id: UUID) -> SyncRecord? {
        records[RecordKey(entity: entity, id: id)]
    }

    func foodEntry(_ id: UUID) -> FoodEntryDTO? {
        if case .foodEntry(let dto)? = record(.foodEntry, id) { return dto }
        return nil
    }

    // SyncLocalStore

    func pendingOperations(limit: Int) throws -> [PendingOperation] {
        Array(outbox.prefix(limit))
    }

    func currentRecord(entity: SyncEntity, id: UUID) throws -> SyncRecord? {
        records[RecordKey(entity: entity, id: id)]
    }

    func removeOperations(_ ids: [UUID]) throws {
        let remove = Set(ids)
        outbox.removeAll { remove.contains($0.id) }
    }

    func hasPendingOperation(entity: SyncEntity, id: UUID) throws -> Bool {
        outbox.contains { $0.entity == entity && $0.recordID == id }
    }

    func upsertFromServer(_ record: SyncRecord) throws {
        records[RecordKey(entity: record.entity, id: record.id)] = record
    }

    func deleteFromServer(entity: SyncEntity, id: UUID) throws {
        records[RecordKey(entity: entity, id: id)] = nil
    }

    func applyLibrary(exercises: [ExerciseDTO], guides: [GuideDTO]) throws {
        for exercise in exercises {
            self.exercises[exercise.id] = exercise.deletedAt == nil ? exercise : nil
        }
        for guide in guides {
            self.guides[guide.id] = guide.deletedAt == nil ? guide : nil
        }
    }

    func loadCursor() throws -> String { cursor }
    func saveCursor(_ cursor: String) throws { self.cursor = cursor }
    func commit() throws { commits += 1 }
}

/// Server-Attrappe mit den Regeln des Backends: Revisionszähler,
/// Last-Write-Wins, Tombstones, «Löschung gewinnt», Validierung.
final class FakeServer: SyncTransport, @unchecked Sendable {
    struct Row {
        var record: SyncRecord
        var rev: Int
    }

    private(set) var rows: [RecordKey: Row] = [:]
    private var exerciseRows: [(dto: ExerciseDTO, rev: Int)] = []
    private var rev = 0
    var isOffline = false
    private(set) var pushCalls: [[PushChange]] = []
    private(set) var pullCalls = 0

    private func nextRev() -> Int {
        rev += 1
        return rev
    }

    func record(_ entity: SyncEntity, _ id: UUID) -> SyncRecord? {
        rows[RecordKey(entity: entity, id: id)]?.record
    }

    func foodEntry(_ id: UUID) -> FoodEntryDTO? {
        if case .foodEntry(let dto)? = record(.foodEntry, id) { return dto }
        return nil
    }

    // Eingriffe wie im Admin

    func adminEdit(_ entity: SyncEntity, _ id: UUID, _ change: (SyncRecord) -> SyncRecord) {
        let key = RecordKey(entity: entity, id: id)
        guard let row = rows[key] else { return }
        rows[key] = Row(record: change(row.record), rev: nextRev())
    }

    func adminDelete(_ entity: SyncEntity, _ id: UUID) {
        adminEdit(entity, id) { $0.settingDeletedAt(Date()) }
    }

    func publish(_ exercise: ExerciseDTO) {
        exerciseRows.removeAll { $0.dto.id == exercise.id }
        exerciseRows.append((exercise, nextRev()))
    }

    // SyncTransport

    func push(_ changes: [PushChange]) async throws -> [PushResult] {
        if isOffline { throw URLError(.notConnectedToInternet) }
        pushCalls.append(changes)
        return changes.map { change in
            let key = RecordKey(entity: change.entity, id: change.id)
            let existing = rows[key]
            func result(_ status: PushResult.Status, code: String? = nil) -> PushResult {
                PushResult(entity: change.entity, id: change.id, status: status, code: code, message: nil)
            }
            switch change.operation {
            case .delete:
                if let existing, !existing.record.isDeleted {
                    rows[key] = Row(record: existing.record.settingDeletedAt(Date()), rev: nextRev())
                }
                return result(.applied)
            case .upsert(let record):
                if let existing, existing.record.isDeleted { return result(.deleted) }
                if case .foodEntry(let dto) = record, dto.grams <= 0 {
                    return result(.rejected, code: "validation_failed")
                }
                rows[key] = Row(record: record, rev: nextRev())
                return result(.applied)
            }
        }
    }

    func pull(cursor: String, limit: Int) async throws -> PullResponse {
        if isOffline { throw URLError(.notConnectedToInternet) }
        pullCalls += 1
        let since = Int(cursor) ?? 0
        var items: [(rev: Int, record: SyncRecord?, exercise: ExerciseDTO?)] = []
        items += rows.values.filter { $0.rev > since }.map { ($0.rev, $0.record, nil) }
        items += exerciseRows.filter { $0.rev > since }.map { ($0.rev, nil, $0.dto) }
        items.sort { $0.rev < $1.rev }
        let page = Array(items.prefix(limit))

        var changes = PullResponse.Changes()
        for item in page {
            if let exercise = item.exercise { changes.exercises.append(exercise) }
            switch item.record {
            case .profile(let dto)?: changes.profile = dto
            case .food(let dto)?: changes.foods.append(dto)
            case .recipe(let dto)?: changes.recipes.append(dto)
            case .recipeIngredient(let dto)?: changes.recipeIngredients.append(dto)
            case .foodEntry(let dto)?: changes.foodEntries.append(dto)
            case .waterEntry(let dto)?: changes.waterEntries.append(dto)
            case .weightEntry(let dto)?: changes.weightEntries.append(dto)
            case .workout(let dto)?: changes.workouts.append(dto)
            case .workoutExercise(let dto)?: changes.workoutExercises.append(dto)
            case .exerciseSet(let dto)?: changes.exerciseSets.append(dto)
            case .achievement(let dto)?: changes.achievements.append(dto)
            case nil: break
            }
        }
        return PullResponse(
            cursor: String(page.last?.rev ?? since),
            hasMore: items.count > limit,
            changes: changes
        )
    }
}

enum Sample {
    static let today = Day("2026-11-29")!

    static func foodEntry(
        id: UUID = UUID(),
        grams: Double = 60,
        note: String? = nil,
        meal: MealType = .breakfast
    ) -> FoodEntryDTO {
        FoodEntryDTO(
            id: id, deletedAt: nil, rev: nil, date: today, meal: meal, foodId: nil, recipeId: nil,
            grams: grams, foodName: "Haferflocken zart", brand: "Migros", kcal: 223, proteinG: 8.1,
            carbsG: 35.2, sugarG: 0.4, fatG: 4.2, saturatedFatG: 0.8, fiberG: 6, saltG: 0.01,
            imageId: nil, note: note
        )
    }

    static func water(id: UUID = UUID(), amountMl: Int = 250) -> WaterEntryDTO {
        WaterEntryDTO(
            id: id, deletedAt: nil, rev: nil, date: today, amountMl: amountMl,
            loggedAt: Date(timeIntervalSince1970: 1_795_946_400)
        )
    }
}
