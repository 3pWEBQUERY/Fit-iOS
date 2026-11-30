import SwiftData
import SwiftUI

struct TodayView: View {
    @State private var day = Day.today()
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        NavigationStack {
            TodayContent(day: day)
        }
        .onChange(of: scenePhase) { _, phase in
            // Nach Mitternacht auf den neuen Tag wechseln.
            if phase == .active { day = Day.today() }
        }
    }
}

/// Wann «Heute» Apple Health laufend abfragt.
private struct HealthPolling: Equatable {
    let connected: Bool
    let active: Bool
}

private struct TodayContent: View {
    /// So oft liest «Heute» Apple Health neu, solange die Ansicht offen ist.
    private static let healthRefreshInterval = Duration.seconds(30)

    @Environment(AppEnvironment.self) private var environment
    @Environment(\.scenePhase) private var scenePhase
    @Query private var entries: [FoodEntryRecord]
    @Query private var water: [WaterEntryRecord]
    @Query private var workouts: [WorkoutRecord]
    @Query private var sets: [ExerciseSetRecord]
    @Query private var profiles: [ProfileRecord]
    @Query(sort: \WeightEntryRecord.day, order: .reverse) private var weights: [WeightEntryRecord]
    @State private var model = TodayViewModel()
    @State private var stories = StoriesViewModel()
    @State private var showsProfile = false

    let day: Day

    init(day: Day) {
        self.day = day
        let value = day.value
        _entries = Query(filter: #Predicate<FoodEntryRecord> { $0.day == value })
        _water = Query(filter: #Predicate<WaterEntryRecord> { $0.day == value }, sort: \WaterEntryRecord.loggedAt)
        _workouts = Query(filter: #Predicate<WorkoutRecord> { $0.day == value })
    }

    /// Kennzahlen der Tagesgrafik. Werte aus Apple Health nur, wenn es verbunden ist.
    private func metrics(for summary: DaySummary) -> [DailyMetric] {
        let connected = profile?.healthKitEnabled == true
        let health = connected ? environment.health.today : nil
        let workoutIDs = Set(workouts.map(\.id))
        let todaysSets = sets.filter { workoutIDs.contains($0.workoutID) }
        return DailyMetrics.make(
            summary: summary,
            proteinGoalG: profile?.proteinGoalG,
            healthConnected: connected,
            steps: health?.steps,
            activeEnergyKcal: health?.activeEnergyKcal,
            sleepHours: health?.sleepHours,
            weightKg: weights.first?.weightKg ?? health?.latestWeightKg,
            heightCm: profile?.heightCm,
            completedSets: todaysSets.filter(\.completed).count,
            plannedSets: todaysSets.count,
            finishedWorkouts: workouts.filter(\.isFinished).count
        )
    }

    private var profile: ProfileRecord? { profiles.first }

    /// Schaltet Apple Health ein und lässt iOS nach dem Zugriff fragen.
    private func connectHealth() {
        guard let profile else { return }
        profile.healthKitEnabled = true
        environment.store.save()
        Task { await environment.health.requestAuthorization() }
    }

    private var summary: DaySummary {
        StatsCalculator.daySummary(
            entries: entries.map(\.totals),
            waterAmountsMl: water.map(\.amountMl),
            calorieGoal: profile?.calorieGoalKcal,
            waterGoalMl: profile?.waterGoalMl
        )
    }

    var body: some View {
        let summary = self.summary
        ScrollView {
            VStack(spacing: 16) {
                SyncStatusBanner()
                StoryRail(model: stories) { model.showsShareComposer = true }
                DailyFlowerCard(
                    metrics: metrics(for: summary),
                    onConnectHealth: environment.health.isAvailable && profile?.healthKitEnabled != true ? connectHealth : nil
                )
                CalorieCard(summary: summary, health: profile?.healthKitEnabled == true ? environment.health.today : nil)
                MacroCard(summary: summary, profile: profile)
                WaterCard(
                    summary: summary,
                    canUndo: !water.isEmpty,
                    add: { model.addWater($0, day: day, summary: summary, environment: environment) },
                    undo: { model.undoLastWater(water, environment: environment) }
                )
            }
            .padding(16)
        }
        .background(Theme.screenBackground)
        .navigationTitle("Heute")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button {
                    showsProfile = true
                } label: {
                    Label("Profil", systemImage: "person.crop.circle")
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    model.showsShareComposer = true
                } label: {
                    Label("Teilen", systemImage: "square.and.arrow.up")
                }
            }
        }
        .refreshable {
            await environment.sync.syncNow()
            await environment.health.refresh()
            await stories.load(environment: environment)
        }
        .task(id: profile?.storyScopeRaw) { await stories.load(environment: environment) }
        // Schritte und Aktivkalorien laufend nachführen, solange «Heute» sichtbar ist.
        .task(id: HealthPolling(connected: profile?.healthKitEnabled == true, active: scenePhase == .active)) {
            guard profile?.healthKitEnabled == true, scenePhase == .active else { return }
            await environment.health.refresh()
            while !Task.isCancelled {
                try? await Task.sleep(for: Self.healthRefreshInterval)
                if Task.isCancelled { break }
                await environment.health.refresh()
            }
        }
        .sheet(isPresented: $model.showsShareComposer) {
            ShareCardComposerView(initialKind: .macros)
        }
        .sheet(isPresented: $showsProfile) {
            ProfileView()
        }
    }
}

private struct CalorieCard: View {
    let summary: DaySummary
    let health: HealthKitService.Snapshot?

    var body: some View {
        VStack(spacing: 16) {
            HStack(spacing: 20) {
                CalorieRing(progress: summary.calorieProgress, isOver: summary.isOverCalorieGoal) {
                    VStack(spacing: 2) {
                        Text(Format.kcal(summary.consumed.kcal))
                            .font(.system(.title, design: .rounded).weight(.bold))
                            .minimumScaleFactor(0.6)
                        Text(summary.calorieGoal.map { "von \($0) kcal" } ?? "kcal")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 18)
                }
                .frame(width: 150, height: 150)

                VStack(alignment: .leading, spacing: 12) {
                    if let remaining = summary.remainingKcal {
                        stat(remaining >= 0 ? "Übrig" : "Über dem Ziel", "\(abs(remaining)) kcal", emphasized: true)
                    } else {
                        stat("Ziel", "Im Profil festlegen", emphasized: false)
                    }
                    if let energy = health?.activeEnergyKcal {
                        stat("Aktivkalorien", "\(energy) kcal", emphasized: false)
                    }
                    if let steps = health?.steps {
                        stat("Schritte", steps.formatted(), emphasized: false)
                    }
                }
                Spacer(minLength: 0)
            }
        }
        .card()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Kalorien")
        .accessibilityValue(accessibilityValue)
    }

    private var accessibilityValue: String {
        var parts = ["\(Format.kcal(summary.consumed.kcal)) Kilokalorien gegessen"]
        if let goal = summary.calorieGoal, let remaining = summary.remainingKcal {
            parts.append("Ziel \(goal)")
            parts.append(remaining >= 0 ? "\(remaining) übrig" : "\(abs(remaining)) über dem Ziel")
        }
        if let energy = health?.activeEnergyKcal { parts.append("\(energy) Aktivkalorien") }
        if let steps = health?.steps { parts.append("\(steps) Schritte") }
        return parts.joined(separator: ", ")
    }

    private func stat(_ label: String, _ value: String, emphasized: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(value).font(emphasized ? .title3.weight(.semibold) : .subheadline.weight(.medium))
        }
    }
}

/// Ring mit Verlauf: verbraucht im Verhältnis zum Ziel.
struct CalorieRing<Center: View>: View {
    let progress: Double
    var isOver = false
    var lineWidth: CGFloat = 16
    @ViewBuilder var center: () -> Center

    var body: some View {
        ZStack {
            Circle()
                .stroke(Color(.tertiarySystemFill), lineWidth: lineWidth)
            Circle()
                .trim(from: 0, to: max(0.001, progress))
                .stroke(
                    isOver ? AnyShapeStyle(Color.red) : AnyShapeStyle(Theme.ringGradient),
                    style: StrokeStyle(lineWidth: lineWidth, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
                .animation(.easeOut(duration: 0.5), value: progress)
            center()
        }
        .padding(lineWidth / 2)
    }
}

private struct MacroCard: View {
    let summary: DaySummary
    let profile: ProfileRecord?
    @State private var showsDetails = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            MacroBar(title: "Protein", value: summary.consumed.proteinG, goal: profile?.proteinGoalG, color: Theme.protein)
            MacroBar(title: "Kohlenhydrate", value: summary.consumed.carbsG, goal: profile?.carbsGoalG, color: Theme.carbs)
            MacroBar(title: "Fett", value: summary.consumed.fatG, goal: profile?.fatGoalG, color: Theme.fat)

            DisclosureGroup("Details", isExpanded: $showsDetails) {
                VStack(spacing: 8) {
                    LabeledContent("Zucker", value: "\(Format.grams(summary.consumed.sugarG)) g")
                    LabeledContent("Ballaststoffe", value: "\(Format.grams(summary.consumed.fiberG)) g")
                    LabeledContent("Gesättigte Fette", value: "\(Format.grams(summary.consumed.saturatedFatG)) g")
                    LabeledContent("Salz", value: "\(Format.grams(summary.consumed.saltG)) g")
                }
                .font(.subheadline)
                .padding(.top, 8)
            }
            .font(.subheadline.weight(.medium))
        }
        .card()
    }
}

struct MacroBar: View {
    let title: String
    let value: Double
    let goal: Int?
    let color: Color

    private var progress: Double {
        guard let goal, goal > 0 else { return 0 }
        return min(1, value / Double(goal))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(title).font(.subheadline.weight(.medium))
                Spacer()
                Text(goal.map { "\(Format.grams(value)) / \($0) g" } ?? "\(Format.grams(value)) g")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color(.tertiarySystemFill))
                    Capsule()
                        .fill(color)
                        .frame(width: max(progress > 0 ? 8 : 0, proxy.size.width * progress))
                        .animation(.easeOut(duration: 0.4), value: progress)
                }
            }
            .frame(height: 8)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
        .accessibilityValue(goal.map { "\(Format.grams(value)) von \($0) Gramm" } ?? "\(Format.grams(value)) Gramm")
    }
}

private struct WaterCard: View {
    let summary: DaySummary
    let canUndo: Bool
    let add: (Int) -> Void
    let undo: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Wasser").font(.headline)
                    Text("\(Format.liters(milliliters: summary.waterMl)) von \(Format.liters(milliliters: summary.waterGoalMl)) Litern")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                if summary.waterGoalReached {
                    Label("Ziel erreicht", systemImage: "checkmark.seal.fill")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Theme.water)
                }
            }
            .accessibilityElement(children: .combine)

            ProgressView(value: summary.waterProgress)
                .tint(Theme.water)
                .accessibilityLabel("Wasser")
                .accessibilityValue("\(summary.waterMl) von \(summary.waterGoalMl) Millilitern")

            HStack(spacing: 10) {
                Button("+250 ml") { add(250) }
                    .buttonStyle(.bordered)
                    .accessibilityLabel("250 Milliliter Wasser hinzufügen")
                Button("+500 ml") { add(500) }
                    .buttonStyle(.borderedProminent)
                    .accessibilityLabel("500 Milliliter Wasser hinzufügen")
                Spacer()
                if canUndo {
                    Button(action: undo) {
                        Label("Letzten Eintrag rückgängig", systemImage: "arrow.uturn.backward")
                            .labelStyle(.iconOnly)
                    }
                    .buttonStyle(.bordered)
                }
            }
            .controlSize(.large)
        }
        .card()
    }
}
