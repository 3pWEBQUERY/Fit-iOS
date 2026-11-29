import Foundation

/// Wire-Formate der Synchronisation. Die Feldnamen entsprechen dem JSON der
/// API (`apps/web/src/lib/sync/serialize.ts`). Vom Server gesteuerte
/// Aufzählungen (Quelle, Muskelgruppe, Kategorie) bleiben Strings, damit
/// ältere App-Versionen neue Werte nicht als Fehler behandeln.

enum SyncEntity: String, Codable, CaseIterable, Sendable {
    case profile
    case food
    case recipe
    case recipeIngredient
    case foodEntry
    case waterEntry
    case weightEntry
    case workout
    case workoutExercise
    case exerciseSet
    case achievement
}

struct ProfileDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var displayName: String?
    var appleLinked: Bool?
    var birthYear: Int?
    var sex: Sex?
    var heightCm: Double?
    var activityLevel: ActivityLevel?
    var goal: Goal?
    var calorieGoalKcal: Int?
    var proteinGoalG: Int?
    var carbsGoalG: Int?
    var fatGoalG: Int?
    var waterGoalMl: Int?
    var weightGoalKg: Double?
    var consentAt: Date?
    var consentVersion: String?
    var onboardingCompletedAt: Date?
    var blocked: Bool?
    /// Nur lesend vom Server: Anmeldung mit E-Mail und Passwort.
    var email: String? = nil
    var hasPassword: Bool? = nil
    /// Profilbild und Einstellungen für Stories und Mitteilungen.
    var avatarId: UUID? = nil
    var storyScope: StoryScope? = nil
    var pushScope: PushScope? = nil
}

struct FoodDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    /// `true`, wenn das Lebensmittel der Person gehört (eigenes Lebensmittel).
    var owned: Bool?
    var source: String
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
    var imageId: UUID?
    var verified: Bool?

    var per100g: NutrientsPer100g {
        NutrientsPer100g(
            kcal: kcal, proteinG: proteinG, carbsG: carbsG, sugarG: sugarG,
            fatG: fatG, saturatedFatG: saturatedFatG, fiberG: fiberG, saltG: saltG
        )
    }
}

struct RecipeDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var name: String
    var servings: Double
    var notes: String?
    var imageId: UUID?
}

struct RecipeIngredientDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var recipeId: UUID
    var foodId: UUID
    var grams: Double
    var position: Int
}

struct FoodEntryDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var date: Day
    var meal: MealType
    var foodId: UUID?
    var recipeId: UUID?
    var grams: Double
    var foodName: String
    var brand: String?
    var kcal: Double
    var proteinG: Double
    var carbsG: Double
    var sugarG: Double?
    var fatG: Double
    var saturatedFatG: Double?
    var fiberG: Double?
    var saltG: Double?
    var imageId: UUID?
    var note: String?

    var totals: NutrientTotals {
        NutrientTotals(
            kcal: kcal, proteinG: proteinG, carbsG: carbsG, fatG: fatG,
            sugarG: sugarG, saturatedFatG: saturatedFatG, fiberG: fiberG, saltG: saltG
        )
    }
}

struct WaterEntryDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var date: Day
    var amountMl: Int
    var loggedAt: Date
}

struct WeightEntryDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var date: Day
    var weightKg: Double
    var note: String?
}

struct WorkoutDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var name: String
    var date: Day
    var startedAt: Date?
    var finishedAt: Date?
    var notes: String?
}

struct WorkoutExerciseDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var workoutId: UUID
    var exerciseId: UUID?
    var exerciseName: String
    var position: Int
    var notes: String?
}

struct ExerciseSetDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var workoutExerciseId: UUID
    var position: Int
    var reps: Int?
    var weightKg: Double?
    var durationSec: Int?
    var completed: Bool
}

/// Freigeschalteter Erfolg (Plakette). Pro Konto gibt es jeden Schlüssel einmal.
struct AchievementDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var key: String
    var unlockedAt: Date
}

/// Bibliotheksübung. Dasselbe Format hat die mitgelieferte `exercises.json`.
struct ExerciseDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var name: String
    var muscleGroup: String
    var secondaryMuscles: [String]
    var equipment: String?
    var instructions: String
    var tips: [String]
    var imageId: UUID?
}

/// Guide. Dasselbe Format hat die mitgelieferte `guides.json`.
struct GuideDTO: Codable, Equatable, Sendable {
    var id: UUID
    var deletedAt: Date?
    var rev: String?
    var slug: String
    var category: String
    var title: String
    var summary: String
    var body: String
    var readingMinutes: Int
    var position: Int
    var imageId: UUID?
}

/// Eine synchronisierbare Zeile samt Entität.
enum SyncRecord: Equatable, Sendable {
    case profile(ProfileDTO)
    case food(FoodDTO)
    case recipe(RecipeDTO)
    case recipeIngredient(RecipeIngredientDTO)
    case foodEntry(FoodEntryDTO)
    case waterEntry(WaterEntryDTO)
    case weightEntry(WeightEntryDTO)
    case workout(WorkoutDTO)
    case workoutExercise(WorkoutExerciseDTO)
    case exerciseSet(ExerciseSetDTO)
    case achievement(AchievementDTO)

    var entity: SyncEntity {
        switch self {
        case .profile: return .profile
        case .food: return .food
        case .recipe: return .recipe
        case .recipeIngredient: return .recipeIngredient
        case .foodEntry: return .foodEntry
        case .waterEntry: return .waterEntry
        case .weightEntry: return .weightEntry
        case .workout: return .workout
        case .workoutExercise: return .workoutExercise
        case .exerciseSet: return .exerciseSet
        case .achievement: return .achievement
        }
    }

    var id: UUID {
        switch self {
        case .profile(let dto): return dto.id
        case .food(let dto): return dto.id
        case .recipe(let dto): return dto.id
        case .recipeIngredient(let dto): return dto.id
        case .foodEntry(let dto): return dto.id
        case .waterEntry(let dto): return dto.id
        case .weightEntry(let dto): return dto.id
        case .workout(let dto): return dto.id
        case .workoutExercise(let dto): return dto.id
        case .exerciseSet(let dto): return dto.id
        case .achievement(let dto): return dto.id
        }
    }

    /// Vom Server als gelöscht markiert (Tombstone).
    var isDeleted: Bool {
        switch self {
        case .profile(let dto): return dto.deletedAt != nil
        case .food(let dto): return dto.deletedAt != nil
        case .recipe(let dto): return dto.deletedAt != nil
        case .recipeIngredient(let dto): return dto.deletedAt != nil
        case .foodEntry(let dto): return dto.deletedAt != nil
        case .waterEntry(let dto): return dto.deletedAt != nil
        case .weightEntry(let dto): return dto.deletedAt != nil
        case .workout(let dto): return dto.deletedAt != nil
        case .workoutExercise(let dto): return dto.deletedAt != nil
        case .exerciseSet(let dto): return dto.deletedAt != nil
        case .achievement(let dto): return dto.deletedAt != nil
        }
    }

    fileprivate func encodeData(to container: inout KeyedEncodingContainer<PushChange.CodingKeys>) throws {
        switch self {
        case .profile(let dto): try container.encode(dto, forKey: .data)
        case .food(let dto): try container.encode(dto, forKey: .data)
        case .recipe(let dto): try container.encode(dto, forKey: .data)
        case .recipeIngredient(let dto): try container.encode(dto, forKey: .data)
        case .foodEntry(let dto): try container.encode(dto, forKey: .data)
        case .waterEntry(let dto): try container.encode(dto, forKey: .data)
        case .weightEntry(let dto): try container.encode(dto, forKey: .data)
        case .workout(let dto): try container.encode(dto, forKey: .data)
        case .workoutExercise(let dto): try container.encode(dto, forKey: .data)
        case .exerciseSet(let dto): try container.encode(dto, forKey: .data)
        case .achievement(let dto): try container.encode(dto, forKey: .data)
        }
    }
}

/// Eine Änderung für `POST /sync/push`.
struct PushChange: Encodable, Equatable, Sendable {
    enum Operation: Equatable, Sendable {
        case upsert(SyncRecord)
        case delete
    }

    let entity: SyncEntity
    let id: UUID
    let operation: Operation

    static func upsert(_ record: SyncRecord) -> PushChange {
        PushChange(entity: record.entity, id: record.id, operation: .upsert(record))
    }

    static func delete(_ entity: SyncEntity, id: UUID) -> PushChange {
        PushChange(entity: entity, id: id, operation: .delete)
    }

    enum CodingKeys: String, CodingKey {
        case entity, op, id, data
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(entity, forKey: .entity)
        try container.encode(id.apiString, forKey: .id)
        switch operation {
        case .upsert(let record):
            try container.encode("upsert", forKey: .op)
            try record.encodeData(to: &container)
        case .delete:
            try container.encode("delete", forKey: .op)
        }
    }
}

struct PushRequest: Encodable, Sendable {
    let changes: [PushChange]
}

struct PushResult: Decodable, Equatable, Sendable {
    enum Status: String, Decodable, Sendable {
        /// Gespeichert.
        case applied
        /// Auf dem Server gelöscht; die Löschung gewinnt.
        case deleted
        /// Ungültig oder nicht erlaubt; die Änderung wird verworfen.
        case rejected
    }

    let entity: SyncEntity
    let id: UUID
    let status: Status
    let code: String?
    let message: String?
}

struct PushResponse: Decodable, Sendable {
    let results: [PushResult]
}

struct PullResponse: Decodable, Sendable {
    struct Changes: Decodable, Sendable {
        var profile: ProfileDTO?
        var foods: [FoodDTO] = []
        var recipes: [RecipeDTO] = []
        var recipeIngredients: [RecipeIngredientDTO] = []
        var foodEntries: [FoodEntryDTO] = []
        var waterEntries: [WaterEntryDTO] = []
        var weightEntries: [WeightEntryDTO] = []
        var workouts: [WorkoutDTO] = []
        var workoutExercises: [WorkoutExerciseDTO] = []
        var exerciseSets: [ExerciseSetDTO] = []
        var achievements: [AchievementDTO] = []
        var exercises: [ExerciseDTO] = []
        var guides: [GuideDTO] = []

        init() {}

        private enum CodingKeys: String, CodingKey {
            case profile, foods, recipes, recipeIngredients, foodEntries, waterEntries, weightEntries
            case workouts, workoutExercises, exerciseSets, achievements, exercises, guides
        }

        /// Fehlende Listen gelten als leer, damit die App auch mit einem Server
        /// spricht, der eine Entität noch nicht kennt.
        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            func list<T: Decodable>(_ key: CodingKeys) throws -> [T] {
                try container.decodeIfPresent([T].self, forKey: key) ?? []
            }
            profile = try container.decodeIfPresent(ProfileDTO.self, forKey: .profile)
            foods = try list(.foods)
            recipes = try list(.recipes)
            recipeIngredients = try list(.recipeIngredients)
            foodEntries = try list(.foodEntries)
            waterEntries = try list(.waterEntries)
            weightEntries = try list(.weightEntries)
            workouts = try list(.workouts)
            workoutExercises = try list(.workoutExercises)
            exerciseSets = try list(.exerciseSets)
            achievements = try list(.achievements)
            exercises = try list(.exercises)
            guides = try list(.guides)
        }

        /// Alle nutzerbezogenen Zeilen dieser Seite, Eltern vor Kindern.
        var records: [SyncRecord] {
            var result: [SyncRecord] = []
            if let profile { result.append(.profile(profile)) }
            result += foods.map(SyncRecord.food)
            result += recipes.map(SyncRecord.recipe)
            result += recipeIngredients.map(SyncRecord.recipeIngredient)
            result += foodEntries.map(SyncRecord.foodEntry)
            result += waterEntries.map(SyncRecord.waterEntry)
            result += weightEntries.map(SyncRecord.weightEntry)
            result += workouts.map(SyncRecord.workout)
            result += workoutExercises.map(SyncRecord.workoutExercise)
            result += exerciseSets.map(SyncRecord.exerciseSet)
            result += achievements.map(SyncRecord.achievement)
            return result
        }
    }

    /// Höchste gelieferte Revision; beim nächsten Pull als `cursor` mitsenden.
    var cursor: String
    var hasMore: Bool
    var changes: Changes

    init(cursor: String, hasMore: Bool, changes: Changes) {
        self.cursor = cursor
        self.hasMore = hasMore
        self.changes = changes
    }
}
