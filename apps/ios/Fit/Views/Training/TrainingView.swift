import SwiftData
import SwiftUI

/// Tab «Training»: Workouts und Guides.
struct TrainingView: View {
    private enum Mode: String, CaseIterable, Identifiable {
        case workouts = "Workouts"
        case guides = "Guides"
        var id: String { rawValue }
    }

    @Environment(AppEnvironment.self) private var environment
    @Query(sort: [SortDescriptor(\WorkoutRecord.day, order: .reverse), SortDescriptor(\WorkoutRecord.createdAt, order: .reverse)])
    private var workouts: [WorkoutRecord]
    @State private var mode: Mode = .workouts
    @State private var path: [UUID] = []
    @State private var model = WorkoutViewModel()

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Picker("Bereich", selection: $mode) {
                    ForEach(Mode.allCases) { mode in
                        Text(mode.rawValue).tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())

                switch mode {
                case .workouts: workoutSections
                case .guides: GuideSections()
                }
            }
            .navigationTitle("Training")
            .navigationDestination(for: UUID.self) { id in
                if let workout = environment.store.workout(id: id) {
                    WorkoutDetailView(workout: workout, model: model)
                } else {
                    EmptyStateView(systemImage: "questionmark", title: "Nicht gefunden", message: "Dieses Workout gibt es nicht mehr.")
                }
            }
            .refreshable { await environment.sync.syncNow() }
        }
    }

    @ViewBuilder
    private var workoutSections: some View {
        Section {
            Button {
                let workout = model.startWorkout(environment: environment)
                path.append(workout.id)
            } label: {
                Label("Workout starten", systemImage: "play.circle.fill")
                    .font(.headline)
            }
        }

        if workouts.isEmpty {
            Section {
                EmptyStateView(
                    systemImage: "dumbbell",
                    title: "Noch kein Workout",
                    message: "Starte dein erstes Workout und füge Übungen aus der Bibliothek hinzu."
                )
            }
        } else {
            Section("Verlauf") {
                ForEach(workouts) { workout in
                    NavigationLink(value: workout.id) {
                        WorkoutRow(workout: workout)
                    }
                }
                .onDelete { offsets in
                    for index in offsets { model.delete(workouts[index], environment: environment) }
                }
            }
        }
    }
}

private struct WorkoutRow: View {
    let workout: WorkoutRecord

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(workout.name).font(.headline)
                if !workout.isFinished {
                    Text("Läuft")
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background(Theme.accent.opacity(0.18), in: Capsule())
                }
            }
            Text(detail)
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    private var detail: String {
        var parts: [String] = []
        if let day = Day(workout.day) {
            parts.append(Format.day(day, style: .dateTime.weekday(.abbreviated).day().month()))
        }
        if let start = workout.startedAt, let end = workout.finishedAt {
            parts.append("\(Int(end.timeIntervalSince(start) / 60)) min")
        }
        return parts.joined(separator: " · ")
    }
}

/// Ein Workout protokollieren: Übungen, Sätze, Pausen-Timer.
struct WorkoutDetailView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @Bindable var workout: WorkoutRecord
    let model: WorkoutViewModel
    @Query private var exercises: [WorkoutExerciseRecord]
    @State private var showsPicker = false
    @State private var showsDeleteConfirmation = false

    init(workout: WorkoutRecord, model: WorkoutViewModel) {
        self.workout = workout
        self.model = model
        let id = workout.id
        _exercises = Query(
            filter: #Predicate<WorkoutExerciseRecord> { $0.workoutID == id },
            sort: \WorkoutExerciseRecord.position
        )
    }

    var body: some View {
        // Nach dem Löschen liest die Ansicht nichts mehr aus der Zeile.
        if workout.isRemoved {
            EmptyStateView(
                systemImage: "trash",
                title: "Workout gelöscht",
                message: "Dieses Workout gibt es nicht mehr."
            )
        } else {
            content
        }
    }

    private var content: some View {
        List {
            Section {
                TextField("Name des Workouts", text: $workout.name)
                    .font(.headline)
                    .onChange(of: workout.name) { _, name in
                        // Der Server verlangt 1 bis 120 Zeichen; ein leeres Feld
                        // während des Tippens wird nicht gesendet.
                        if name.count > 120 {
                            workout.name = String(name.prefix(120))
                            return
                        }
                        guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
                        model.workoutChanged(workout, environment: environment)
                    }
                if let start = workout.startedAt {
                    LabeledContent("Begonnen", value: start.formatted(date: .abbreviated, time: .shortened))
                }
                if let start = workout.startedAt, let end = workout.finishedAt {
                    LabeledContent("Dauer", value: "\(Int(end.timeIntervalSince(start) / 60)) min")
                }
            }

            if exercises.isEmpty {
                Section {
                    EmptyStateView(
                        systemImage: "figure.strengthtraining.traditional",
                        title: "Noch keine Übungen",
                        message: "Füge eine Übung aus der Bibliothek hinzu und logge deine Sätze."
                    )
                }
            }

            ForEach(exercises) { item in
                ExerciseSection(item: item, model: model)
            }

            Section {
                Button {
                    showsPicker = true
                } label: {
                    Label("Übung hinzufügen", systemImage: "plus")
                }
            }

            Section {
                if !workout.isFinished {
                    Button("Workout beenden") {
                        model.finish(workout, environment: environment)
                    }
                    .disabled(exercises.isEmpty)
                }
                Button("Workout löschen", role: .destructive) {
                    showsDeleteConfirmation = true
                }
            }
        }
        .navigationTitle(workout.name)
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            if model.isResting {
                RestTimerBar(model: model)
            }
        }
        .sheet(isPresented: $showsPicker) {
            ExercisePickerView { exercise in
                model.addExercise(exercise, to: workout, environment: environment)
            }
        }
        .confirmationDialog("Workout löschen?", isPresented: $showsDeleteConfirmation, titleVisibility: .visible) {
            Button("Löschen", role: .destructive) {
                model.delete(workout, environment: environment)
                dismiss()
            }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text("Das Workout wird mit allen Übungen und Sätzen entfernt.")
        }
    }
}

private struct ExerciseSection: View {
    @Environment(AppEnvironment.self) private var environment
    let item: WorkoutExerciseRecord
    let model: WorkoutViewModel
    @Query private var sets: [ExerciseSetRecord]

    init(item: WorkoutExerciseRecord, model: WorkoutViewModel) {
        self.item = item
        self.model = model
        let id = item.id
        _sets = Query(
            filter: #Predicate<ExerciseSetRecord> { $0.workoutExerciseID == id },
            sort: \ExerciseSetRecord.position
        )
    }

    var body: some View {
        Section {
            ForEach(Array(sets.enumerated()), id: \.element.id) { index, set in
                SetRow(number: index + 1, set: set, exerciseName: item.exerciseName, model: model)
            }
            .onDelete { offsets in
                for index in offsets { model.deleteSet(sets[index], environment: environment) }
            }
            Button {
                model.addSet(to: item, environment: environment)
            } label: {
                Label("Satz hinzufügen", systemImage: "plus.circle")
            }
        } header: {
            HStack {
                Text(item.exerciseName)
                Spacer()
                Button(role: .destructive) {
                    model.deleteExercise(item, environment: environment)
                } label: {
                    Label("\(item.exerciseName) entfernen", systemImage: "trash").labelStyle(.iconOnly)
                }
            }
        }
    }
}

private struct SetRow: View {
    @Environment(AppEnvironment.self) private var environment
    let number: Int
    @Bindable var set: ExerciseSetRecord
    let exerciseName: String
    let model: WorkoutViewModel
    @State private var weightText: String
    @State private var repsText: String

    init(number: Int, set: ExerciseSetRecord, exerciseName: String, model: WorkoutViewModel) {
        self.number = number
        self.set = set
        self.exerciseName = exerciseName
        self.model = model
        _weightText = State(initialValue: set.weightKg.map(Format.input) ?? "")
        _repsText = State(initialValue: set.reps.map(String.init) ?? "")
    }

    var body: some View {
        HStack(spacing: 10) {
            Text("\(number)")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.secondary)
                .frame(width: 22)
                .accessibilityLabel("Satz \(number)")

            TextField("kg", text: $weightText)
                .keyboardType(.decimalPad)
                .textFieldStyle(.roundedBorder)
                .frame(maxWidth: 90)
                .accessibilityLabel("Gewicht in Kilogramm, Satz \(number), \(exerciseName)")
                .onChange(of: weightText) { _, text in
                    // Ausserhalb von 0 bis 2000 kg lehnt der Server den Satz ab.
                    let value = text.isEmpty ? nil : Format.parseNumber(text).flatMap { (0...2000).contains($0) ? $0 : nil }
                    if value != set.weightKg, text.isEmpty || value != nil {
                        set.weightKg = value
                        model.setChanged(set, environment: environment)
                    }
                }
            Text("kg ×").foregroundStyle(.secondary)

            TextField("Wdh.", text: $repsText)
                .keyboardType(.numberPad)
                .textFieldStyle(.roundedBorder)
                .frame(maxWidth: 70)
                .accessibilityLabel("Wiederholungen, Satz \(number), \(exerciseName)")
                .onChange(of: repsText) { _, text in
                    let value = text.isEmpty ? nil : Int(text).flatMap { (0...10_000).contains($0) ? $0 : nil }
                    if value != set.reps, text.isEmpty || value != nil {
                        set.reps = value
                        model.setChanged(set, environment: environment)
                    }
                }

            Spacer()

            Button {
                model.toggleCompleted(set, environment: environment)
            } label: {
                Image(systemName: set.completed ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(set.completed ? Color.green : Color.secondary)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(set.completed ? "Satz \(number) abgeschlossen" : "Satz \(number) abschliessen")
            .accessibilityAddTraits(set.completed ? .isSelected : [])
        }
    }
}

/// Pausen-Timer am unteren Rand.
private struct RestTimerBar: View {
    let model: WorkoutViewModel

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let remaining = model.remainingRest(at: context.date)
            let progress = model.restDuration > 0 ? 1 - remaining / model.restDuration : 1
            VStack(spacing: 10) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Pause").font(.caption).opacity(0.85)
                        Text(Duration.seconds(remaining.rounded(.up)).formatted(.time(pattern: .minuteSecond)))
                            .font(.system(.title, design: .rounded).weight(.bold))
                            .monospacedDigit()
                    }
                    Spacer()
                    Button("+30 s") { model.extendRest(by: 30) }
                        .buttonStyle(.bordered)
                    Button("Überspringen") { model.cancelRest() }
                        .buttonStyle(.bordered)
                }
                ProgressView(value: min(1, max(0, progress)))
                    .tint(.white)
            }
            .tint(.white)
            .foregroundStyle(.white)
            .padding(16)
            .background(Theme.heroGradient, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
            .padding(.horizontal, 12)
            .padding(.bottom, 8)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Pausen-Timer")
            .accessibilityValue("\(Int(remaining.rounded(.up))) Sekunden verbleiben")
        }
    }
}
