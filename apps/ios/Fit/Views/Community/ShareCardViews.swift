import PhotosUI
import SwiftData
import SwiftUI
import UIKit

enum ShareCardKind: String, CaseIterable, Identifiable {
    case macros
    case waterStreak
    case weightMilestone
    case workout

    var id: String { rawValue }

    var title: String {
        switch self {
        case .macros: return "Makros"
        case .waterStreak: return "Wasser-Streak"
        case .weightMilestone: return "Gewicht"
        case .workout: return "Workout"
        }
    }

    var postKind: PostKind {
        switch self {
        case .macros: return .macros
        case .waterStreak: return .waterStreak
        case .weightMilestone: return .weightMilestone
        case .workout: return .workout
        }
    }
}

enum ShareCardFormat: String, CaseIterable, Identifiable {
    case story
    case square

    var id: String { rawValue }
    var title: String { self == .story ? "9:16" : "1:1" }
    /// Grösse in Punkten; gerendert wird mit dreifacher Auflösung (1080 px breit).
    var size: CGSize { self == .story ? CGSize(width: 360, height: 640) : CGSize(width: 360, height: 360) }
}

/// Inhalt einer Share-Card.
struct ShareCardContent: Equatable {
    var eyebrow: String
    var headline: String
    var unit: String
    var rows: [Row]
    var payload: [String: PayloadValue]

    struct Row: Equatable, Identifiable {
        let label: String
        let value: String
        var id: String { label }
    }
}

/// Alles, was das gerenderte Bild bestimmt.
struct RenderKey: Equatable {
    let content: ShareCardContent
    let format: ShareCardFormat
    let photo: ObjectIdentifier?
}

/// Die eigentliche Karte. Wird mit `ImageRenderer` in ein Bild verwandelt.
struct ShareCardView: View {
    let content: ShareCardContent
    let format: ShareCardFormat
    let photo: UIImage?
    let appName: String

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            if let photo {
                Image(uiImage: photo)
                    .resizable()
                    .scaledToFill()
                    .frame(width: format.size.width, height: format.size.height)
                    .clipped()
                LinearGradient(colors: [.black.opacity(0.1), .black.opacity(0.75)], startPoint: .top, endPoint: .bottom)
            } else {
                Theme.heroGradient
                RadialGradient(colors: [.white.opacity(0.25), .clear], center: .topTrailing, startRadius: 10, endRadius: 320)
                // Dunkelt den Verlauf nach unten ab, damit weisser Text lesbar bleibt.
                LinearGradient(colors: [.black.opacity(0.05), .black.opacity(0.35)], startPoint: .top, endPoint: .bottom)
            }

            VStack(alignment: .leading, spacing: format == .story ? 18 : 10) {
                Text(content.eyebrow.uppercased())
                    .font(.system(size: 13, weight: .semibold))
                    .tracking(1.5)
                    .opacity(0.85)
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(content.headline)
                        .font(.system(size: format == .story ? 76 : 60, weight: .bold, design: .rounded))
                        .minimumScaleFactor(0.5)
                        .lineLimit(1)
                    Text(content.unit)
                        .font(.system(size: 22, weight: .semibold, design: .rounded))
                        .opacity(0.9)
                }
                VStack(spacing: 8) {
                    ForEach(content.rows) { row in
                        HStack {
                            Text(row.label).opacity(0.85)
                            Spacer()
                            Text(row.value).fontWeight(.semibold)
                        }
                        .font(.system(size: 16))
                    }
                }
                .padding(14)
                .background(.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                Text(appName)
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .opacity(0.9)
            }
            .foregroundStyle(.white)
            .padding(24)
        }
        .frame(width: format.size.width, height: format.size.height)
        .clipped()
    }
}

/// Share-Card zusammenstellen, als Bild teilen oder in der Community posten.
struct ShareCardComposerView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @Query private var profiles: [ProfileRecord]
    @Query private var entries: [FoodEntryRecord]
    @Query private var water: [WaterEntryRecord]
    @Query(sort: \WeightEntryRecord.day) private var weights: [WeightEntryRecord]
    @Query(sort: \WorkoutRecord.day, order: .reverse) private var workouts: [WorkoutRecord]

    @State private var kind: ShareCardKind
    @State private var format: ShareCardFormat = .story
    @State private var photo: UIImage?
    @State private var pickerItem: PhotosPickerItem?
    @State private var caption = ""
    @State private var displayName = ""
    @State private var isPosting = false
    @State private var errorMessage: String?
    /// Fertig gerendertes Bild für «Teilen»; folgt Inhalt, Format und Foto.
    @State private var rendered: UIImage?
    var onPosted: ((PostDTO) -> Void)?

    init(initialKind: ShareCardKind, onPosted: ((PostDTO) -> Void)? = nil) {
        _kind = State(initialValue: initialKind)
        self.onPosted = onPosted
    }

    private var content: ShareCardContent { makeContent(kind) }
    private var renderKey: RenderKey {
        RenderKey(content: content, format: format, photo: photo.map(ObjectIdentifier.init))
    }
    private var needsDisplayName: Bool { (profiles.first?.displayName ?? "").isEmpty }
    private var trimmedName: String { displayName.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    ShareCardView(content: content, format: format, photo: photo, appName: environment.config.appName)
                        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                        .shadow(radius: 12, y: 6)
                        .scaleEffect(format == .story ? 0.72 : 0.9)
                        .frame(height: format.size.height * (format == .story ? 0.72 : 0.9))
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("Vorschau der Karte: \(content.eyebrow), \(content.headline) \(content.unit)")

                    VStack(spacing: 12) {
                        Picker("Inhalt", selection: $kind) {
                            ForEach(ShareCardKind.allCases) { kind in
                                Text(kind.title).tag(kind)
                            }
                        }
                        .pickerStyle(.segmented)
                        Picker("Format", selection: $format) {
                            ForEach(ShareCardFormat.allCases) { format in
                                Text(format.title).tag(format)
                            }
                        }
                        .pickerStyle(.segmented)
                        HStack {
                            PhotosPicker(selection: $pickerItem, matching: .images) {
                                Label(photo == nil ? "Eigenes Foto als Hintergrund" : "Anderes Foto wählen", systemImage: "photo")
                            }
                            Spacer()
                            if photo != nil {
                                Button("Verlauf verwenden") { photo = nil }
                            }
                        }
                        .font(.subheadline)
                    }
                    .card()

                    if let image = rendered {
                        ShareLink(
                            item: Image(uiImage: image),
                            preview: SharePreview("\(environment.config.appName): \(content.eyebrow)", image: Image(uiImage: image))
                        ) {
                            Label("Bild teilen", systemImage: "square.and.arrow.up")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.large)
                    }

                    VStack(alignment: .leading, spacing: 12) {
                        Text("In der Community posten").font(.headline)
                        if needsDisplayName {
                            TextField("Dein Anzeigename", text: $displayName)
                                .textFieldStyle(.roundedBorder)
                                .textContentType(.nickname)
                            Text("Der Anzeigename ist für andere Mitglieder sichtbar. Verwende keinen vollen Namen, wenn du anonym bleiben möchtest.")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                        TextField("Text dazu (optional)", text: $caption, axis: .vertical)
                            .lineLimit(2...4)
                            .textFieldStyle(.roundedBorder)
                        if let errorMessage {
                            Text(errorMessage).font(.footnote).foregroundStyle(.red)
                        }
                        Button {
                            Task { await post() }
                        } label: {
                            if isPosting {
                                ProgressView().frame(maxWidth: .infinity)
                            } else {
                                Text("Posten").frame(maxWidth: .infinity)
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.large)
                        .disabled(isPosting || (needsDisplayName && trimmedName.count < 2))
                    }
                    .card()
                }
                .padding(16)
            }
            .background(Theme.screenBackground)
            .navigationTitle("Erfolg teilen")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Schliessen") { dismiss() }
                }
            }
            .task(id: renderKey) {
                rendered = render()
            }
            .onChange(of: pickerItem) { _, item in
                guard let item else { return }
                Task {
                    if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                        photo = image
                    }
                    pickerItem = nil
                }
            }
        }
    }

    // MARK: - Inhalt

    private func makeContent(_ kind: ShareCardKind) -> ShareCardContent {
        let today = Day.today()
        let profile = profiles.first
        switch kind {
        case .macros:
            let totals = NutritionCalculator.sum(entries.filter { $0.day == today.value }.map(\.totals))
            return ShareCardContent(
                eyebrow: "Heute gegessen",
                headline: Format.kcal(totals.kcal),
                unit: "kcal",
                rows: [
                    .init(label: "Protein", value: "\(Format.grams(totals.proteinG)) g"),
                    .init(label: "Kohlenhydrate", value: "\(Format.grams(totals.carbsG)) g"),
                    .init(label: "Fett", value: "\(Format.grams(totals.fatG)) g"),
                ],
                payload: [
                    "kcal": .number(totals.kcal), "proteinG": .number(totals.proteinG),
                    "carbsG": .number(totals.carbsG), "fatG": .number(totals.fatG),
                ]
            )
        case .waterStreak:
            var amounts: [Day: Int] = [:]
            for entry in water {
                if let day = Day(entry.day) { amounts[day, default: 0] += entry.amountMl }
            }
            let goal = profile?.waterGoalMl ?? StatsCalculator.defaultWaterGoalMl
            let streak = StatsCalculator.streak(days: StatsCalculator.daysReachingGoal(amountsByDay: amounts, goal: goal), today: today)
            return ShareCardContent(
                eyebrow: "Wasserziel in Folge",
                headline: "\(streak.current)",
                unit: streak.current == 1 ? "Tag" : "Tage",
                rows: [
                    .init(label: "Heute", value: "\(Format.liters(milliliters: amounts[today] ?? 0)) l"),
                    .init(label: "Tagesziel", value: "\(Format.liters(milliliters: goal)) l"),
                    .init(label: "Längste Serie", value: "\(streak.longest) Tage"),
                ],
                payload: ["streakDays": .number(Double(streak.current)), "goalMl": .number(Double(goal))]
            )
        case .weightMilestone:
            let first = weights.first?.weightKg
            let last = weights.last?.weightKg
            let change = (first != nil && last != nil) ? (last ?? 0) - (first ?? 0) : 0
            return ShareCardContent(
                eyebrow: change <= 0 ? "Abgenommen" : "Zugenommen",
                headline: Format.weight(abs(change)),
                unit: "kg",
                rows: [
                    .init(label: "Messungen", value: "\(weights.count)"),
                    .init(label: "Seit", value: weights.first.flatMap { Day($0.day) }.map { Format.day($0, style: .dateTime.day().month().year()) } ?? "–"),
                ],
                // Das absolute Gewicht bleibt privat; geteilt wird nur die Veränderung.
                payload: ["changeKg": .number(change)]
            )
        case .workout:
            guard let workout = workouts.first(where: { $0.isFinished }) ?? workouts.first else {
                return ShareCardContent(
                    eyebrow: "Workout", headline: "0", unit: "kg",
                    rows: [.init(label: "Noch kein Workout erfasst", value: "")], payload: [:]
                )
            }
            let store = environment.store
            let sets = store.exercises(workoutID: workout.id).flatMap { store.sets(workoutExerciseID: $0.id) }
            let completed = sets.filter(\.completed)
            let volume = completed.reduce(0.0) { $0 + Double($1.reps ?? 0) * ($1.weightKg ?? 0) }
            var rows: [ShareCardContent.Row] = [
                .init(label: "Workout", value: workout.name),
                .init(label: "Sätze", value: "\(completed.count)"),
            ]
            if let start = workout.startedAt, let end = workout.finishedAt {
                rows.append(.init(label: "Dauer", value: "\(Int(end.timeIntervalSince(start) / 60)) min"))
            }
            return ShareCardContent(
                eyebrow: "Trainingsvolumen",
                headline: Format.kcal(volume),
                unit: "kg",
                rows: rows,
                payload: ["volumeKg": .number(volume), "sets": .number(Double(completed.count)), "name": .text(workout.name)]
            )
        }
    }

    // MARK: - Rendern und Posten

    private func render() -> UIImage? {
        let renderer = ImageRenderer(
            content: ShareCardView(content: content, format: format, photo: photo, appName: environment.config.appName)
        )
        renderer.scale = 3
        return renderer.uiImage
    }

    private func post() async {
        errorMessage = nil
        guard let image = render() else {
            errorMessage = "Die Karte konnte nicht erstellt werden."
            return
        }
        isPosting = true
        defer { isPosting = false }

        if needsDisplayName {
            let profile = environment.store.profile()
            profile.displayName = String(trimmedName.prefix(40))
            environment.store.markChanged(.profile, id: profile.id)
            environment.sync.localDataChanged()
            // Der Anzeigename muss beim Server sein, bevor der Beitrag erscheint.
            await environment.sync.syncNow()
        }

        do {
            let data = try ImageStore.prepare(image)
            let mediaID = try await environment.images.upload(data, purpose: .post, api: environment.api)
            let text = caption.trimmingCharacters(in: .whitespacesAndNewlines)
            let created = try await environment.community.createPost(
                NewPost(
                    id: UUID(),
                    kind: kind.postKind,
                    text: text.isEmpty ? nil : String(text.prefix(1000)),
                    imageId: mediaID,
                    payload: content.payload,
                    challengeId: nil
                )
            )
            Haptics.success()
            onPosted?(created)
            dismiss()
        } catch {
            errorMessage = CommunityViewModel.message(for: error)
        }
    }
}
