import Charts
import SwiftData
import SwiftUI

/// Tab «Fortschritt»: Gewichtsverlauf, Kalorienbilanz, Makro-Verteilung,
/// Trainingsvolumen und Tracking-Streak.
struct ProgressScreen: View {
    enum Period: Int, CaseIterable, Identifiable {
        case week = 7
        case month = 30

        var id: Int { rawValue }
        var title: String { self == .week ? "Woche" : "Monat" }
    }

    @Environment(AppEnvironment.self) private var environment
    @Query(sort: \WeightEntryRecord.day) private var weights: [WeightEntryRecord]
    @Query private var entries: [FoodEntryRecord]
    @Query private var sets: [ExerciseSetRecord]
    @Query private var workouts: [WorkoutRecord]
    @Query private var profiles: [ProfileRecord]
    @State private var period: Period = .week
    @State private var showsWeightSheet = false

    private var today: Day { Day.today() }
    private var start: Day { today.adding(days: -(period.rawValue - 1)) }

    private var weightPoints: [DayValue] {
        weights.compactMap { entry -> DayValue? in
            guard let day = Day(entry.day), day >= start, day <= today else { return nil }
            return DayValue(day: day, value: entry.weightKg)
        }
    }

    private var consumedPerDay: [DayValue] {
        let values = entries.compactMap { entry -> (day: Day, value: Double)? in
            Day(entry.day).map { (day: $0, value: entry.kcal) }
        }
        return StatsCalculator.dailyTotals(values: values, from: start, through: today)
    }

    private var periodTotals: NutrientTotals {
        let range = start.value...today.value
        return NutritionCalculator.sum(entries.filter { range.contains($0.day) }.map(\.totals))
    }

    private var volumePerDay: [DayValue] {
        var dayByWorkout: [UUID: Day] = [:]
        for workout in workouts {
            if let day = Day(workout.day) { dayByWorkout[workout.id] = day }
        }
        let values = sets.compactMap { set -> TrainingSetValue? in
            guard let day = dayByWorkout[set.workoutID] else { return nil }
            return TrainingSetValue(day: day, reps: set.reps, weightKg: set.weightKg, completed: set.completed)
        }
        return StatsCalculator.trainingVolume(sets: values, from: start, through: today)
    }

    private var streak: Streak {
        StatsCalculator.streak(days: Set(entries.compactMap { Day($0.day) }), today: today)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    Picker("Zeitraum", selection: $period) {
                        ForEach(Period.allCases) { period in
                            Text(period.title).tag(period)
                        }
                    }
                    .pickerStyle(.segmented)

                    StreakCard(streak: streak)
                    WeightCard(points: weightPoints, goal: profiles.first?.weightGoalKg) { showsWeightSheet = true }
                    BalanceCard(consumed: consumedPerDay, goal: profiles.first?.calorieGoalKcal)
                    MacroShareCard(totals: periodTotals)
                    VolumeCard(volume: volumePerDay)
                }
                .padding(16)
            }
            .background(Theme.screenBackground)
            .navigationTitle("Fortschritt")
            .refreshable { await environment.sync.syncNow() }
            .sheet(isPresented: $showsWeightSheet) {
                WeightEntrySheet(latest: weights.last?.weightKg)
            }
        }
    }
}

private struct ChartCard<Content: View>: View {
    let title: String
    let value: String?
    var detail: String?
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.headline)
                    if let detail {
                        Text(detail).font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                Spacer()
                if let value {
                    Text(value).font(.title3.weight(.semibold)).monospacedDigit()
                }
            }
            content()
        }
        .card()
    }
}

private struct NoDataHint: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .frame(maxWidth: .infinity, minHeight: 80, alignment: .center)
            .multilineTextAlignment(.center)
    }
}

private struct StreakCard: View {
    let streak: Streak

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text("Tracking-Streak").font(.headline)
                Text("Längste Serie: \(streak.longest) \(streak.longest == 1 ? "Tag" : "Tage")")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Label("\(streak.current) \(streak.current == 1 ? "Tag" : "Tage")", systemImage: "flame.fill")
                .font(.title3.weight(.semibold))
                .foregroundStyle(streak.current > 0 ? Theme.carbs : Color.secondary)
        }
        .card()
        .accessibilityElement(children: .combine)
    }
}

private struct WeightCard: View {
    let points: [DayValue]
    let goal: Double?
    let add: () -> Void

    var body: some View {
        ChartCard(
            title: "Gewicht",
            value: points.last.map { "\(Format.weight($0.value)) kg" },
            detail: StatsCalculator.change(in: points).map { change in
                "\(change > 0 ? "+" : "")\(Format.weight(change)) kg im Zeitraum"
            }
        ) {
            if points.isEmpty {
                NoDataHint(text: "Erfasse dein Gewicht, um den Verlauf zu sehen.")
            } else {
                let values = points.map(\.value) + (goal.map { [$0] } ?? [])
                let low = (values.min() ?? 0) - 1
                let high = (values.max() ?? 0) + 1
                Chart {
                    ForEach(points) { point in
                        LineMark(x: .value("Tag", point.day.date()), y: .value("Gewicht", point.value))
                            .interpolationMethod(.catmullRom)
                            .foregroundStyle(Theme.protein)
                        PointMark(x: .value("Tag", point.day.date()), y: .value("Gewicht", point.value))
                            .foregroundStyle(Theme.protein)
                    }
                    if let goal {
                        RuleMark(y: .value("Ziel", goal))
                            .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4]))
                            .foregroundStyle(.secondary)
                            .annotation(position: .top, alignment: .leading) {
                                Text("Ziel \(Format.weight(goal)) kg").font(.caption2).foregroundStyle(.secondary)
                            }
                    }
                }
                .chartYScale(domain: low...high)
                .frame(height: 180)
                .accessibilityLabel("Gewichtsverlauf")
            }
            Button(action: add) {
                Label("Gewicht erfassen", systemImage: "plus")
            }
            .buttonStyle(.bordered)
        }
    }
}

private struct BalanceCard: View {
    let consumed: [DayValue]
    let goal: Int?

    var body: some View {
        let tracked = consumed.filter { $0.value > 0 }
        ChartCard(
            title: "Kalorienbilanz",
            value: balanceText(tracked),
            detail: goal == nil ? "Gegessene Kalorien pro Tag" : "Gegessen im Vergleich zum Ziel"
        ) {
            if tracked.isEmpty {
                NoDataHint(text: "Sobald du Mahlzeiten erfasst, erscheint hier deine Bilanz.")
            } else {
                Chart {
                    ForEach(consumed) { point in
                        BarMark(
                            x: .value("Tag", point.day.date(), unit: .day),
                            y: .value("Kilokalorien", point.value),
                            width: .ratio(0.6)
                        )
                        .foregroundStyle(goal.map { point.value > Double($0) } == true ? Theme.fat : Theme.carbs)
                        .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
                    }
                    if let goal {
                        RuleMark(y: .value("Ziel", goal))
                            .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4]))
                            .foregroundStyle(.secondary)
                    }
                }
                .frame(height: 180)
                .accessibilityLabel("Kalorien pro Tag")
            }
        }
    }

    private func balanceText(_ tracked: [DayValue]) -> String? {
        guard let goal, let average = StatsCalculator.average(StatsCalculator.calorieBalance(consumed: tracked, goal: goal)) else {
            return StatsCalculator.average(tracked).map { "Ø \(Format.kcal($0)) kcal" }
        }
        let rounded = Int(average.rounded())
        return "Ø \(rounded > 0 ? "+" : "")\(rounded) kcal"
    }
}

private struct MacroShareCard: View {
    let totals: NutrientTotals

    private struct Slice: Identifiable {
        let name: String
        let share: Double
        let grams: Double
        let color: Color
        var id: String { name }
    }

    var body: some View {
        let share = StatsCalculator.macroShare(totals)
        let slices = [
            Slice(name: "Protein", share: share.protein, grams: totals.proteinG, color: Theme.protein),
            Slice(name: "Kohlenhydrate", share: share.carbs, grams: totals.carbsG, color: Theme.carbs),
            Slice(name: "Fett", share: share.fat, grams: totals.fatG, color: Theme.fat),
        ]
        ChartCard(title: "Makro-Verteilung", value: nil, detail: "Anteil an den Kalorien im Zeitraum") {
            if share.protein + share.carbs + share.fat == 0 {
                NoDataHint(text: "Noch keine Mahlzeiten im Zeitraum.")
            } else {
                HStack(spacing: 20) {
                    Chart(slices) { slice in
                        SectorMark(angle: .value("Anteil", slice.share), innerRadius: .ratio(0.62), angularInset: 2)
                            .cornerRadius(4)
                            .foregroundStyle(slice.color)
                    }
                    .frame(width: 130, height: 130)
                    .accessibilityHidden(true)

                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(slices) { slice in
                            HStack(spacing: 8) {
                                Circle().fill(slice.color).frame(width: 10, height: 10)
                                VStack(alignment: .leading, spacing: 0) {
                                    Text(slice.name).font(.subheadline)
                                    Text("\(Int((slice.share * 100).rounded())) % · \(Format.grams(slice.grams)) g")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                    Spacer(minLength: 0)
                }
            }
        }
    }
}

private struct VolumeCard: View {
    let volume: [DayValue]

    var body: some View {
        let total = volume.reduce(0) { $0 + $1.value }
        ChartCard(
            title: "Trainingsvolumen",
            value: total > 0 ? "\(Format.kcal(total)) kg" : nil,
            detail: "Bewegtes Gewicht abgeschlossener Sätze"
        ) {
            if total == 0 {
                NoDataHint(text: "Schliesse Sätze in einem Workout ab, um dein Volumen zu sehen.")
            } else {
                Chart(volume) { point in
                    BarMark(
                        x: .value("Tag", point.day.date(), unit: .day),
                        y: .value("Kilogramm", point.value),
                        width: .ratio(0.6)
                    )
                    .foregroundStyle(Theme.protein)
                    .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
                }
                .frame(height: 160)
                .accessibilityLabel("Trainingsvolumen pro Tag")
            }
        }
    }
}

/// Gewicht erfassen; auf Wunsch auch in Apple Health schreiben.
struct WeightEntrySheet: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @State private var weightText: String
    @State private var date = Date()
    @State private var note = ""

    init(latest: Double?) {
        _weightText = State(initialValue: latest.map(Format.weight) ?? "")
    }

    private var weight: Double? {
        Format.parseNumber(weightText).flatMap { (20...500).contains($0) ? $0 : nil }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    NumberField(title: "Gewicht", text: $weightText, unit: "kg")
                    DatePicker("Datum", selection: $date, in: ...Date(), displayedComponents: .date)
                    TextField("Notiz (optional)", text: $note)
                } footer: {
                    if environment.store.profile().healthKitEnabled {
                        Text("Der Wert wird auch in Apple Health gespeichert.")
                    }
                }
            }
            .navigationTitle("Gewicht erfassen")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Sichern", action: save).disabled(weight == nil)
                }
            }
        }
        .presentationDetents([.medium])
    }

    private func save() {
        guard let weight else { return }
        let store = environment.store
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        let entry = WeightEntryRecord(day: Day(date), weightKg: weight, note: trimmed.isEmpty ? nil : String(trimmed.prefix(500)))
        store.context.insert(entry)
        store.markChanged(.weightEntry, id: entry.id)
        environment.sync.localDataChanged()

        let profile = store.profile()
        let reachedGoal: Bool = {
            guard let goal = profile.weightGoalKg, let direction = profile.goal else { return false }
            switch direction {
            case .lose: return weight <= goal
            case .gain: return weight >= goal
            case .maintain: return false
            }
        }()
        if reachedGoal { Haptics.success() } else { Haptics.tap() }

        if profile.healthKitEnabled {
            let health = environment.health
            Task { await health.saveWeight(weight, at: date) }
        }
        dismiss()
    }
}
