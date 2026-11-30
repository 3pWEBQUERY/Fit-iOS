import SwiftUI

/// Einrichten in fünf Schritten. Jeder Schritt hat ein Foto, eine Überschrift
/// und seine Eingaben; unten steht der Knopf zum nächsten Schritt.
struct OnboardingView: View {
    @Environment(AppEnvironment.self) private var environment
    @State private var model: OnboardingViewModel
    /// Vom ersten Schritt zurück zur Startseite.
    var onBack: (() -> Void)?

    /// - Parameter model: Vorbereiteter Zustand; ohne Angabe beginnt das Einrichten von vorn.
    init(model: OnboardingViewModel? = nil, onBack: (() -> Void)? = nil) {
        _model = State(initialValue: model ?? OnboardingViewModel())
        self.onBack = onBack
    }

    private static let topAnchor = "anfang"

    var body: some View {
        GeometryReader { screen in
            ScrollViewReader { scroll in
                ScrollView {
                    VStack(alignment: .leading, spacing: 22) {
                        topBar
                        photo(height: min(max(screen.size.height * 0.27, 170), 250))
                        Group {
                            switch model.step {
                            case .welcome: welcome
                            case .body: bodyData
                            case .activity: activity
                            case .goal: goal
                            case .plan: plan
                            }
                        }
                        .id(model.step)
                        .transition(.opacity)
                    }
                    .padding(.horizontal, 20)
                    .padding(.top, 8)
                    .padding(.bottom, 24)
                    .id(Self.topAnchor)
                }
                .onChange(of: model.step) { _, _ in
                    scroll.scrollTo(Self.topAnchor, anchor: .top)
                }
            }
        }
        .background(Theme.screenBackground)
        .safeAreaInset(edge: .bottom) { continueBar }
        .scrollDismissesKeyboard(.interactively)
        .animation(.easeInOut(duration: 0.25), value: model.step)
    }

    // MARK: - Rahmen

    private var topBar: some View {
        let steps = OnboardingViewModel.Step.allCases
        return HStack(spacing: 12) {
            if model.step != .welcome || onBack != nil {
                Button {
                    if model.step == .welcome {
                        onBack?()
                    } else {
                        model.back()
                    }
                } label: {
                    Image(systemName: "chevron.left")
                        .font(.body.weight(.semibold))
                        .frame(width: 40, height: 40)
                        .background(Theme.cardBackground, in: Circle())
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Zurück")
            }
            HStack(spacing: 6) {
                ForEach(steps, id: \.rawValue) { step in
                    Capsule()
                        .fill(step.rawValue <= model.step.rawValue ? Theme.accent : Color(.systemGray4))
                        .frame(height: 5)
                }
            }
            .frame(minHeight: 44)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Schritt \(model.step.rawValue + 1) von \(steps.count)")
        }
    }

    private var imageName: String {
        switch model.step {
        case .welcome: return "OnboardingWelcome"
        case .body: return "OnboardingBody"
        case .activity: return "OnboardingActivity"
        case .goal: return "OnboardingGoal"
        case .plan: return "OnboardingPlan"
        }
    }

    private func photo(height: CGFloat) -> some View {
        Color(.tertiarySystemFill)
            .frame(height: height)
            .overlay(alignment: .top) {
                Image(imageName)
                    .resizable()
                    .scaledToFill()
            }
            .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
            .accessibilityHidden(true)
    }

    /// Sagt, was noch fehlt, solange der Knopf gesperrt ist.
    private var missingHint: String? {
        guard !model.canContinue else { return nil }
        switch model.step {
        case .welcome: return "Bestätige oben die Einwilligung, um fortzufahren."
        case .body: return "Trage Grösse und Gewicht ein, um fortzufahren."
        case .activity, .goal, .plan: return nil
        }
    }

    private var continueBar: some View {
        VStack(spacing: 8) {
            if let missingHint {
                Text(missingHint)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            Button {
                if model.step == .plan {
                    model.finish(environment: environment)
                } else {
                    model.next()
                }
            } label: {
                Text(model.step == .plan ? "Los geht's" : "Weiter")
                    .font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .foregroundStyle(.white)
                    .background(Theme.ctaGradient, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            }
            .buttonStyle(.plain)
            .disabled(!model.canContinue)
            .opacity(model.canContinue ? 1 : 0.4)
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity)
        .background(.bar)
    }

    private func header(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.system(.largeTitle, design: .rounded).weight(.heavy))
                .accessibilityAddTraits(.isHeader)
            Text(text)
                .font(.body)
                .foregroundStyle(.secondary)
        }
    }

    // MARK: - Schritte

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 20) {
            header(
                "Bevor es losgeht",
                "In wenigen Schritten richtest du \(environment.config.appName) für dich ein."
            )

            VStack(alignment: .leading, spacing: 14) {
                promise("hand.raised.fill", "Keine Werbung, kein Tracking")
                promise("square.and.arrow.up.fill", "Export und Löschung jederzeit im Profil")
                promise("heart.text.square.fill", "Daten aus Apple Health bleiben auf deinem iPhone")
            }
            .card()

            VStack(alignment: .leading, spacing: 12) {
                Text("Einwilligung")
                    .font(.headline)
                Text("Ernährungs-, Gewichts- und Trainingsdaten sind Gesundheitsdaten. Damit die App sie sichern und zwischen Geräten abgleichen kann, werden sie auf einem Server in der EU gespeichert. Die Betreiberin kann Einträge zur Fehlerbehebung und Moderation einsehen; jeder Zugriff wird protokolliert.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Toggle(isOn: $model.consentGiven) {
                    Text("Ich bin mindestens 16 Jahre alt und willige in die Bearbeitung meiner Gesundheitsdaten gemäss Datenschutzerklärung ein.")
                        .font(.subheadline)
                }
                .tint(Theme.accent)
                Link("Datenschutzerklärung lesen", destination: environment.config.privacyURL)
                    .font(.subheadline)
            }
            .card()
        }
    }

    private func promise(_ systemImage: String, _ text: String) -> some View {
        HStack(spacing: 12) {
            symbol(systemImage, active: true)
            Text(text)
                .font(.subheadline)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    /// Symbol in einem abgerundeten Feld.
    private func symbol(_ systemImage: String, active: Bool) -> some View {
        Image(systemName: systemImage)
            .font(.body.weight(.semibold))
            .foregroundStyle(active ? Theme.accent : Color.secondary)
            .frame(width: 38, height: 38)
            .background(
                (active ? Theme.accent.opacity(0.14) : Color(.tertiarySystemFill)),
                in: RoundedRectangle(cornerRadius: 11, style: .continuous)
            )
            .accessibilityHidden(true)
    }

    private var bodyData: some View {
        VStack(alignment: .leading, spacing: 20) {
            header("Über dich", "Damit lässt sich dein Energiebedarf schätzen.")
            VStack(spacing: 0) {
                LabeledContent("Geburtsjahr") {
                    Picker("Geburtsjahr", selection: $model.birthYear) {
                        ForEach(Array(model.birthYearRange).reversed(), id: \.self) { year in
                            Text(String(year)).tag(year)
                        }
                    }
                    .labelsHidden()
                }
                Divider()
                LabeledContent("Geschlecht") {
                    Picker("Geschlecht", selection: $model.sex) {
                        ForEach(Sex.allCases) { sex in
                            Text(sex.title).tag(sex)
                        }
                    }
                    .labelsHidden()
                }
                Divider().padding(.bottom, 8)
                NumberField(title: "Grösse", text: $model.heightText, unit: "cm")
                Divider().padding(.vertical, 8)
                NumberField(title: "Gewicht", text: $model.weightText, unit: "kg")
            }
            .card()
            Text("Das Geschlecht fliesst nur in die Formel für den Grundumsatz ein. Bei «Divers» rechnet die App mit dem Mittelwert.")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    private func icon(for level: ActivityLevel) -> String {
        switch level {
        case .sedentary: return "laptopcomputer"
        case .light: return "figure.walk"
        case .moderate: return "figure.run"
        case .active: return "figure.strengthtraining.traditional"
        case .veryActive: return "flame.fill"
        }
    }

    private var activity: some View {
        VStack(alignment: .leading, spacing: 20) {
            header("Wie aktiv bist du?", "Wähle, was im Durchschnitt einer normalen Woche zutrifft.")
            VStack(spacing: 10) {
                ForEach(ActivityLevel.allCases) { level in
                    choice(
                        systemImage: icon(for: level), title: level.title, detail: level.detail,
                        selected: model.activity == level
                    ) {
                        model.activity = level
                    }
                }
            }
        }
    }

    private var goal: some View {
        VStack(alignment: .leading, spacing: 20) {
            header("Was ist dein Ziel?", "Du kannst es später jederzeit im Profil ändern.")
            VStack(spacing: 10) {
                choice(
                    systemImage: "arrow.down.right", title: Goal.lose.title,
                    detail: "Rund 500 kcal unter deinem Bedarf", selected: model.goal == .lose
                ) {
                    model.goal = .lose
                }
                choice(
                    systemImage: "equal", title: Goal.maintain.title,
                    detail: "So viel essen, wie du verbrauchst", selected: model.goal == .maintain
                ) {
                    model.goal = .maintain
                }
                choice(
                    systemImage: "arrow.up.right", title: Goal.gain.title,
                    detail: "Rund 300 kcal über deinem Bedarf", selected: model.goal == .gain
                ) {
                    model.goal = .gain
                }
            }
        }
    }

    private var plan: some View {
        VStack(alignment: .leading, spacing: 20) {
            header("Dein Vorschlag", "Berechnet nach der Mifflin-St-Jeor-Formel aus deinen Angaben.")
            if let suggestion = model.suggestion {
                VStack(alignment: .leading, spacing: 12) {
                    LabeledContent("Geschätzter Bedarf", value: "\(suggestion.maintenanceKcal) kcal")
                    Divider()
                    NumberField(title: "Tagesziel", text: $model.calorieGoalText, unit: "kcal", keyboard: .numberPad)
                        .font(.headline)
                        .onChange(of: model.calorieGoalText) { _, _ in
                            model.calorieGoalEdited = model.calorieGoalText != String(suggestion.kcal)
                        }
                    if model.calorieGoalEdited {
                        Button("Vorschlag (\(suggestion.kcal) kcal) wiederherstellen") {
                            model.resetToSuggestion()
                        }
                        .font(.subheadline)
                    }
                }
                .card()

                if let goal = model.calorieGoal, let weight = model.weightKg {
                    targets(calorieGoal: goal, weightKg: weight)
                }

                if suggestion.flooredToMinimum {
                    Label(
                        "Rechnerisch läge dein Ziel tiefer. Die App schlägt nie weniger als \(model.calorieFloor) kcal vor.",
                        systemImage: "info.circle"
                    )
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                }
            }
            if model.isBelowFloor {
                Label(
                    "Mindestens \(model.calorieFloor) kcal. Tiefere Ziele unterstützt die App nicht.",
                    systemImage: "exclamationmark.triangle"
                )
                .font(.footnote)
                .foregroundStyle(.red)
            }
            Text("Das ist keine medizinische Beratung. Bei Vorerkrankungen, in der Schwangerschaft oder bei einer Essstörung in der Vorgeschichte sprich bitte zuerst mit einer Fachperson.")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    /// Was aus dem Tagesziel folgt: Makros und Wasser, so wie sie «Los geht's» speichert.
    private func targets(calorieGoal: Int, weightKg: Double) -> some View {
        let macros = CalorieGoalCalculator.macroGoals(calorieGoalKcal: calorieGoal, weightKg: weightKg)
        let water = CalorieGoalCalculator.waterGoalMl(weightKg: weightKg)
        return VStack(alignment: .leading, spacing: 12) {
            Text("Daraus ergeben sich")
                .font(.headline)
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                target("Protein", "\(macros.proteinG) g", Theme.protein)
                target("Kohlenhydrate", "\(macros.carbsG) g", Theme.carbs)
                target("Fett", "\(macros.fatG) g", Theme.fat)
                target("Wasser", "\(Format.liters(milliliters: water)) l", Theme.water)
            }
            Text("Alle Ziele kannst du später im Profil anpassen.")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
        .card()
    }

    private func target(_ label: String, _ value: String, _ color: Color) -> some View {
        HStack(spacing: 10) {
            RoundedRectangle(cornerRadius: 2, style: .continuous)
                .fill(color)
                .frame(width: 4, height: 34)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(value).font(.headline)
                Text(label).font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 8)
        .padding(.horizontal, 10)
        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private func choice(
        systemImage: String, title: String, detail: String, selected: Bool, action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                symbol(systemImage, active: selected)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.headline)
                    Text(detail)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                        .multilineTextAlignment(.leading)
                }
                Spacer(minLength: 8)
                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(selected ? Theme.accent : Color(.systemGray3))
                    .accessibilityHidden(true)
            }
            .card(padding: 14)
            .overlay {
                RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous)
                    .strokeBorder(selected ? Theme.accent : .clear, lineWidth: 2)
            }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
