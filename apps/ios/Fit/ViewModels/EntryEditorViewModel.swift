import Foundation
import Observation
import UIKit

/// Was als Mahlzeit erfasst wird: ein Lebensmittel oder ein Rezept.
enum EntrySource {
    case food(FoodRecord)
    case recipe(RecipeRecord, per100g: NutrientsPer100g, portionGrams: Double)

    var name: String {
        switch self {
        case .food(let food): return food.name
        case .recipe(let recipe, _, _): return recipe.name
        }
    }

    var brand: String? {
        if case .food(let food) = self { return food.brand }
        return nil
    }

    var per100g: NutrientsPer100g {
        switch self {
        case .food(let food): return food.per100g
        case .recipe(_, let per100g, _): return per100g
        }
    }

    /// Vorschlag für die Menge in Gramm.
    var defaultGrams: Double {
        switch self {
        case .food(let food): return food.servingSizeG ?? 100
        case .recipe(_, _, let portion): return portion
        }
    }

    var isFromOpenFoodFacts: Bool {
        if case .food(let food) = self { return food.source == .openFoodFacts }
        return false
    }
}

/// Erfassen und Bearbeiten eines Foodtracker-Eintrags.
@MainActor
@Observable
final class EntryEditorViewModel {
    var gramsText: String
    var meal: MealType
    var day: Day
    var note: String
    /// Neu gewähltes Foto (noch nicht gespeichert).
    var newPhoto: UIImage?
    var removeExistingPhoto = false
    private(set) var errorMessage: String?

    /// Name und Marke als Kopie, damit die Ansicht nach dem Löschen nichts
    /// mehr aus der entfernten Zeile liest.
    let title: String
    let brand: String?

    private let source: EntrySource?
    private let existing: FoodEntryRecord?
    private var isDeleted = false
    /// Der bearbeitete Eintrag, solange er nicht gelöscht wurde.
    private var entry: FoodEntryRecord? { isDeleted ? nil : existing }

    /// Neuer Eintrag.
    init(source: EntrySource, meal: MealType, day: Day) {
        self.source = source
        self.existing = nil
        self.gramsText = Format.input(source.defaultGrams)
        self.title = source.name
        self.brand = source.brand
        self.meal = meal
        self.day = day
        self.note = ""
    }

    /// Bestehenden Eintrag bearbeiten.
    init(entry: FoodEntryRecord) {
        self.source = nil
        self.existing = entry
        self.gramsText = Format.input(entry.grams)
        self.title = entry.foodName
        self.brand = entry.brand
        self.meal = entry.meal
        self.day = Day(entry.day) ?? Day.today()
        self.note = entry.note ?? ""
    }

    var isEditing: Bool { existing != nil }
    var grams: Double? { Format.parseNumber(gramsText).flatMap { $0 > 0 && $0 <= 100_000 ? $0 : nil } }
    var showsOFFAttribution: Bool { source?.isFromOpenFoodFacts ?? false }

    var existingImageID: UUID? { removeExistingPhoto ? nil : entry?.imageID }
    var existingPendingFile: String? { removeExistingPhoto ? nil : entry?.pendingImageFile }

    /// Nährwerte für die aktuell eingegebene Menge.
    var preview: NutrientTotals? {
        guard let grams else { return nil }
        if let source {
            return try? NutritionCalculator.totals(per100g: source.per100g, grams: grams)
        }
        if let entry {
            return try? NutritionCalculator.scale(entry.totals, from: entry.grams, to: grams)
        }
        return nil
    }

    /// Speichert den Eintrag. Liefert `false` bei ungültiger Eingabe.
    func save(environment: AppEnvironment) -> Bool {
        guard !isDeleted else { return false }
        guard let grams, let totals = preview else {
            errorMessage = "Bitte gib eine Menge zwischen 1 und 100 000 Gramm ein."
            return false
        }
        let store = environment.store
        let entry: FoodEntryRecord
        if let existing {
            entry = existing
            entry.grams = grams
            entry.totals = totals
        } else if let source {
            entry = FoodEntryRecord(day: day, meal: meal, foodName: source.name, grams: grams, totals: totals)
            entry.brand = source.brand
            switch source {
            case .food(let food):
                entry.foodID = food.id
                food.lastUsedAt = Date()
            case .recipe(let recipe, _, _):
                entry.recipeID = recipe.id
            }
            store.context.insert(entry)
        } else {
            return false
        }
        entry.meal = meal
        entry.day = day.value
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        entry.note = trimmed.isEmpty ? nil : String(trimmed.prefix(1000))

        if removeExistingPhoto || newPhoto != nil {
            if let file = entry.pendingImageFile { environment.images.removePending(named: file) }
            entry.pendingImageFile = nil
            entry.imageID = nil
        }
        if let newPhoto {
            do {
                let data = try ImageStore.prepare(newPhoto)
                entry.pendingImageFile = try environment.images.storePending(data)
            } catch {
                errorMessage = "Das Foto konnte nicht gespeichert werden."
                return false
            }
        }

        store.markChanged(.foodEntry, id: entry.id)
        environment.sync.localDataChanged()
        Haptics.success()
        return true
    }

    func clearError() {
        errorMessage = nil
    }

    func delete(environment: AppEnvironment) {
        guard let existing, !isDeleted else { return }
        if let file = existing.pendingImageFile { environment.images.removePending(named: file) }
        environment.store.markDeleted(.foodEntry, id: existing.id)
        isDeleted = true
        environment.store.context.delete(existing)
        environment.sync.localDataChanged()
    }
}
