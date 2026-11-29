import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
#if canImport(Fit)
@testable import Fit
#else
@testable import FitCore
#endif

/// Synchronisation gegen eine Server-Attrappe mit den Regeln des Backends.
@MainActor
final class SyncEngineTests: XCTestCase {
    private var store: InMemoryStore!
    private var server: FakeServer!
    private var engine: SyncEngine!

    override func setUp() async throws {
        store = InMemoryStore()
        server = FakeServer()
        engine = SyncEngine(store: store, transport: server)
    }

    // MARK: - Offline erfassen

    func testOfflineEntriesStayInOutboxAndArePushedLater() async throws {
        server.isOffline = true
        let entryID = UUID()
        let waterID = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: entryID)))
        store.save(.waterEntry(Sample.water(id: waterID)))

        do {
            try await engine.sync()
            XCTFail("Ohne Netz muss der Sync fehlschlagen")
        } catch {
            XCTAssertTrue(error is URLError)
        }
        // Nichts geht verloren: Daten und Outbox bleiben unverändert.
        XCTAssertEqual(store.outbox.count, 2)
        XCTAssertNotNil(store.foodEntry(entryID))
        XCTAssertNil(server.foodEntry(entryID))

        server.isOffline = false
        let report = try await engine.sync()
        XCTAssertEqual(report.pushed, 2)
        XCTAssertTrue(store.outbox.isEmpty)
        XCTAssertEqual(server.foodEntry(entryID)?.grams, 60)
        XCTAssertNotNil(server.record(.waterEntry, waterID))
        XCTAssertEqual(store.cursor, "2")
    }

    func testSeveralEditsOfOneRecordArePushedOnceWithTheLatestState() async throws {
        let id = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: id, grams: 60)))
        store.save(.foodEntry(Sample.foodEntry(id: id, grams: 80)))
        store.save(.foodEntry(Sample.foodEntry(id: id, grams: 95, note: "korrigiert")))

        try await engine.sync()
        XCTAssertEqual(server.pushCalls.count, 1)
        XCTAssertEqual(server.pushCalls[0].count, 1)
        XCTAssertEqual(server.foodEntry(id)?.grams, 95)
        XCTAssertEqual(server.foodEntry(id)?.note, "korrigiert")
        XCTAssertTrue(store.outbox.isEmpty)
    }

    func testParentsArePushedBeforeChildren() async throws {
        let workoutID = UUID()
        let exerciseID = UUID()
        let setID = UUID()
        store.save(.workout(WorkoutDTO(id: workoutID, name: "Beine", date: Sample.today)))
        store.save(.workoutExercise(WorkoutExerciseDTO(id: exerciseID, workoutId: workoutID, exerciseName: "Kniebeugen", position: 0)))
        store.save(.exerciseSet(ExerciseSetDTO(id: setID, workoutExerciseId: exerciseID, position: 0, reps: 8, weightKg: 80, completed: true)))
        // Das Workout wird danach noch umbenannt; es bleibt trotzdem an erster Stelle.
        store.save(.workout(WorkoutDTO(id: workoutID, name: "Beine schwer", date: Sample.today)))

        try await engine.sync()
        XCTAssertEqual(server.pushCalls[0].map(\.entity), [.workout, .workoutExercise, .exerciseSet])
        if case .workout(let dto)? = server.record(.workout, workoutID) {
            XCTAssertEqual(dto.name, "Beine schwer")
        } else {
            XCTFail("Workout fehlt auf dem Server")
        }
    }

    func testIdempotentWhenTheSameBatchIsSentAgain() async throws {
        let id = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: id)))
        try await engine.sync()
        // Antwort ging verloren: die App sendet dieselbe Änderung nochmals.
        store.save(.foodEntry(Sample.foodEntry(id: id)))
        try await engine.sync()
        XCTAssertEqual(server.rows.count, 1)
        XCTAssertEqual(store.records.count, 1)
    }

    // MARK: - Admin-Änderung ziehen

    func testAdminChangeArrivesWithTheNextPull() async throws {
        let id = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: id, grams: 60)))
        try await engine.sync()

        server.adminEdit(.foodEntry, id) { record in
            guard case .foodEntry(var dto) = record else { return record }
            dto.grams = 120
            dto.kcal = 446
            dto.meal = .lunch
            return .foodEntry(dto)
        }
        let report = try await engine.sync()
        XCTAssertEqual(report.pulled, 1)
        let local = try XCTUnwrap(store.foodEntry(id))
        XCTAssertEqual(local.grams, 120)
        XCTAssertEqual(local.kcal, 446)
        XCTAssertEqual(local.meal, .lunch)
        XCTAssertTrue(store.outbox.isEmpty, "Vom Server übernommene Zeilen erzeugen keine neue Änderung")
    }

    func testPullOnlyFetchesChangesSinceTheCursor() async throws {
        store.save(.foodEntry(Sample.foodEntry()))
        try await engine.sync()
        let pullsBefore = server.pullCalls
        let report = try await engine.sync()
        XCTAssertEqual(report.pulled, 0)
        XCTAssertEqual(server.pullCalls, pullsBefore + 1)
        XCTAssertEqual(store.cursor, "1")
    }

    func testPendingLocalEditIsNotOverwrittenByPull() async throws {
        let id = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: id, grams: 60)))
        try await engine.sync()

        // Admin ändert, während die App offline ebenfalls ändert.
        server.adminEdit(.foodEntry, id) { record in
            guard case .foodEntry(var dto) = record else { return record }
            dto.grams = 120
            return .foodEntry(dto)
        }
        store.save(.foodEntry(Sample.foodEntry(id: id, grams: 75, note: "vom Gerät")))

        // Last-Write-Wins: die später eingehende Änderung des Geräts gewinnt.
        try await engine.sync()
        XCTAssertEqual(server.foodEntry(id)?.grams, 75)
        XCTAssertEqual(store.foodEntry(id)?.grams, 75)
        XCTAssertEqual(store.foodEntry(id)?.note, "vom Gerät")
    }

    func testPullPagesThroughLargeChangeSets() async throws {
        // Ein zweites Gerät hat viel erfasst.
        let other = InMemoryStore()
        let otherEngine = SyncEngine(store: other, transport: server)
        let ids = (0..<1203).map { _ in UUID() }
        for id in ids { other.save(.waterEntry(Sample.water(id: id))) }
        try await otherEngine.sync()
        XCTAssertGreaterThan(server.pushCalls.count, 1, "Grosse Mengen gehen in mehreren Batches")

        let report = try await engine.sync()
        XCTAssertEqual(report.pulled, 1203)
        XCTAssertEqual(Set(store.records.keys.map(\.id)), Set(ids))
        XCTAssertEqual(store.cursor, "1203")
    }

    func testLibraryContentIsPulledAndUnpublishedContentRemoved() async throws {
        let exercise = ExerciseDTO(
            id: UUID(), name: "Kniebeugen", muscleGroup: "QUADRICEPS", secondaryMuscles: ["GLUTES"],
            equipment: "Langhantel", instructions: "Tief gehen.", tips: ["Rücken gerade"]
        )
        server.publish(exercise)
        try await engine.sync()
        XCTAssertEqual(store.exercises[exercise.id]?.name, "Kniebeugen")

        var removed = exercise
        removed.deletedAt = Date()
        server.publish(removed)
        try await engine.sync()
        XCTAssertNil(store.exercises[exercise.id])
    }

    // MARK: - Löschung auf beiden Seiten

    func testLocalDeletionReachesTheServerAndOtherDevices() async throws {
        let id = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: id)))
        try await engine.sync()

        let otherDevice = InMemoryStore()
        let otherEngine = SyncEngine(store: otherDevice, transport: server)
        try await otherEngine.sync()
        XCTAssertNotNil(otherDevice.foodEntry(id))

        store.delete(.foodEntry, id: id)
        XCTAssertNil(store.foodEntry(id), "Lokal ist der Eintrag sofort weg")
        try await engine.sync()
        XCTAssertEqual(server.record(.foodEntry, id)?.isDeleted, true, "Der Server behält einen Tombstone")

        try await otherEngine.sync()
        XCTAssertNil(otherDevice.foodEntry(id))
    }

    func testAdminDeletionRemovesTheLocalRecord() async throws {
        let id = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: id)))
        try await engine.sync()

        server.adminDelete(.foodEntry, id)
        try await engine.sync()
        XCTAssertNil(store.foodEntry(id))
        XCTAssertTrue(store.outbox.isEmpty)
    }

    func testDeletionWinsOverALaterLocalEdit() async throws {
        let id = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: id)))
        try await engine.sync()

        // Der Admin löscht; das Gerät kennt die Löschung noch nicht und ändert.
        server.adminDelete(.foodEntry, id)
        store.save(.foodEntry(Sample.foodEntry(id: id, grams: 500)))

        let report = try await engine.sync()
        XCTAssertEqual(report.removedLocally, 1)
        XCTAssertNil(store.foodEntry(id), "Die Löschung gewinnt: der Eintrag verschwindet auch lokal")
        XCTAssertEqual(server.record(.foodEntry, id)?.isDeleted, true)
        XCTAssertTrue(store.outbox.isEmpty)
    }

    func testCreateAndDeleteWhileOfflineSendsOnlyTheDeletion() async throws {
        let id = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: id)))
        store.delete(.foodEntry, id: id)
        try await engine.sync()
        XCTAssertEqual(server.pushCalls[0].count, 1)
        XCTAssertEqual(server.pushCalls[0][0].operation, .delete)
        XCTAssertNil(server.foodEntry(id))
        XCTAssertTrue(store.outbox.isEmpty)
    }

    func testDeletingARecordOnBothSidesIsHarmless() async throws {
        let id = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: id)))
        try await engine.sync()
        server.adminDelete(.foodEntry, id)
        store.delete(.foodEntry, id: id)
        let report = try await engine.sync()
        XCTAssertTrue(report.rejected.isEmpty)
        XCTAssertNil(store.foodEntry(id))
        XCTAssertTrue(store.outbox.isEmpty)
    }

    // MARK: - Abgelehnte Änderungen

    func testRejectedChangeIsDroppedAndServerStateRestored() async throws {
        let goodID = UUID()
        let badID = UUID()
        store.save(.foodEntry(Sample.foodEntry(id: goodID, grams: 60)))
        try await engine.sync()

        // Ungültige Änderung an einem bestehenden und ein ungültiger neuer Eintrag.
        store.save(.foodEntry(Sample.foodEntry(id: goodID, grams: -5)))
        store.save(.foodEntry(Sample.foodEntry(id: badID, grams: 0)))
        let report = try await engine.sync()

        XCTAssertEqual(report.rejected.count, 2)
        XCTAssertEqual(report.rejected.first?.code, "validation_failed")
        XCTAssertTrue(store.outbox.isEmpty, "Abgelehnte Änderungen werden nicht endlos wiederholt")
        XCTAssertEqual(store.foodEntry(goodID)?.grams, 60, "Der gültige Serverstand ist wiederhergestellt")
        XCTAssertNil(server.foodEntry(badID))
    }
}
