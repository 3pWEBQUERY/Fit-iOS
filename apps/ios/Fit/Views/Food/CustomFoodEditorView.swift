import SwiftUI

/// Eigenes Lebensmittel anlegen (Quelle CUSTOM, nur für die eigene Person sichtbar).
struct CustomFoodEditorView: View {
    @Environment(AppEnvironment.self) private var environment
    var barcode: String?
    let onCreated: (FoodRecord) -> Void

    @State private var name = ""
    @State private var brand = ""
    @State private var servingText = ""
    @State private var kcalText = ""
    @State private var proteinText = ""
    @State private var carbsText = ""
    @State private var sugarText = ""
    @State private var fatText = ""
    @State private var saturatedText = ""
    @State private var fiberText = ""
    @State private var saltText = ""
    @State private var message: String?

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Form {
            Section("Lebensmittel") {
                TextField("Name", text: $name)
                TextField("Marke (optional)", text: $brand)
                if let barcode {
                    LabeledContent("Barcode", value: barcode)
                }
                NumberField(title: "Portion (optional)", text: $servingText, unit: "g")
            }
            Section {
                NumberField(title: "Energie", text: $kcalText, unit: "kcal")
                NumberField(title: "Protein", text: $proteinText, unit: "g")
                NumberField(title: "Kohlenhydrate", text: $carbsText, unit: "g")
                NumberField(title: "davon Zucker", text: $sugarText, unit: "g")
                NumberField(title: "Fett", text: $fatText, unit: "g")
                NumberField(title: "davon gesättigt", text: $saturatedText, unit: "g")
                NumberField(title: "Ballaststoffe", text: $fiberText, unit: "g")
                NumberField(title: "Salz", text: $saltText, unit: "g")
            } header: {
                Text("Nährwerte pro 100 g")
            } footer: {
                Text(message ?? "Übernimm die Werte von der Verpackung. Leere Felder gelten als unbekannt.")
                    .foregroundStyle(message == nil ? Color.secondary : Color.red)
            }
        }
        .navigationTitle("Eigenes Lebensmittel")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Sichern", action: save)
                    .disabled(trimmedName.isEmpty)
            }
        }
    }

    private struct InvalidNumber: Error {}

    /// Liest ein optionales Zahlenfeld. Leer bedeutet «unbekannt».
    private func parse(_ text: String, max: Double) throws -> Double? {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty { return nil }
        guard let number = Format.parseNumber(trimmed), number >= 0, number <= max else { throw InvalidNumber() }
        return number
    }

    private func save() {
        let kcal: Double?, protein: Double?, carbs: Double?, sugar: Double?, fat: Double?
        let saturated: Double?, fiber: Double?, salt: Double?, serving: Double?
        do {
            kcal = try parse(kcalText, max: 1000)
            protein = try parse(proteinText, max: 100)
            carbs = try parse(carbsText, max: 100)
            sugar = try parse(sugarText, max: 100)
            fat = try parse(fatText, max: 100)
            saturated = try parse(saturatedText, max: 100)
            fiber = try parse(fiberText, max: 100)
            salt = try parse(saltText, max: 100)
            serving = try parse(servingText, max: 10_000)
        } catch {
            message = "Bitte prüfe die Zahlen: pro 100 g sind höchstens 100 g je Nährstoff und 1000 kcal möglich."
            return
        }
        if let sugar, let carbs, sugar > carbs {
            message = "Zucker kann nicht höher sein als die Kohlenhydrate."
            return
        }
        if let saturated, let fat, saturated > fat {
            message = "Gesättigte Fette können nicht höher sein als das Fett."
            return
        }

        let food = FoodRecord(id: UUID(), name: String(trimmedName.prefix(200)), sourceRaw: FoodSource.custom.rawValue, owned: true)
        let trimmedBrand = brand.trimmingCharacters(in: .whitespacesAndNewlines)
        food.brand = trimmedBrand.isEmpty ? nil : String(trimmedBrand.prefix(200))
        food.barcode = barcode
        food.servingSizeG = (serving ?? 0) > 0 ? serving : nil
        food.kcal = kcal
        food.proteinG = protein
        food.carbsG = carbs
        food.sugarG = sugar
        food.fatG = fat
        food.saturatedFatG = saturated
        food.fiberG = fiber
        food.saltG = salt

        environment.store.context.insert(food)
        environment.store.markChanged(.food, id: food.id)
        environment.sync.localDataChanged()
        onCreated(food)
    }
}
