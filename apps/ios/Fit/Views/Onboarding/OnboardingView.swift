import SwiftUI

struct OnboardingView: View {
    @Environment(AppEnvironment.self) private var environment
    @State private var model = OnboardingViewModel()
    /// Vom ersten Schritt zurück zur Startseite.
    var onBack: (() -> Void)?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    ProgressView(
                        value: Double(model.step.rawValue + 1),
                        total: Double(OnboardingViewModel.Step.allCases.count)
                    )
                    .accessibilityLabel("Schritt \(model.step.rawValue + 1) von \(OnboardingViewModel.Step.allCases.count)")

                    switch model.step {
                    case .welcome: welcome
                    case .body: bodyData
                    case .activity: activity
                    case .goal: goal
                    case .plan: plan
                    }
                }
                .padding(20)
            }
            .background(Theme.screenBackground)
            .safeAreaInset(edge: .bottom) {
                Button(model.step == .plan ? "Los geht's" : "Weiter") {
                    if model.step == .plan {
                        model.finish(environment: environment)
                    } else {
                        model.next()
                    }
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .frame(maxWidth: .infinity)
                .disabled(!model.canContinue)
                .padding(20)
                .background(.bar)
            }
            .toolbar {
                if model.step != .welcome {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("Zurück") { model.back() }
                    }
                } else if let onBack {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("Zurück", action: onBack)
                    }
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .scrollDismissesKeyboard(.interactively)
        }
    }

    private func header(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.largeTitle.bold())
                .accessibilityAddTraits(.isHeader)
            Text(text)
                .font(.body)
                .foregroundStyle(.secondary)
        }
    }

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 20) {
            header(
                "Bevor es losgeht",
                "In wenigen Schritten richtest du \(environment.config.appName) für dich ein."
            )

            VStack(alignment: .leading, spacing: 12) {
                Label("Keine Werbung, kein Tracking", systemImage: "hand.raised")
                Label("Export und Löschung jederzeit im Profil", systemImage: "square.and.arrow.up")
                Label("Daten aus Apple Health bleiben auf deinem iPhone", systemImage: "heart.text.square")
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
                Link("Datenschutzerklärung lesen", destination: environment.config.privacyURL)
                    .font(.subheadline)
            }
            .card()
        }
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

    private var activity: some View {
        VStack(alignment: .leading, spacing: 20) {
            header("Wie aktiv bist du?", "Wähle, was im Durchschnitt einer normalen Woche zutrifft.")
            VStack(spacing: 10) {
                ForEach(ActivityLevel.allCases) { level in
                    choice(title: level.title, detail: level.detail, selected: model.activity == level) {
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
                choice(title: Goal.lose.title, detail: "Rund 500 kcal unter deinem Bedarf", selected: model.goal == .lose) {
                    model.goal = .lose
                }
                choice(title: Goal.maintain.title, detail: "So viel essen, wie du verbrauchst", selected: model.goal == .maintain) {
                    model.goal = .maintain
                }
                choice(title: Goal.gain.title, detail: "Rund 300 kcal über deinem Bedarf", selected: model.goal == .gain) {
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

    private func choice(title: String, detail: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.headline)
                    Text(detail).font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer()
                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(selected ? Theme.accent : Color.secondary)
            }
            .card()
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
