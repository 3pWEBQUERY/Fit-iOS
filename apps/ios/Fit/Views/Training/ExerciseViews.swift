import SwiftData
import SwiftUI

/// Übung aus der Bibliothek wählen.
struct ExercisePickerView: View {
    @Environment(\.dismiss) private var dismiss
    @Query(sort: \ExerciseRecord.name) private var exercises: [ExerciseRecord]
    @State private var query = ""
    @State private var group: String?
    let onPick: (ExerciseRecord) -> Void

    private var groups: [String] {
        let present = Set(exercises.map(\.muscleGroupRaw))
        return MuscleGroup.allCases.map(\.rawValue).filter(present.contains)
    }

    private var filtered: [ExerciseRecord] {
        exercises.filter { exercise in
            (group == nil || exercise.muscleGroupRaw == group)
                && (query.isEmpty || exercise.name.localizedStandardContains(query)
                    || (exercise.equipment ?? "").localizedStandardContains(query))
        }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            chip("Alle", selected: group == nil) { group = nil }
                            ForEach(groups, id: \.self) { raw in
                                chip(MuscleGroup.title(forRaw: raw), selected: group == raw) { group = raw }
                            }
                        }
                    }
                    .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                }

                if exercises.isEmpty {
                    EmptyStateView(
                        systemImage: "books.vertical",
                        title: "Bibliothek ist leer",
                        message: "Die Übungen werden beim nächsten Abgleich geladen."
                    )
                } else if filtered.isEmpty {
                    EmptyStateView(
                        systemImage: "magnifyingglass",
                        title: "Keine Übung gefunden",
                        message: "Prüfe die Schreibweise oder wähle eine andere Muskelgruppe."
                    )
                } else {
                    ForEach(filtered) { exercise in
                        HStack {
                            Button {
                                onPick(exercise)
                                dismiss()
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(exercise.name).foregroundStyle(.primary)
                                    Text([exercise.muscleGroupTitle, exercise.equipment].compactMap { $0 }.joined(separator: " · "))
                                        .font(.subheadline)
                                        .foregroundStyle(.secondary)
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            NavigationLink {
                                ExerciseDetailView(exercise: exercise)
                            } label: {
                                Label("Ausführung von \(exercise.name)", systemImage: "info.circle").labelStyle(.iconOnly)
                            }
                            .frame(width: 44)
                        }
                    }
                }
            }
            .navigationTitle("Übung wählen")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, prompt: "Übung oder Gerät")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
            }
        }
    }

    private func chip(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(.bordered)
            .tint(selected ? Theme.accent : .secondary)
            .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Ausführung und Tipps einer Übung.
struct ExerciseDetailView: View {
    let exercise: ExerciseRecord

    var body: some View {
        List {
            Section {
                LabeledContent("Muskelgruppe", value: exercise.muscleGroupTitle)
                if !exercise.secondaryMusclesRaw.isEmpty {
                    LabeledContent(
                        "Ebenfalls beteiligt",
                        value: exercise.secondaryMusclesRaw.map(MuscleGroup.title(forRaw:)).joined(separator: ", ")
                    )
                }
                if let equipment = exercise.equipment {
                    LabeledContent("Gerät", value: equipment)
                }
            }
            if exercise.imageID != nil {
                Section {
                    MediaImage(mediaID: exercise.imageID, accessibilityText: "Bild zu \(exercise.name)")
                        .frame(height: 200)
                        .listRowInsets(EdgeInsets())
                }
            }
            Section("Ausführung") {
                Text(exercise.instructions)
            }
            if !exercise.tips.isEmpty {
                Section("Tipps") {
                    ForEach(exercise.tips, id: \.self) { tip in
                        Label(tip, systemImage: "lightbulb")
                    }
                }
            }
        }
        .navigationTitle(exercise.name)
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Guides nach Kategorie (Abnehmen, Muskelaufbau, Regeneration, Ernährung).
struct GuideSections: View {
    @Query(sort: [SortDescriptor(\GuideRecord.position), SortDescriptor(\GuideRecord.title)])
    private var guides: [GuideRecord]

    var body: some View {
        if guides.isEmpty {
            Section {
                EmptyStateView(
                    systemImage: "text.book.closed",
                    title: "Noch keine Guides",
                    message: "Die Guides werden beim nächsten Abgleich geladen."
                )
            }
        }
        ForEach(GuideCategory.allCases) { category in
            let items = guides.filter { $0.categoryRaw == category.rawValue }
            if !items.isEmpty {
                Section(category.title) {
                    ForEach(items) { guide in
                        NavigationLink {
                            GuideDetailView(guide: guide)
                        } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(guide.title).font(.headline)
                                Text(guide.summary)
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                                Text("\(guide.readingMinutes) Minuten Lesezeit")
                                    .font(.caption)
                                    .foregroundStyle(.tertiary)
                            }
                        }
                    }
                }
            }
        }
    }
}

struct GuideDetailView: View {
    let guide: GuideRecord

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(guide.title)
                    .font(.largeTitle.bold())
                    .accessibilityAddTraits(.isHeader)
                Text(guide.summary)
                    .font(.title3)
                    .foregroundStyle(.secondary)
                if guide.imageID != nil {
                    MediaImage(mediaID: guide.imageID, accessibilityText: "Bild zu \(guide.title)")
                        .frame(height: 200)
                        .clipShape(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
                }
                MarkdownView(markdown: guide.body)
            }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Schlichte Markdown-Darstellung für Guides: Überschriften, Listen,
/// Tabellen und Absätze mit Hervorhebungen.
struct MarkdownView: View {
    let markdown: String

    private var blocks: [MarkdownBlock] { MarkdownBlock.parse(markdown) }

    private func inline(_ text: String) -> AttributedString {
        (try? AttributedString(
            markdown: text,
            options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        )) ?? AttributedString(text)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                switch block {
                case .heading(let text):
                    Text(inline(text))
                        .font(.title2.bold())
                        .padding(.top, 8)
                        .accessibilityAddTraits(.isHeader)
                case .bullet(let text):
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("•").accessibilityHidden(true)
                        Text(inline(text))
                    }
                case .numbered(let number, let text):
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("\(number).").monospacedDigit()
                        Text(inline(text))
                    }
                case .table(let rows):
                    Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
                        ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                            GridRow {
                                ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
                                    Text(inline(cell))
                                        .font(index == 0 ? .subheadline.weight(.semibold) : .subheadline)
                                }
                            }
                            if index < rows.count - 1 { Divider() }
                        }
                    }
                    .card(padding: 12)
                case .paragraph(let text):
                    Text(inline(text))
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
