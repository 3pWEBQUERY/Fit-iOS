import Foundation
import SwiftData

/// SwiftData-Modelle. Sie sind nur lokaler Cache und Offline-Puffer; Quelle
/// der Wahrheit ist das Backend. Fremdschlüssel sind schlichte `UUID`-Felder
/// (keine `@Relationship`), damit die Reihenfolge beim Sync keine Rolle spielt.

@Model
final class ProfileRecord {
    @Attribute(.unique) var id: UUID
    /// `false`, solange das Konto noch nicht beim Server registriert ist.
    var isRegistered: Bool
    var displayName: String?
    var appleLinked: Bool
    /// E-Mail-Adresse, falls das Konto eine Anmeldung mit Passwort hat.
    var email: String?
    /// Profilbild (Medien-ID).
    var avatarID: UUID?
    /// Wessen Stories gezeigt werden und wofür es Mitteilungen gibt.
    var storyScopeRaw: String?
    var pushScopeRaw: String?
    var birthYear: Int?
    var sexRaw: String?
    var heightCm: Double?
    var activityRaw: String?
    var goalRaw: String?
    var calorieGoalKcal: Int?
    var proteinGoalG: Int?
    var carbsGoalG: Int?
    var fatGoalG: Int?
    var waterGoalMl: Int?
    var weightGoalKg: Double?
    var consentAt: Date?
    var consentVersion: String?
    var onboardingCompletedAt: Date?
    var isBlocked: Bool
    /// Nur lokal: Zugriff auf Apple Health gewünscht.
    var healthKitEnabled: Bool

    init(id: UUID = UUID()) {
        self.id = id
        self.isRegistered = false
        self.appleLinked = false
        self.isBlocked = false
        self.healthKitEnabled = false
    }

    var sex: Sex? {
        get { sexRaw.flatMap(Sex.init(rawValue:)) }
        set { sexRaw = newValue?.rawValue }
    }

    var activityLevel: ActivityLevel? {
        get { activityRaw.flatMap(ActivityLevel.init(rawValue:)) }
        set { activityRaw = newValue?.rawValue }
    }

    var goal: Goal? {
        get { goalRaw.flatMap(Goal.init(rawValue:)) }
        set { goalRaw = newValue?.rawValue }
    }

    var storyScope: StoryScope {
        get { storyScopeRaw.flatMap(StoryScope.init(rawValue:)) ?? .following }
        set { storyScopeRaw = newValue.rawValue }
    }

    var pushScope: PushScope {
        get { pushScopeRaw.flatMap(PushScope.init(rawValue:)) ?? .following }
        set { pushScopeRaw = newValue.rawValue }
    }
}

@Model
final class FoodRecord {
    @Attribute(.unique) var id: UUID
    /// Eigenes Lebensmittel (wird synchronisiert) oder Kopie eines globalen.
    var owned: Bool
    var sourceRaw: String
    var barcode: String?
    var name: String
    var brand: String?
    var servingSizeG: Double?
    var servingLabel: String?
    var kcal: Double?
    var proteinG: Double?
    var carbsG: Double?
    var sugarG: Double?
    var fatG: Double?
    var saturatedFatG: Double?
    var fiberG: Double?
    var saltG: Double?
    var imageID: UUID?
    var verified: Bool
    /// Für «Zuletzt verwendet» in der Suche.
    var lastUsedAt: Date?

    init(id: UUID, name: String, sourceRaw: String, owned: Bool) {
        self.id = id
        self.name = name
        self.sourceRaw = sourceRaw
        self.owned = owned
        self.verified = false
    }

    var source: FoodSource { FoodSource(rawValue: sourceRaw) ?? .admin }

    var per100g: NutrientsPer100g {
        NutrientsPer100g(
            kcal: kcal, proteinG: proteinG, carbsG: carbsG, sugarG: sugarG,
            fatG: fatG, saturatedFatG: saturatedFatG, fiberG: fiberG, saltG: saltG
        )
    }
}

@Model
final class RecipeRecord {
    @Attribute(.unique) var id: UUID
    var name: String
    var servings: Double
    var notes: String?
    var imageID: UUID?
    var createdAt: Date

    init(id: UUID = UUID(), name: String, servings: Double = 1) {
        self.id = id
        self.name = name
        self.servings = servings
        self.createdAt = Date()
    }
}

@Model
final class RecipeIngredientRecord {
    @Attribute(.unique) var id: UUID
    var recipeID: UUID
    var foodID: UUID
    var grams: Double
    var position: Int

    init(id: UUID = UUID(), recipeID: UUID, foodID: UUID, grams: Double, position: Int) {
        self.id = id
        self.recipeID = recipeID
        self.foodID = foodID
        self.grams = grams
        self.position = position
    }
}

@Model
final class FoodEntryRecord {
    @Attribute(.unique) var id: UUID
    /// Kalendertag `JJJJ-MM-TT`.
    var day: String
    var mealRaw: String
    var foodID: UUID?
    var recipeID: UUID?
    var grams: Double
    var foodName: String
    var brand: String?
    var kcal: Double
    var proteinG: Double
    var carbsG: Double
    var fatG: Double
    var sugarG: Double?
    var saturatedFatG: Double?
    var fiberG: Double?
    var saltG: Double?
    /// Bild auf dem Server (nach erfolgreichem Upload).
    var imageID: UUID?
    /// Dateiname eines noch nicht hochgeladenen Fotos.
    var pendingImageFile: String?
    var note: String?
    var createdAt: Date

    init(id: UUID = UUID(), day: Day, meal: MealType, foodName: String, grams: Double, totals: NutrientTotals) {
        self.id = id
        self.day = day.value
        self.mealRaw = meal.rawValue
        self.foodName = foodName
        self.grams = grams
        self.kcal = totals.kcal
        self.proteinG = totals.proteinG
        self.carbsG = totals.carbsG
        self.fatG = totals.fatG
        self.sugarG = totals.sugarG
        self.saturatedFatG = totals.saturatedFatG
        self.fiberG = totals.fiberG
        self.saltG = totals.saltG
        self.createdAt = Date()
    }

    var meal: MealType {
        get { MealType(rawValue: mealRaw) ?? .snack }
        set { mealRaw = newValue.rawValue }
    }

    var totals: NutrientTotals {
        get {
            NutrientTotals(
                kcal: kcal, proteinG: proteinG, carbsG: carbsG, fatG: fatG,
                sugarG: sugarG, saturatedFatG: saturatedFatG, fiberG: fiberG, saltG: saltG
            )
        }
        set {
            kcal = newValue.kcal
            proteinG = newValue.proteinG
            carbsG = newValue.carbsG
            fatG = newValue.fatG
            sugarG = newValue.sugarG
            saturatedFatG = newValue.saturatedFatG
            fiberG = newValue.fiberG
            saltG = newValue.saltG
        }
    }
}

@Model
final class WaterEntryRecord {
    @Attribute(.unique) var id: UUID
    var day: String
    var amountMl: Int
    var loggedAt: Date

    init(id: UUID = UUID(), day: Day, amountMl: Int, loggedAt: Date = Date()) {
        self.id = id
        self.day = day.value
        self.amountMl = amountMl
        self.loggedAt = loggedAt
    }
}

@Model
final class WeightEntryRecord {
    @Attribute(.unique) var id: UUID
    var day: String
    var weightKg: Double
    var note: String?

    init(id: UUID = UUID(), day: Day, weightKg: Double, note: String? = nil) {
        self.id = id
        self.day = day.value
        self.weightKg = weightKg
        self.note = note
    }
}

@Model
final class WorkoutRecord {
    @Attribute(.unique) var id: UUID
    var name: String
    var day: String
    var startedAt: Date?
    var finishedAt: Date?
    var notes: String?
    var createdAt: Date

    init(id: UUID = UUID(), name: String, day: Day, startedAt: Date? = nil) {
        self.id = id
        self.name = name
        self.day = day.value
        self.startedAt = startedAt
        self.createdAt = Date()
    }

    var isFinished: Bool { finishedAt != nil }
}

@Model
final class WorkoutExerciseRecord {
    @Attribute(.unique) var id: UUID
    var workoutID: UUID
    var exerciseID: UUID?
    var exerciseName: String
    var position: Int
    var notes: String?

    init(id: UUID = UUID(), workoutID: UUID, exerciseID: UUID?, exerciseName: String, position: Int) {
        self.id = id
        self.workoutID = workoutID
        self.exerciseID = exerciseID
        self.exerciseName = exerciseName
        self.position = position
    }
}

@Model
final class ExerciseSetRecord {
    @Attribute(.unique) var id: UUID
    var workoutExerciseID: UUID
    /// Für Auswertungen ohne Umweg über die Übung.
    var workoutID: UUID
    var position: Int
    var reps: Int?
    var weightKg: Double?
    var durationSec: Int?
    var completed: Bool

    init(id: UUID = UUID(), workoutExerciseID: UUID, workoutID: UUID, position: Int, reps: Int? = nil, weightKg: Double? = nil) {
        self.id = id
        self.workoutExerciseID = workoutExerciseID
        self.workoutID = workoutID
        self.position = position
        self.reps = reps
        self.weightKg = weightKg
        self.completed = false
    }
}

@Model
final class ExerciseRecord {
    @Attribute(.unique) var id: UUID
    var name: String
    var muscleGroupRaw: String
    var secondaryMusclesRaw: [String]
    var equipment: String?
    var instructions: String
    var tips: [String]
    var imageID: UUID?

    init(dto: ExerciseDTO) {
        self.id = dto.id
        self.name = dto.name
        self.muscleGroupRaw = dto.muscleGroup
        self.secondaryMusclesRaw = dto.secondaryMuscles
        self.equipment = dto.equipment
        self.instructions = dto.instructions
        self.tips = dto.tips
        self.imageID = dto.imageId
    }

    func apply(_ dto: ExerciseDTO) {
        name = dto.name
        muscleGroupRaw = dto.muscleGroup
        secondaryMusclesRaw = dto.secondaryMuscles
        equipment = dto.equipment
        instructions = dto.instructions
        tips = dto.tips
        imageID = dto.imageId
    }

    var muscleGroupTitle: String { MuscleGroup.title(forRaw: muscleGroupRaw) }
}

@Model
final class GuideRecord {
    @Attribute(.unique) var id: UUID
    var slug: String
    var categoryRaw: String
    var title: String
    var summary: String
    var body: String
    var readingMinutes: Int
    var position: Int
    var imageID: UUID?

    init(dto: GuideDTO) {
        self.id = dto.id
        self.slug = dto.slug
        self.categoryRaw = dto.category
        self.title = dto.title
        self.summary = dto.summary
        self.body = dto.body
        self.readingMinutes = dto.readingMinutes
        self.position = dto.position
        self.imageID = dto.imageId
    }

    func apply(_ dto: GuideDTO) {
        slug = dto.slug
        categoryRaw = dto.category
        title = dto.title
        summary = dto.summary
        body = dto.body
        readingMinutes = dto.readingMinutes
        position = dto.position
        imageID = dto.imageId
    }
}

/// Ausstehende lokale Änderung, die noch an den Server gesendet werden muss.
@Model
final class OutboxItem {
    @Attribute(.unique) var id: UUID
    var entityRaw: String
    var recordID: UUID
    var kindRaw: String
    /// Reihenfolge der Erfassung (Eltern vor Kindern).
    var sequence: Int

    init(entity: SyncEntity, recordID: UUID, kind: PendingOperation.Kind, sequence: Int) {
        self.id = UUID()
        self.entityRaw = entity.rawValue
        self.recordID = recordID
        self.kindRaw = kind.rawValue
        self.sequence = sequence
    }
}

/// Freigeschalteter Erfolg (Plakette).
@Model
final class AchievementRecord {
    @Attribute(.unique) var id: UUID
    var key: String
    var unlockedAt: Date
    /// Nur lokal: Die Feier wurde auf diesem Gerät schon gezeigt.
    var celebrated: Bool
    /// Nur lokal: Der Server hat den Erfolg entfernt (Moderation). Die Zeile
    /// bleibt als Merker, damit die App ihn nicht sofort wieder freischaltet;
    /// angezeigt wird sie nicht.
    var revoked: Bool = false

    init(id: UUID = UUID(), key: String, unlockedAt: Date = Date(), celebrated: Bool = false) {
        self.id = id
        self.key = key
        self.unlockedAt = unlockedAt
        self.celebrated = celebrated
    }
}

/// Stand der Synchronisation (genau eine Zeile).
@Model
final class SyncStateRecord {
    var cursor: String
    var lastSyncAt: Date?
    /// Bibliothek aus dem App-Bundle wurde eingespielt.
    var librarySeeded: Bool

    init() {
        self.cursor = "0"
        self.librarySeeded = false
    }
}

extension FoodRecord {
    /// Abfragen der Lebensmittelsuche («Zuletzt verwendet», «Eigene Lebensmittel»).
    static let recentlyUsed = #Predicate<FoodRecord> { $0.lastUsedAt != nil }
    static let ownedOnly = #Predicate<FoodRecord> { $0.owned }
}

extension PersistentModel {
    /// `true`, sobald die Zeile gelöscht wurde. Ansichten, die eine Zeile über
    /// eine Navigation hinweg halten, prüfen das, bevor sie Felder lesen.
    var isRemoved: Bool { isDeleted || modelContext == nil }
}

enum FitSchema {
    static let models: [any PersistentModel.Type] = [
        ProfileRecord.self, FoodRecord.self, RecipeRecord.self, RecipeIngredientRecord.self,
        FoodEntryRecord.self, WaterEntryRecord.self, WeightEntryRecord.self, WorkoutRecord.self,
        WorkoutExerciseRecord.self, ExerciseSetRecord.self, ExerciseRecord.self, GuideRecord.self,
        AchievementRecord.self, OutboxItem.self, SyncStateRecord.self,
    ]

    static func makeContainer(inMemory: Bool = false) throws -> ModelContainer {
        let schema = Schema(models)
        // Beim ersten Start fehlt der Ordner noch; SwiftData legt ihn sonst erst
        // nach einigen Fehlversuchen an.
        if !inMemory {
            try? FileManager.default.createDirectory(
                at: URL.applicationSupportDirectory, withIntermediateDirectories: true
            )
        }
        let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: inMemory)
        return try ModelContainer(for: schema, configurations: [configuration])
    }
}
