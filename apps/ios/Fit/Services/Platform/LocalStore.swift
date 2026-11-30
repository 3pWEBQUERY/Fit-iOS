import Foundation
import SwiftData

/// Zugriff auf den lokalen SwiftData-Speicher. Jede lokale Änderung wird hier
/// in die Outbox geschrieben; die `SyncEngine` sendet sie gebündelt.
@MainActor
final class LocalStore: SyncLocalStore {
    let context: ModelContext
    private var nextSequence: Int

    init(context: ModelContext) {
        self.context = context
        var descriptor = FetchDescriptor<OutboxItem>(sortBy: [SortDescriptor(\.sequence, order: .reverse)])
        descriptor.fetchLimit = 1
        self.nextSequence = ((try? context.fetch(descriptor))?.first?.sequence ?? 0) + 1
    }

    // MARK: - Änderungen der App

    /// Merkt eine geänderte oder neue Zeile für den nächsten Push vor.
    func markChanged(_ entity: SyncEntity, id: UUID) {
        context.insert(OutboxItem(entity: entity, recordID: id, kind: .upsert, sequence: nextSequence))
        nextSequence += 1
    }

    /// Merkt eine Löschung für den nächsten Push vor.
    func markDeleted(_ entity: SyncEntity, id: UUID) {
        context.insert(OutboxItem(entity: entity, recordID: id, kind: .delete, sequence: nextSequence))
        nextSequence += 1
    }

    func save() {
        do {
            try context.save()
        } catch {
            assertionFailure("Speichern fehlgeschlagen: \(error)")
        }
    }

    var pendingCount: Int {
        (try? context.fetchCount(FetchDescriptor<OutboxItem>())) ?? 0
    }

    // MARK: - Einzelne Zeilen

    /// Das Profil dieses Geräts; wird beim ersten Zugriff angelegt.
    func profile() -> ProfileRecord {
        if let existing = (try? context.fetch(FetchDescriptor<ProfileRecord>()))?.first {
            return existing
        }
        let created = ProfileRecord()
        context.insert(created)
        return created
    }

    func syncState() -> SyncStateRecord {
        if let existing = (try? context.fetch(FetchDescriptor<SyncStateRecord>()))?.first {
            return existing
        }
        let created = SyncStateRecord()
        context.insert(created)
        return created
    }

    func food(id: UUID) -> FoodRecord? {
        var descriptor = FetchDescriptor<FoodRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    func recipe(id: UUID) -> RecipeRecord? {
        var descriptor = FetchDescriptor<RecipeRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    func recipeIngredient(id: UUID) -> RecipeIngredientRecord? {
        var descriptor = FetchDescriptor<RecipeIngredientRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    func foodEntry(id: UUID) -> FoodEntryRecord? {
        var descriptor = FetchDescriptor<FoodEntryRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    func waterEntry(id: UUID) -> WaterEntryRecord? {
        var descriptor = FetchDescriptor<WaterEntryRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    func weightEntry(id: UUID) -> WeightEntryRecord? {
        var descriptor = FetchDescriptor<WeightEntryRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    func workout(id: UUID) -> WorkoutRecord? {
        var descriptor = FetchDescriptor<WorkoutRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    func workoutExercise(id: UUID) -> WorkoutExerciseRecord? {
        var descriptor = FetchDescriptor<WorkoutExerciseRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    func exerciseSet(id: UUID) -> ExerciseSetRecord? {
        var descriptor = FetchDescriptor<ExerciseSetRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    func ingredients(recipeID: UUID) -> [RecipeIngredientRecord] {
        let descriptor = FetchDescriptor<RecipeIngredientRecord>(
            predicate: #Predicate { $0.recipeID == recipeID },
            sortBy: [SortDescriptor(\.position)]
        )
        return (try? context.fetch(descriptor)) ?? []
    }

    func exercises(workoutID: UUID) -> [WorkoutExerciseRecord] {
        let descriptor = FetchDescriptor<WorkoutExerciseRecord>(
            predicate: #Predicate { $0.workoutID == workoutID },
            sortBy: [SortDescriptor(\.position)]
        )
        return (try? context.fetch(descriptor)) ?? []
    }

    func sets(workoutExerciseID: UUID) -> [ExerciseSetRecord] {
        let descriptor = FetchDescriptor<ExerciseSetRecord>(
            predicate: #Predicate { $0.workoutExerciseID == workoutExerciseID },
            sortBy: [SortDescriptor(\.position)]
        )
        return (try? context.fetch(descriptor)) ?? []
    }

    /// Speichert ein Lebensmittel aus Suche oder Scan als lokale Kopie.
    @discardableResult
    func cacheFood(_ dto: FoodDTO) -> FoodRecord {
        if let existing = food(id: dto.id) {
            existing.apply(dto)
            return existing
        }
        let created = FoodRecord(dto: dto)
        context.insert(created)
        return created
    }

    // MARK: - Erfolge

    func achievement(id: UUID) -> AchievementRecord? {
        var descriptor = FetchDescriptor<AchievementRecord>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return try? context.fetch(descriptor).first
    }

    /// Alle Zeilen, auch vom Server entfernte (`revoked`).
    func achievements() -> [AchievementRecord] {
        (try? context.fetch(FetchDescriptor<AchievementRecord>(sortBy: [SortDescriptor(\.unlockedAt)]))) ?? []
    }

    /// Schaltet einen Erfolg frei, falls es ihn noch nicht gibt.
    @discardableResult
    func unlockAchievement(key: String, celebrated: Bool = false) -> AchievementRecord? {
        guard !achievements().contains(where: { $0.key == key }) else { return nil }
        let record = AchievementRecord(key: key, celebrated: celebrated)
        context.insert(record)
        markChanged(.achievement, id: record.id)
        return record
    }

    /// Kennzahlen, aus denen sich die Erfolge ergeben.
    func achievementInput(today: Day = Day.today()) -> AchievementInput {
        var input = AchievementInput(today: today)
        let current = profile()
        input.calorieGoal = current.calorieGoalKcal
        input.waterGoalMl = current.waterGoalMl ?? StatsCalculator.defaultWaterGoalMl
        input.weightGoalKg = current.weightGoalKg
        input.goal = current.goal
        for entry in (try? context.fetch(FetchDescriptor<FoodEntryRecord>())) ?? [] {
            if let day = Day(entry.day) { input.caloriesByDay[day, default: 0] += entry.kcal }
        }
        for entry in (try? context.fetch(FetchDescriptor<WaterEntryRecord>())) ?? [] {
            if let day = Day(entry.day) { input.waterByDay[day, default: 0] += entry.amountMl }
        }
        let workouts = (try? context.fetch(FetchDescriptor<WorkoutRecord>())) ?? []
        input.finishedWorkouts = workouts.filter(\.isFinished).count
        for set in (try? context.fetch(FetchDescriptor<ExerciseSetRecord>())) ?? [] where set.completed {
            input.totalVolumeKg += Double(set.reps ?? 0) * (set.weightKg ?? 0)
        }
        let weights = (try? context.fetch(FetchDescriptor<WeightEntryRecord>(sortBy: [SortDescriptor(\.day)]))) ?? []
        input.weightEntryCount = weights.count
        input.latestWeightKg = weights.last?.weightKg
        return input
    }

    // MARK: - Lebensmittelsuche auf dem Gerät

    /// Lokale Treffer für die Suche (Name oder Marke enthält den Begriff).
    ///
    /// Gefiltert wird in Swift, nicht in der Abfrage: SwiftData kann eine
    /// Textsuche über das optionale Feld `brand` nicht nach SQL übersetzen und
    /// bricht dann mit einer nicht abfangbaren Ausnahme ab. Der lokale Bestand
    /// ist klein (eigene und zuletzt verwendete Lebensmittel).
    func searchFoods(_ term: String, limit: Int = 25) -> [FoodRecord] {
        let needle = term.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !needle.isEmpty else { return [] }
        let all = (try? context.fetch(FetchDescriptor<FoodRecord>(sortBy: [SortDescriptor(\.name)]))) ?? []
        let matches = all.lazy.filter { food in
            food.name.localizedStandardContains(needle) || (food.brand?.localizedStandardContains(needle) ?? false)
        }
        return Array(matches.prefix(limit))
    }

    func food(barcode: String) -> FoodRecord? {
        let descriptor = FetchDescriptor<FoodRecord>(predicate: #Predicate { $0.barcode == barcode })
        return (try? context.fetch(descriptor))?.first
    }

    // MARK: - Löschen mit abhängigen Zeilen

    func deleteWorkout(_ workout: WorkoutRecord) {
        for exercise in exercises(workoutID: workout.id) {
            deleteWorkoutExercise(exercise, enqueue: false)
        }
        // Der Server löscht Übungen und Sätze mit dem Workout kaskadierend.
        markDeleted(.workout, id: workout.id)
        context.delete(workout)
    }

    func deleteWorkoutExercise(_ exercise: WorkoutExerciseRecord, enqueue: Bool = true) {
        for set in sets(workoutExerciseID: exercise.id) {
            context.delete(set)
        }
        if enqueue { markDeleted(.workoutExercise, id: exercise.id) }
        context.delete(exercise)
    }

    func deleteRecipe(_ recipe: RecipeRecord) {
        for ingredient in ingredients(recipeID: recipe.id) {
            context.delete(ingredient)
        }
        markDeleted(.recipe, id: recipe.id)
        context.delete(recipe)
    }

    // MARK: - Alles neu hochladen / alles löschen

    /// Merkt alle eigenen Zeilen zum Hochladen vor (nach dem Anlegen eines
    /// neuen Kontos, wenn das alte Token ungültig wurde).
    func enqueueEverything() {
        let current = profile()
        markChanged(.profile, id: current.id)
        for item in (try? context.fetch(FetchDescriptor<FoodRecord>(predicate: FoodRecord.ownedOnly))) ?? [] {
            markChanged(.food, id: item.id)
        }
        for item in (try? context.fetch(FetchDescriptor<RecipeRecord>())) ?? [] { markChanged(.recipe, id: item.id) }
        for item in (try? context.fetch(FetchDescriptor<RecipeIngredientRecord>())) ?? [] {
            markChanged(.recipeIngredient, id: item.id)
        }
        for item in (try? context.fetch(FetchDescriptor<FoodEntryRecord>())) ?? [] { markChanged(.foodEntry, id: item.id) }
        for item in (try? context.fetch(FetchDescriptor<WaterEntryRecord>())) ?? [] { markChanged(.waterEntry, id: item.id) }
        for item in (try? context.fetch(FetchDescriptor<WeightEntryRecord>())) ?? [] { markChanged(.weightEntry, id: item.id) }
        for item in (try? context.fetch(FetchDescriptor<WorkoutRecord>())) ?? [] { markChanged(.workout, id: item.id) }
        for item in (try? context.fetch(FetchDescriptor<WorkoutExerciseRecord>())) ?? [] {
            markChanged(.workoutExercise, id: item.id)
        }
        for item in (try? context.fetch(FetchDescriptor<ExerciseSetRecord>())) ?? [] { markChanged(.exerciseSet, id: item.id) }
        for item in achievements() where !item.revoked { markChanged(.achievement, id: item.id) }
    }

    /// Entfernt alle persönlichen Daten vom Gerät (Kontolöschung, Wiederherstellung).
    /// Die Zeilen werden einzeln gelöscht, damit offene `@Query`-Ansichten folgen.
    func wipePersonalData() {
        do {
            try deleteAll(ProfileRecord.self)
            try deleteAll(FoodRecord.self)
            try deleteAll(RecipeRecord.self)
            try deleteAll(RecipeIngredientRecord.self)
            try deleteAll(FoodEntryRecord.self)
            try deleteAll(WaterEntryRecord.self)
            try deleteAll(WeightEntryRecord.self)
            try deleteAll(WorkoutRecord.self)
            try deleteAll(WorkoutExerciseRecord.self)
            try deleteAll(ExerciseSetRecord.self)
            try deleteAll(AchievementRecord.self)
            try deleteAll(OutboxItem.self)
            syncState().cursor = "0"
            syncState().lastSyncAt = nil
            try context.save()
        } catch {
            assertionFailure("Löschen der lokalen Daten fehlgeschlagen: \(error)")
        }
    }

    private func deleteAll<Model: PersistentModel>(_ type: Model.Type) throws {
        for item in try context.fetch(FetchDescriptor<Model>()) {
            context.delete(item)
        }
    }

    // MARK: - SyncLocalStore

    func pendingOperations(limit: Int) throws -> [PendingOperation] {
        var descriptor = FetchDescriptor<OutboxItem>(sortBy: [SortDescriptor(\.sequence)])
        descriptor.fetchLimit = limit
        return try context.fetch(descriptor).compactMap { item in
            guard let entity = SyncEntity(rawValue: item.entityRaw),
                  let kind = PendingOperation.Kind(rawValue: item.kindRaw)
            else { return nil }
            return PendingOperation(id: item.id, entity: entity, recordID: item.recordID, kind: kind)
        }
    }

    func currentRecord(entity: SyncEntity, id: UUID) throws -> SyncRecord? {
        switch entity {
        case .profile:
            // Es gibt genau ein Profil; seine ID kann sich bei der Registrierung ändern.
            return .profile(profile().dto)
        case .food:
            guard let record = food(id: id), record.owned || record.source == .openFoodFacts else { return nil }
            return .food(record.dto)
        case .recipe: return recipe(id: id).map { .recipe($0.dto) }
        case .recipeIngredient: return recipeIngredient(id: id).map { .recipeIngredient($0.dto) }
        case .foodEntry: return foodEntry(id: id).map { .foodEntry($0.dto) }
        case .waterEntry: return waterEntry(id: id).map { .waterEntry($0.dto) }
        case .weightEntry: return weightEntry(id: id).map { .weightEntry($0.dto) }
        case .workout: return workout(id: id).map { .workout($0.dto) }
        case .workoutExercise: return workoutExercise(id: id).map { .workoutExercise($0.dto) }
        case .exerciseSet: return exerciseSet(id: id).map { .exerciseSet($0.dto) }
        case .achievement: return achievement(id: id).map { .achievement($0.dto) }
        }
    }

    func removeOperations(_ ids: [UUID]) throws {
        guard !ids.isEmpty else { return }
        let items = try context.fetch(FetchDescriptor<OutboxItem>(predicate: #Predicate { ids.contains($0.id) }))
        for item in items { context.delete(item) }
    }

    func hasPendingOperation(entity: SyncEntity, id: UUID) throws -> Bool {
        let raw = entity.rawValue
        if entity == .profile {
            return try context.fetchCount(FetchDescriptor<OutboxItem>(predicate: #Predicate { $0.entityRaw == raw })) > 0
        }
        let descriptor = FetchDescriptor<OutboxItem>(predicate: #Predicate { $0.entityRaw == raw && $0.recordID == id })
        return try context.fetchCount(descriptor) > 0
    }

    func upsertFromServer(_ record: SyncRecord) throws {
        switch record {
        case .profile(let dto):
            profile().apply(dto)
        case .food(let dto):
            cacheFood(dto)
        case .recipe(let dto):
            if let existing = recipe(id: dto.id) { existing.apply(dto) } else { context.insert(RecipeRecord(dto: dto)) }
        case .recipeIngredient(let dto):
            if let existing = recipeIngredient(id: dto.id) {
                existing.apply(dto)
            } else {
                context.insert(RecipeIngredientRecord(dto: dto))
            }
        case .foodEntry(let dto):
            if let existing = foodEntry(id: dto.id) { existing.apply(dto) } else { context.insert(FoodEntryRecord(dto: dto)) }
        case .waterEntry(let dto):
            if let existing = waterEntry(id: dto.id) { existing.apply(dto) } else { context.insert(WaterEntryRecord(dto: dto)) }
        case .weightEntry(let dto):
            if let existing = weightEntry(id: dto.id) { existing.apply(dto) } else { context.insert(WeightEntryRecord(dto: dto)) }
        case .workout(let dto):
            if let existing = workout(id: dto.id) { existing.apply(dto) } else { context.insert(WorkoutRecord(dto: dto)) }
        case .workoutExercise(let dto):
            if let existing = workoutExercise(id: dto.id) {
                existing.apply(dto)
            } else {
                context.insert(WorkoutExerciseRecord(dto: dto))
            }
            // Sätze, die vor ihrer Übung eintrafen, erhalten jetzt das richtige Workout.
            for set in sets(workoutExerciseID: dto.id) where set.workoutID != dto.workoutId {
                set.workoutID = dto.workoutId
            }
        case .exerciseSet(let dto):
            if let existing = exerciseSet(id: dto.id) {
                existing.apply(dto)
            } else {
                // Die Workout-ID folgt aus der Übung; trifft die Übung später ein, setzt sie sie nach.
                let workoutID = workoutExercise(id: dto.workoutExerciseId)?.workoutID ?? dto.workoutExerciseId
                let created = ExerciseSetRecord(
                    id: dto.id, workoutExerciseID: dto.workoutExerciseId, workoutID: workoutID, position: dto.position
                )
                created.apply(dto)
                context.insert(created)
            }
        case .achievement(let dto):
            // Pro Konto gibt es jeden Erfolg einmal: Eine lokale Zeile mit demselben
            // Schlüssel weicht der Zeile vom Server. Gefeiert wird sie nicht erneut.
            for duplicate in achievements() where duplicate.key == dto.key && duplicate.id != dto.id {
                context.delete(duplicate)
            }
            if let existing = achievement(id: dto.id) {
                existing.key = dto.key
                existing.unlockedAt = dto.unlockedAt
                existing.revoked = false
            } else {
                context.insert(AchievementRecord(id: dto.id, key: dto.key, unlockedAt: dto.unlockedAt, celebrated: true))
            }
        }
    }

    private func remove(_ model: (any PersistentModel)?) {
        if let model { context.delete(model) }
    }

    func deleteFromServer(entity: SyncEntity, id: UUID) throws {
        switch entity {
        case .profile: break
        case .food: remove(food(id: id))
        case .recipe: remove(recipe(id: id))
        case .recipeIngredient: remove(recipeIngredient(id: id))
        case .foodEntry: remove(foodEntry(id: id))
        case .waterEntry: remove(waterEntry(id: id))
        case .weightEntry: remove(weightEntry(id: id))
        case .workout: remove(workout(id: id))
        case .workoutExercise: remove(workoutExercise(id: id))
        case .exerciseSet: remove(exerciseSet(id: id))
        case .achievement:
            // Löschungen gewinnen: Die Zeile bleibt als Merker, sonst würde der
            // Erfolg beim nächsten Prüfen unter neuer ID wieder entstehen.
            achievement(id: id)?.revoked = true
        }
    }

    func applyLibrary(exercises: [ExerciseDTO], guides: [GuideDTO]) throws {
        let existingExercises = Dictionary(
            uniqueKeysWithValues: try context.fetch(FetchDescriptor<ExerciseRecord>()).map { ($0.id, $0) }
        )
        for dto in exercises {
            if dto.deletedAt != nil {
                remove(existingExercises[dto.id])
            } else if let existing = existingExercises[dto.id] {
                existing.apply(dto)
            } else {
                context.insert(ExerciseRecord(dto: dto))
            }
        }
        let existingGuides = Dictionary(
            uniqueKeysWithValues: try context.fetch(FetchDescriptor<GuideRecord>()).map { ($0.id, $0) }
        )
        for dto in guides {
            if dto.deletedAt != nil {
                remove(existingGuides[dto.id])
            } else if let existing = existingGuides[dto.id] {
                existing.apply(dto)
            } else {
                context.insert(GuideRecord(dto: dto))
            }
        }
    }

    func loadCursor() throws -> String {
        syncState().cursor
    }

    func saveCursor(_ cursor: String) throws {
        syncState().cursor = cursor
    }

    func commit() throws {
        try context.save()
    }

    // MARK: - Bibliothek aus dem App-Bundle

    /// Spielt beim ersten Start die mitgelieferte Übungsbibliothek und die
    /// Guides ein, damit die App ohne Netz nutzbar ist.
    func seedLibraryIfNeeded(bundle: Bundle = .main) {
        let state = syncState()
        guard !state.librarySeeded else { return }
        let decoder = JSONCoding.makeDecoder()
        func load<T: Decodable>(_ name: String) -> [T] {
            guard let url = bundle.url(forResource: name, withExtension: "json"),
                  let data = try? Data(contentsOf: url),
                  let items = try? decoder.decode([T].self, from: data)
            else { return [] }
            return items
        }
        let exercises: [ExerciseDTO] = load("exercises")
        let guides: [GuideDTO] = load("guides")
        do {
            try applyLibrary(exercises: exercises, guides: guides)
            state.librarySeeded = !exercises.isEmpty
            try context.save()
        } catch {
            assertionFailure("Bibliothek konnte nicht eingespielt werden: \(error)")
        }
    }
}
