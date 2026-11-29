import SwiftData
import SwiftUI

/// Suche, Barcode-Scan, Rezepte und eigene Lebensmittel für eine Mahlzeit.
struct FoodSearchView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    let meal: MealType
    let day: Day
    /// Im Auswahlmodus (Rezept-Zutat) wird das Lebensmittel zurückgegeben
    /// statt als Mahlzeit erfasst.
    var onPick: ((FoodRecord) -> Void)?

    @State private var path: [FoodRoute] = []

    var body: some View {
        NavigationStack(path: $path) {
            FoodSearchContent(
                model: FoodSearchViewModel(environment: environment),
                meal: meal,
                day: day,
                onPick: onPick,
                path: $path
            )
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Schliessen") { dismiss() }
                }
            }
        }
    }
}

/// Ziele innerhalb der Suche.
enum FoodRoute: Hashable {
    case food(UUID)
    case recipe(UUID)
    case newFood(barcode: String?)
    case newRecipe
}

private struct FoodSearchContent: View {
    private enum Mode: String, CaseIterable, Identifiable {
        case foods = "Lebensmittel"
        case recipes = "Rezepte"
        var id: String { rawValue }
    }

    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @State var model: FoodSearchViewModel
    let meal: MealType
    let day: Day
    let onPick: ((FoodRecord) -> Void)?
    @Binding var path: [FoodRoute]

    @Query(filter: FoodRecord.recentlyUsed, sort: \FoodRecord.lastUsedAt, order: .reverse)
    private var recentFoods: [FoodRecord]
    @Query(filter: FoodRecord.ownedOnly, sort: \FoodRecord.name) private var ownFoods: [FoodRecord]
    @Query(sort: \RecipeRecord.name) private var recipes: [RecipeRecord]

    @State private var mode: Mode = .foods
    @State private var showsScanner = false
    @State private var barcodeMessage: String?
    @State private var unknownBarcode: String?

    var body: some View {
        List {
            if onPick == nil {
                Picker("Bereich", selection: $mode) {
                    ForEach(Mode.allCases) { mode in
                        Text(mode.rawValue).tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }

            switch mode {
            case .foods: foodSections
            case .recipes: recipeSections
            }
        }
        .navigationTitle(onPick == nil ? meal.title : "Zutat wählen")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $model.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Lebensmittel suchen")
        .autocorrectionDisabled()
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button {
                    showsScanner = true
                } label: {
                    Label("Barcode scannen", systemImage: "barcode.viewfinder")
                }
            }
        }
        .navigationDestination(for: FoodRoute.self, destination: destination)
        .sheet(isPresented: $showsScanner) {
            BarcodeScannerSheet { code in
                showsScanner = false
                Task { await handleBarcode(code) }
            }
        }
        .overlay {
            if model.isResolvingBarcode {
                ProgressView("Barcode wird gesucht")
                    .padding(24)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
            }
        }
        .alert("Barcode", isPresented: Binding(get: { barcodeMessage != nil }, set: { if !$0 { barcodeMessage = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(barcodeMessage ?? "")
        }
        .confirmationDialog(
            "Produkt nicht gefunden",
            isPresented: Binding(get: { unknownBarcode != nil }, set: { if !$0 { unknownBarcode = nil } }),
            titleVisibility: .visible
        ) {
            Button("Als eigenes Lebensmittel anlegen") {
                path.append(.newFood(barcode: unknownBarcode))
                unknownBarcode = nil
            }
            Button("Abbrechen", role: .cancel) { unknownBarcode = nil }
        } message: {
            Text("Weder unsere Datenbank noch Open Food Facts kennen diesen Barcode.")
        }
    }

    // MARK: - Lebensmittel

    @ViewBuilder
    private var foodSections: some View {
        if model.trimmedQuery.count < 2 {
            if !recentFoods.isEmpty {
                Section("Zuletzt verwendet") {
                    ForEach(recentFoods.prefix(15)) { food in
                        foodButton(food.dto) { Task { open(await model.refreshed(food)) } }
                    }
                }
            }
            if !ownFoods.isEmpty {
                Section("Eigene Lebensmittel") {
                    ForEach(ownFoods) { food in
                        foodButton(food.dto) { open(food) }
                    }
                }
            }
            if recentFoods.isEmpty, ownFoods.isEmpty {
                Section {
                    EmptyStateView(
                        systemImage: "magnifyingglass",
                        title: "Lebensmittel suchen",
                        message: "Tippe einen Namen ein oder scanne den Barcode auf der Verpackung."
                    )
                }
            }
        } else {
            Section {
                if model.isSearching {
                    HStack(spacing: 10) {
                        ProgressView()
                        Text("Suche läuft")
                    }
                    .foregroundStyle(.secondary)
                } else if model.results.isEmpty {
                    Text("Keine Treffer in unserer Datenbank.")
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(model.results, id: \.id) { food in
                        foodButton(food) { Task { open(await model.adoptRefreshing(food)) } }
                    }
                }
            } header: {
                Text("Treffer")
            } footer: {
                if model.isOfflineResult {
                    Text("Offline: Es werden nur Lebensmittel angezeigt, die auf diesem Gerät gespeichert sind.")
                }
            }

            Section {
                Button {
                    Task { await model.searchOpenFoodFacts() }
                } label: {
                    HStack {
                        Label("In Open Food Facts suchen", systemImage: "globe")
                        if model.isSearchingOFF {
                            Spacer()
                            ProgressView()
                        }
                    }
                }
                .disabled(!model.canSearchOFF)

                if let message = model.offMessage {
                    Text(message).foregroundStyle(.secondary)
                }
                ForEach(model.offResults) { product in
                    Button {
                        Task { open(await model.adoptWithDetails(product)) }
                    } label: {
                        FoodResultRow(
                            name: product.name,
                            detail: [product.brand, product.quantity].compactMap { $0 }.joined(separator: " · "),
                            kcal: product.per100g.kcal,
                            badge: "OFF"
                        )
                    }
                    .buttonStyle(.plain)
                }
            } header: {
                Text("Open Food Facts")
            } footer: {
                if !model.offResults.isEmpty {
                    OpenFoodFactsAttribution()
                } else {
                    Text("Offene Produktdatenbank. Die Suche dort startet erst, wenn du sie antippst.")
                }
            }
        }

        Section {
            Button {
                path.append(.newFood(barcode: nil))
            } label: {
                Label("Eigenes Lebensmittel anlegen", systemImage: "plus")
            }
        }
    }

    private func foodButton(_ food: FoodDTO, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            FoodResultRow(
                name: food.name,
                detail: OpenFoodFactsDecoder.readableBrand(food.brand) ?? "",
                kcal: food.kcal,
                badge: food.owned == true ? "Eigenes" : (food.source == FoodSource.openFoodFacts.rawValue ? "OFF" : nil)
            )
        }
        .buttonStyle(.plain)
    }

    private func open(_ food: FoodRecord) {
        if let onPick {
            onPick(food)
            dismiss()
        } else {
            path.append(.food(food.id))
        }
    }

    private func handleBarcode(_ code: String) async {
        switch await model.resolveBarcode(code) {
        case .found(let id):
            if let food = environment.store.food(id: id) { open(food) }
        case .notFound(let barcode):
            unknownBarcode = barcode
        case .failed(let message):
            barcodeMessage = message
        }
    }

    // MARK: - Rezepte

    @ViewBuilder
    private var recipeSections: some View {
        Section {
            if recipes.isEmpty {
                EmptyStateView(
                    systemImage: "book.closed",
                    title: "Noch keine Rezepte",
                    message: "Lege ein Rezept aus mehreren Zutaten an und erfasse es später mit einem Tipp."
                )
            } else {
                ForEach(recipes) { recipe in
                    Button {
                        path.append(.recipe(recipe.id))
                    } label: {
                        HStack {
                            Text(recipe.name).foregroundStyle(.primary)
                            Spacer()
                            Image(systemName: "chevron.right").font(.footnote).foregroundStyle(.tertiary)
                        }
                    }
                }
            }
        }
        Section {
            Button {
                path.append(.newRecipe)
            } label: {
                Label("Rezept anlegen", systemImage: "plus")
            }
        }
    }

    // MARK: - Navigation

    @ViewBuilder
    private func destination(_ route: FoodRoute) -> some View {
        switch route {
        case .food(let id):
            if let food = environment.store.food(id: id) {
                EntryEditorView(
                    model: EntryEditorViewModel(source: .food(food), meal: meal, day: day),
                    onSaved: { dismiss() }
                )
            } else {
                EmptyStateView(systemImage: "questionmark", title: "Nicht gefunden", message: "Dieses Lebensmittel gibt es nicht mehr.")
            }
        case .recipe(let id):
            if let recipe = environment.store.recipe(id: id) {
                RecipeDetailView(recipe: recipe, meal: meal, day: day, onLogged: { dismiss() })
            } else {
                EmptyStateView(systemImage: "questionmark", title: "Nicht gefunden", message: "Dieses Rezept gibt es nicht mehr.")
            }
        case .newFood(let barcode):
            CustomFoodEditorView(barcode: barcode) { food in
                path.removeLast()
                open(food)
            }
        case .newRecipe:
            RecipeEditorView(recipe: nil)
        }
    }
}

struct FoodResultRow: View {
    let name: String
    let detail: String
    let kcal: Double?
    var badge: String?

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(name).foregroundStyle(.primary)
                if !detail.isEmpty {
                    Text(detail).font(.subheadline).foregroundStyle(.secondary)
                }
            }
            Spacer()
            if let badge {
                Text(badge)
                    .font(.caption2.weight(.semibold))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .background(Color(.tertiarySystemFill), in: Capsule())
            }
            Text(kcal.map { "\(Format.kcal($0)) kcal" } ?? "– kcal")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .monospacedDigit()
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityValue(kcal.map { "\(Format.kcal($0)) Kilokalorien pro 100 Gramm" } ?? "Brennwert unbekannt")
    }
}
