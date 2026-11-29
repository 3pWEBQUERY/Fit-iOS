import SwiftData
import SwiftUI

/// Berechnete Werte eines Rezepts aus seinen Zutaten.
struct RecipeNutrition {
    let totalGrams: Double
    let per100g: NutrientsPer100g?
    let portionGrams: Double

    @MainActor
    init(recipe: RecipeRecord, store: LocalStore) {
        let ingredients = store.ingredients(recipeID: recipe.id)
        let parts: [(grams: Double, per100g: NutrientsPer100g)] = ingredients.compactMap { ingredient in
            guard let food = store.food(id: ingredient.foodID) else { return nil }
            return (ingredient.grams, food.per100g)
        }
        totalGrams = parts.reduce(0) { $0 + $1.grams }
        per100g = NutritionCalculator.recipePer100g(ingredients: parts)
        portionGrams = recipe.servings > 0 ? totalGrams / recipe.servings : totalGrams
    }
}

/// Rezept ansehen, als Mahlzeit erfassen oder bearbeiten.
struct RecipeDetailView: View {
    @Environment(AppEnvironment.self) private var environment
    let recipe: RecipeRecord
    let meal: MealType
    let day: Day
    let onLogged: () -> Void

    var body: some View {
        // Nach dem Löschen im Editor liest die Ansicht nichts mehr aus der Zeile.
        if recipe.isRemoved {
            EmptyStateView(
                systemImage: "trash",
                title: "Rezept gelöscht",
                message: "Dieses Rezept gibt es nicht mehr."
            )
        } else {
            content
        }
    }

    private var content: some View {
        let nutrition = RecipeNutrition(recipe: recipe, store: environment.store)
        return List {
            Section {
                LabeledContent("Portionen", value: Format.grams(recipe.servings))
                LabeledContent("Gesamtgewicht", value: "\(Format.grams(nutrition.totalGrams)) g")
                if let per100g = nutrition.per100g {
                    LabeledContent("Energie pro 100 g", value: "\(Format.kcal(per100g.kcal ?? 0)) kcal")
                    LabeledContent("Protein pro 100 g", value: "\(Format.grams(per100g.proteinG)) g")
                }
                if let notes = recipe.notes, !notes.isEmpty {
                    Text(notes).foregroundStyle(.secondary)
                }
            }

            if let per100g = nutrition.per100g {
                Section {
                    NavigationLink {
                        EntryEditorView(
                            model: EntryEditorViewModel(
                                source: .recipe(recipe, per100g: per100g, portionGrams: nutrition.portionGrams),
                                meal: meal,
                                day: day
                            ),
                            onSaved: onLogged
                        )
                    } label: {
                        Label("Als \(meal.title) erfassen", systemImage: "plus.circle.fill")
                    }
                }
            } else {
                Section {
                    Text("Füge zuerst Zutaten hinzu, um das Rezept zu erfassen.")
                        .foregroundStyle(.secondary)
                }
            }

            Section {
                NavigationLink("Rezept bearbeiten") {
                    RecipeEditorView(recipe: recipe)
                }
            }
        }
        .navigationTitle(recipe.name)
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Rezept anlegen oder bearbeiten: Name, Portionen und Zutaten.
struct RecipeEditorView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss

    @State private var recipe: RecipeRecord?
    @State private var name: String
    @State private var servingsText: String
    @State private var notes: String
    @State private var showsFoodPicker = false
    @State private var showsDeleteConfirmation = false

    init(recipe: RecipeRecord?) {
        _recipe = State(initialValue: recipe)
        _name = State(initialValue: recipe?.name ?? "")
        _servingsText = State(initialValue: recipe.map { Format.input($0.servings) } ?? "1")
        _notes = State(initialValue: recipe?.notes ?? "")
    }

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var servings: Double? { Format.parseNumber(servingsText).flatMap { $0 > 0 && $0 <= 1000 ? $0 : nil } }
    private var canSave: Bool { !trimmedName.isEmpty && servings != nil }

    var body: some View {
        Form {
            Section("Rezept") {
                TextField("Name", text: $name)
                NumberField(title: "Portionen", text: $servingsText)
                TextField("Notizen (optional)", text: $notes, axis: .vertical)
                    .lineLimit(2...5)
            }

            Section("Zutaten") {
                if let recipe {
                    IngredientList(recipeID: recipe.id)
                    Button {
                        showsFoodPicker = true
                    } label: {
                        Label("Zutat hinzufügen", systemImage: "plus")
                    }
                } else {
                    Text("Sichere das Rezept, um Zutaten hinzuzufügen.")
                        .foregroundStyle(.secondary)
                }
            }

            if recipe != nil {
                Section {
                    Button("Rezept löschen", role: .destructive) { showsDeleteConfirmation = true }
                }
            }
        }
        .navigationTitle(recipe == nil ? "Neues Rezept" : "Rezept bearbeiten")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Sichern", action: save).disabled(!canSave)
            }
        }
        .sheet(isPresented: $showsFoodPicker) {
            FoodSearchView(meal: .snack, day: Day.today()) { food in
                addIngredient(food)
            }
        }
        .confirmationDialog("Rezept löschen?", isPresented: $showsDeleteConfirmation, titleVisibility: .visible) {
            Button("Löschen", role: .destructive) {
                if let recipe {
                    // Zuerst loslassen, damit der Editor nichts mehr aus der Zeile liest.
                    self.recipe = nil
                    environment.store.deleteRecipe(recipe)
                    environment.sync.localDataChanged()
                }
                dismiss()
            }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text("Bereits erfasste Mahlzeiten bleiben erhalten.")
        }
    }

    private func save() {
        guard let servings, canSave else { return }
        let target: RecipeRecord
        if let recipe {
            target = recipe
        } else {
            target = RecipeRecord(name: trimmedName, servings: servings)
            environment.store.context.insert(target)
            recipe = target
        }
        target.name = String(trimmedName.prefix(200))
        target.servings = servings
        let trimmedNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        target.notes = trimmedNotes.isEmpty ? nil : String(trimmedNotes.prefix(4000))
        environment.store.markChanged(.recipe, id: target.id)
        environment.sync.localDataChanged()
        Haptics.success()
    }

    private func addIngredient(_ food: FoodRecord) {
        guard let recipe else { return }
        let position = (environment.store.ingredients(recipeID: recipe.id).map(\.position).max() ?? -1) + 1
        let ingredient = RecipeIngredientRecord(
            recipeID: recipe.id, foodID: food.id, grams: food.servingSizeG ?? 100, position: position
        )
        environment.store.context.insert(ingredient)
        // Eigene und OFF-Lebensmittel müssen vor der Zutat beim Server sein.
        if food.owned || food.source == .openFoodFacts {
            environment.store.markChanged(.food, id: food.id)
        }
        environment.store.markChanged(.recipeIngredient, id: ingredient.id)
        environment.sync.localDataChanged()
    }
}

/// Zutaten eines Rezepts; die Liste aktualisiert sich über die Abfrage selbst.
private struct IngredientList: View {
    @Environment(AppEnvironment.self) private var environment
    @Query private var ingredients: [RecipeIngredientRecord]

    init(recipeID: UUID) {
        _ingredients = Query(
            filter: #Predicate<RecipeIngredientRecord> { $0.recipeID == recipeID },
            sort: \RecipeIngredientRecord.position
        )
    }

    var body: some View {
        if ingredients.isEmpty {
            Text("Noch keine Zutaten.").foregroundStyle(.secondary)
        }
        ForEach(ingredients) { ingredient in
            IngredientRow(ingredient: ingredient)
        }
        .onDelete { offsets in
            for index in offsets {
                let ingredient = ingredients[index]
                environment.store.markDeleted(.recipeIngredient, id: ingredient.id)
                environment.store.context.delete(ingredient)
            }
            environment.sync.localDataChanged()
        }
    }
}

private struct IngredientRow: View {
    @Environment(AppEnvironment.self) private var environment
    let ingredient: RecipeIngredientRecord
    @State private var gramsText: String

    init(ingredient: RecipeIngredientRecord) {
        self.ingredient = ingredient
        _gramsText = State(initialValue: Format.input(ingredient.grams))
    }

    var body: some View {
        let name = environment.store.food(id: ingredient.foodID)?.name ?? "Unbekanntes Lebensmittel"
        NumberField(title: name, text: $gramsText, unit: "g")
            .onChange(of: gramsText) { _, _ in commit() }
    }

    private func commit() {
        guard let grams = Format.parseNumber(gramsText), grams > 0, grams <= 100_000, grams != ingredient.grams else { return }
        ingredient.grams = grams
        environment.store.markChanged(.recipeIngredient, id: ingredient.id)
        environment.sync.localDataChanged()
    }
}
