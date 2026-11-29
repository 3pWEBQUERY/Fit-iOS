import SwiftData
import SwiftUI

/// Tab «Essen»: Tagebuch nach Mahlzeiten mit Suche, Scanner und Rezepten.
struct FoodDiaryView: View {
    @State private var day = Day.today()

    var body: some View {
        NavigationStack {
            FoodDiaryContent(day: $day)
        }
    }
}

private struct AddTarget: Identifiable {
    let meal: MealType
    var id: String { meal.rawValue }
}

private struct FoodDiaryContent: View {
    @Environment(AppEnvironment.self) private var environment
    @Query private var entries: [FoodEntryRecord]
    @Binding var day: Day
    @State private var addTarget: AddTarget?
    @State private var editedEntry: FoodEntryRecord?

    init(day: Binding<Day>) {
        _day = day
        let value = day.wrappedValue.value
        _entries = Query(
            filter: #Predicate<FoodEntryRecord> { $0.day == value },
            sort: \FoodEntryRecord.createdAt
        )
    }

    private var total: NutrientTotals { NutritionCalculator.sum(entries.map(\.totals)) }

    var body: some View {
        List {
            Section {
                DaySwitcher(day: $day)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }

            ForEach(MealType.allCases) { meal in
                let mealEntries = entries.filter { $0.meal == meal }
                Section {
                    ForEach(mealEntries) { entry in
                        Button {
                            editedEntry = entry
                        } label: {
                            EntryRow(entry: entry)
                        }
                        .buttonStyle(.plain)
                        .swipeActions(edge: .trailing) {
                            Button(role: .destructive) {
                                EntryEditorViewModel(entry: entry).delete(environment: environment)
                            } label: {
                                Label("Löschen", systemImage: "trash")
                            }
                        }
                    }
                    Button {
                        addTarget = AddTarget(meal: meal)
                    } label: {
                        Label("\(meal.title) hinzufügen", systemImage: "plus.circle.fill")
                    }
                } header: {
                    HStack {
                        Text(meal.title)
                        Spacer()
                        if !mealEntries.isEmpty {
                            Text("\(Format.kcal(NutritionCalculator.sum(mealEntries.map(\.totals)).kcal)) kcal")
                        }
                    }
                }
            }

            if !entries.isEmpty {
                Section("Tagessumme") {
                    LabeledContent("Energie", value: "\(Format.kcal(total.kcal)) kcal")
                    LabeledContent("Protein", value: "\(Format.grams(total.proteinG)) g")
                    LabeledContent("Kohlenhydrate", value: "\(Format.grams(total.carbsG)) g")
                    LabeledContent("Fett", value: "\(Format.grams(total.fatG)) g")
                }
            }
        }
        .navigationTitle("Essen")
        .refreshable { await environment.sync.syncNow() }
        .sheet(item: $addTarget) { target in
            FoodSearchView(meal: target.meal, day: day)
        }
        .sheet(item: $editedEntry) { entry in
            NavigationStack {
                EntryEditorView(model: EntryEditorViewModel(entry: entry))
            }
        }
    }
}

/// Wechsel zwischen den Tagen.
struct DaySwitcher: View {
    @Binding var day: Day

    var body: some View {
        HStack {
            Button {
                day = day.adding(days: -1)
            } label: {
                Label("Vorheriger Tag", systemImage: "chevron.left").labelStyle(.iconOnly)
            }
            .buttonStyle(.bordered)
            Spacer()
            VStack(spacing: 2) {
                Text(day == Day.today() ? "Heute" : Format.day(day, style: .dateTime.weekday(.wide)))
                    .font(.headline)
                Text(Format.day(day, style: .dateTime.day().month(.wide).year()))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            .accessibilityElement(children: .combine)
            Spacer()
            Button {
                day = day.adding(days: 1)
            } label: {
                Label("Nächster Tag", systemImage: "chevron.right").labelStyle(.iconOnly)
            }
            .buttonStyle(.bordered)
            .disabled(day >= Day.today())
        }
        .padding(.vertical, 4)
    }
}

private struct EntryRow: View {
    let entry: FoodEntryRecord

    var body: some View {
        HStack(spacing: 12) {
            if entry.imageID != nil || entry.pendingImageFile != nil {
                MediaImage(mediaID: entry.imageID, pendingFile: entry.pendingImageFile, accessibilityText: "Foto zu \(entry.foodName)")
                    .frame(width: 44, height: 44)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.foodName)
                    .foregroundStyle(.primary)
                Text([entry.brand, "\(Format.grams(entry.grams)) g"].compactMap { $0 }.joined(separator: " · "))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Text("\(Format.kcal(entry.kcal)) kcal")
                .font(.subheadline.weight(.medium))
                .monospacedDigit()
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Zum Bearbeiten doppeltippen")
    }
}
