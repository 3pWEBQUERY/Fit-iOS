import Foundation

/// Umwandlung zwischen SwiftData-Zeilen und den Wire-Formaten der API.

extension ProfileRecord {
    var dto: ProfileDTO {
        ProfileDTO(
            id: id, deletedAt: nil, rev: nil, displayName: displayName, appleLinked: appleLinked,
            birthYear: birthYear, sex: sex, heightCm: heightCm, activityLevel: activityLevel, goal: goal,
            calorieGoalKcal: calorieGoalKcal, proteinGoalG: proteinGoalG, carbsGoalG: carbsGoalG,
            fatGoalG: fatGoalG, waterGoalMl: waterGoalMl, weightGoalKg: weightGoalKg, consentAt: consentAt,
            consentVersion: consentVersion, onboardingCompletedAt: onboardingCompletedAt, blocked: isBlocked,
            avatarId: avatarID, storyScope: storyScope, pushScope: pushScope
        )
    }

    func apply(_ dto: ProfileDTO) {
        id = dto.id
        isRegistered = true
        displayName = dto.displayName
        appleLinked = dto.appleLinked ?? appleLinked
        email = dto.email
        avatarID = dto.avatarId
        if let scope = dto.storyScope { storyScope = scope }
        if let scope = dto.pushScope { pushScope = scope }
        birthYear = dto.birthYear
        sex = dto.sex
        heightCm = dto.heightCm
        activityLevel = dto.activityLevel
        goal = dto.goal
        calorieGoalKcal = dto.calorieGoalKcal
        proteinGoalG = dto.proteinGoalG
        carbsGoalG = dto.carbsGoalG
        fatGoalG = dto.fatGoalG
        waterGoalMl = dto.waterGoalMl
        weightGoalKg = dto.weightGoalKg
        consentAt = dto.consentAt
        consentVersion = dto.consentVersion
        onboardingCompletedAt = dto.onboardingCompletedAt
        isBlocked = dto.blocked ?? false
    }
}

extension FoodRecord {
    convenience init(dto: FoodDTO) {
        self.init(id: dto.id, name: dto.name, sourceRaw: dto.source, owned: dto.owned ?? false)
        apply(dto)
    }

    var dto: FoodDTO {
        FoodDTO(
            id: id, deletedAt: nil, rev: nil, owned: owned, source: sourceRaw, barcode: barcode, name: name,
            brand: brand, servingSizeG: servingSizeG, servingLabel: servingLabel, kcal: kcal, proteinG: proteinG,
            carbsG: carbsG, sugarG: sugarG, fatG: fatG, saturatedFatG: saturatedFatG, fiberG: fiberG,
            saltG: saltG, imageId: imageID, verified: verified
        )
    }

    func apply(_ dto: FoodDTO) {
        owned = dto.owned ?? owned
        sourceRaw = dto.source
        barcode = dto.barcode
        name = dto.name
        brand = dto.brand
        servingSizeG = dto.servingSizeG
        servingLabel = dto.servingLabel
        kcal = dto.kcal
        proteinG = dto.proteinG
        carbsG = dto.carbsG
        sugarG = dto.sugarG
        fatG = dto.fatG
        saturatedFatG = dto.saturatedFatG
        fiberG = dto.fiberG
        saltG = dto.saltG
        imageID = dto.imageId
        verified = dto.verified ?? false
    }
}

extension RecipeRecord {
    convenience init(dto: RecipeDTO) {
        self.init(id: dto.id, name: dto.name, servings: dto.servings)
        apply(dto)
    }

    var dto: RecipeDTO {
        RecipeDTO(id: id, deletedAt: nil, rev: nil, name: name, servings: servings, notes: notes, imageId: imageID)
    }

    func apply(_ dto: RecipeDTO) {
        name = dto.name
        servings = dto.servings
        notes = dto.notes
        imageID = dto.imageId
    }
}

extension RecipeIngredientRecord {
    convenience init(dto: RecipeIngredientDTO) {
        self.init(id: dto.id, recipeID: dto.recipeId, foodID: dto.foodId, grams: dto.grams, position: dto.position)
    }

    var dto: RecipeIngredientDTO {
        RecipeIngredientDTO(id: id, deletedAt: nil, rev: nil, recipeId: recipeID, foodId: foodID, grams: grams, position: position)
    }

    func apply(_ dto: RecipeIngredientDTO) {
        recipeID = dto.recipeId
        foodID = dto.foodId
        grams = dto.grams
        position = dto.position
    }
}

extension FoodEntryRecord {
    convenience init(dto: FoodEntryDTO) {
        self.init(id: dto.id, day: dto.date, meal: dto.meal, foodName: dto.foodName, grams: dto.grams, totals: dto.totals)
        apply(dto)
    }

    var dto: FoodEntryDTO {
        FoodEntryDTO(
            id: id, deletedAt: nil, rev: nil, date: Day(day) ?? Day.today(), meal: meal, foodId: foodID,
            recipeId: recipeID, grams: grams, foodName: foodName, brand: brand, kcal: kcal, proteinG: proteinG,
            carbsG: carbsG, sugarG: sugarG, fatG: fatG, saturatedFatG: saturatedFatG, fiberG: fiberG,
            saltG: saltG, imageId: imageID, note: note
        )
    }

    func apply(_ dto: FoodEntryDTO) {
        day = dto.date.value
        meal = dto.meal
        foodID = dto.foodId
        recipeID = dto.recipeId
        grams = dto.grams
        foodName = dto.foodName
        brand = dto.brand
        totals = dto.totals
        // Ein noch nicht hochgeladenes lokales Foto bleibt erhalten.
        if pendingImageFile == nil || dto.imageId != nil {
            imageID = dto.imageId
        }
        note = dto.note
    }
}

extension WaterEntryRecord {
    convenience init(dto: WaterEntryDTO) {
        self.init(id: dto.id, day: dto.date, amountMl: dto.amountMl, loggedAt: dto.loggedAt)
    }

    var dto: WaterEntryDTO {
        WaterEntryDTO(id: id, deletedAt: nil, rev: nil, date: Day(day) ?? Day.today(), amountMl: amountMl, loggedAt: loggedAt)
    }

    func apply(_ dto: WaterEntryDTO) {
        day = dto.date.value
        amountMl = dto.amountMl
        loggedAt = dto.loggedAt
    }
}

extension WeightEntryRecord {
    convenience init(dto: WeightEntryDTO) {
        self.init(id: dto.id, day: dto.date, weightKg: dto.weightKg, note: dto.note)
    }

    var dto: WeightEntryDTO {
        WeightEntryDTO(id: id, deletedAt: nil, rev: nil, date: Day(day) ?? Day.today(), weightKg: weightKg, note: note)
    }

    func apply(_ dto: WeightEntryDTO) {
        day = dto.date.value
        weightKg = dto.weightKg
        note = dto.note
    }
}

extension WorkoutRecord {
    convenience init(dto: WorkoutDTO) {
        self.init(id: dto.id, name: dto.name, day: dto.date, startedAt: dto.startedAt)
        apply(dto)
    }

    var dto: WorkoutDTO {
        // Der Server verlangt 1 bis 120 Zeichen; ein leer gelassener Name wird ersetzt.
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return WorkoutDTO(
            id: id, deletedAt: nil, rev: nil, name: trimmed.isEmpty ? "Workout" : String(trimmed.prefix(120)),
            date: Day(day) ?? Day.today(),
            startedAt: startedAt, finishedAt: finishedAt, notes: notes
        )
    }

    func apply(_ dto: WorkoutDTO) {
        name = dto.name
        day = dto.date.value
        startedAt = dto.startedAt
        finishedAt = dto.finishedAt
        notes = dto.notes
    }
}

extension WorkoutExerciseRecord {
    convenience init(dto: WorkoutExerciseDTO) {
        self.init(id: dto.id, workoutID: dto.workoutId, exerciseID: dto.exerciseId, exerciseName: dto.exerciseName, position: dto.position)
        notes = dto.notes
    }

    var dto: WorkoutExerciseDTO {
        WorkoutExerciseDTO(
            id: id, deletedAt: nil, rev: nil, workoutId: workoutID, exerciseId: exerciseID,
            exerciseName: exerciseName, position: position, notes: notes
        )
    }

    func apply(_ dto: WorkoutExerciseDTO) {
        workoutID = dto.workoutId
        exerciseID = dto.exerciseId
        exerciseName = dto.exerciseName
        position = dto.position
        notes = dto.notes
    }
}

extension ExerciseSetRecord {
    var dto: ExerciseSetDTO {
        ExerciseSetDTO(
            id: id, deletedAt: nil, rev: nil, workoutExerciseId: workoutExerciseID, position: position,
            reps: reps, weightKg: weightKg, durationSec: durationSec, completed: completed
        )
    }

    func apply(_ dto: ExerciseSetDTO) {
        workoutExerciseID = dto.workoutExerciseId
        position = dto.position
        reps = dto.reps
        weightKg = dto.weightKg
        durationSec = dto.durationSec
        completed = dto.completed
    }
}

extension AchievementRecord {
    var dto: AchievementDTO {
        AchievementDTO(id: id, deletedAt: nil, rev: nil, key: key, unlockedAt: unlockedAt)
    }
}
