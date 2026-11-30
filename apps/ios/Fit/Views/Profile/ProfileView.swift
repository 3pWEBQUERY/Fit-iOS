import AuthenticationServices
import SwiftData
import SwiftUI

/// Profil: Anzeigename, Ziele, Apple Health, Konto sichern, Export und Löschen.
struct ProfileView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme
    @Query private var profiles: [ProfileRecord]
    @Query(sort: \WeightEntryRecord.day, order: .reverse) private var weights: [WeightEntryRecord]
    @Query private var achievementRecords: [AchievementRecord]

    @State private var model = ProfileViewModel()
    @State private var healthEnabled = false
    @State private var showsDeleteConfirmation = false
    @State private var showsSignOutConfirmation = false

    var body: some View {
        NavigationStack {
            Form {
                if let profile = profiles.first {
                    nameSection
                    achievementsSection
                    CommunitySettingsSection(profile: profile)
                    goalsSection(profile)
                    healthSection(profile)
                    accountSection(profile)
                    dataSection
                    legalSection(profile)
                    signOutSection(profile)
                    deleteSection
                    statusSection
                }
            }
            .navigationTitle("Profil")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Sichern") {
                        if model.save(environment: environment) {
                            Haptics.success()
                            dismiss()
                        }
                    }
                }
            }
            .onAppear {
                if let profile = profiles.first {
                    model.load(from: profile)
                    healthEnabled = profile.healthKitEnabled
                }
            }
            .confirmationDialog(
                "Gesichertes Konto wiederherstellen?",
                isPresented: $model.showsRestoreConfirmation,
                titleVisibility: .visible
            ) {
                Button("Wiederherstellen und Gerätedaten ersetzen", role: .destructive) {
                    Task { await model.restore(environment: environment) }
                }
                Button("Abbrechen", role: .cancel) { model.cancelRestore() }
            } message: {
                Text("Mit dieser Apple-ID ist bereits ein Konto gesichert. Beim Wiederherstellen werden die Daten auf diesem Gerät durch die des gesicherten Kontos ersetzt. Das lässt sich nicht rückgängig machen.")
            }
            .confirmationDialog(
                "Konto und alle Daten löschen?",
                isPresented: $showsDeleteConfirmation,
                titleVisibility: .visible
            ) {
                Button("Endgültig löschen", role: .destructive) {
                    Task {
                        if await model.deleteAccount(environment: environment) {
                            dismiss()
                        }
                    }
                }
                Button("Abbrechen", role: .cancel) {}
            } message: {
                Text("Dein Konto, alle Einträge, Fotos, Beiträge und Kommentare werden auf dem Server und auf diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen.")
            }
        }
    }

    // MARK: - Abschnitte

    private var nameSection: some View {
        Section {
            TextField("Anzeigename", text: $model.displayName)
                .textContentType(.nickname)
                .autocorrectionDisabled()
        } header: {
            Text("Anzeigename")
        } footer: {
            Text("Erscheint bei deinen Beiträgen und Kommentaren in der Community. Ohne Anzeigename kannst du nichts posten.")
        }
    }

    private var achievementsSection: some View {
        Section {
            NavigationLink {
                AchievementsView()
            } label: {
                LabeledContent {
                    Text("\(Set(achievementRecords.filter { !$0.revoked }.map(\.key)).count) von \(AchievementCatalog.all.count)")
                } label: {
                    Label("Erfolge", systemImage: "rosette")
                }
            }
        }
    }

    private func goalsSection(_ profile: ProfileRecord) -> some View {
        Section {
            NumberField(title: "Kalorien", text: $model.calorieText, unit: "kcal", keyboard: .numberPad)
            if model.isBelowFloor {
                Label(
                    "Unter \(model.calorieFloor) kcal pro Tag ist ohne ärztliche Begleitung nicht empfehlenswert. Das Ziel lässt sich nicht tiefer setzen.",
                    systemImage: "exclamationmark.triangle"
                )
                .font(.footnote)
                .foregroundStyle(.orange)
            }
            NumberField(title: "Protein", text: $model.proteinText, unit: "g", keyboard: .numberPad)
            NumberField(title: "Kohlenhydrate", text: $model.carbsText, unit: "g", keyboard: .numberPad)
            NumberField(title: "Fett", text: $model.fatText, unit: "g", keyboard: .numberPad)
            NumberField(title: "Wasser", text: $model.waterText, unit: "ml", keyboard: .numberPad)
            NumberField(title: "Zielgewicht", text: $model.weightGoalText, unit: "kg")
            Button("Vorschlag neu berechnen") {
                model.applySuggestion(profile: profile, latestWeightKg: weights.first?.weightKg)
            }
            if let message = model.errorMessage {
                Text(message).font(.footnote).foregroundStyle(.red)
            }
        } header: {
            Text("Tagesziele")
        } footer: {
            Text("Der Vorschlag folgt der Formel von Mifflin-St Jeor mit deinem letzten Gewicht. Er ersetzt keine ärztliche oder ernährungsfachliche Beratung.")
        }
    }

    @ViewBuilder
    private func healthSection(_ profile: ProfileRecord) -> some View {
        if environment.health.isAvailable {
            Section {
                Toggle("Apple Health verwenden", isOn: $healthEnabled)
                    .onChange(of: healthEnabled) { _, enabled in
                        guard enabled != profile.healthKitEnabled else { return }
                        profile.healthKitEnabled = enabled
                        environment.store.save()
                        if enabled {
                            Task { await environment.health.requestAuthorization() }
                        } else {
                            environment.health.stopObserving()
                        }
                    }
            } header: {
                Text("Apple Health")
            } footer: {
                Text("Liest Schritte, Aktivkalorien, Schlaf und Gewicht und schreibt dein erfasstes Gewicht. Die gelesenen Health-Daten bleiben auf diesem Gerät und werden nicht an den Server übertragen. Den Zugriff verwaltest du in der Health-App.")
            }
        }
    }

    private func accountSection(_ profile: ProfileRecord) -> some View {
        Section {
            if let email = profile.email {
                LabeledContent("E-Mail", value: email)
            } else {
                NavigationLink {
                    AddCredentialsView()
                } label: {
                    Label("E-Mail und Passwort hinzufügen", systemImage: "envelope")
                }
            }
            if profile.appleLinked {
                Label("Mit deiner Apple-ID gesichert", systemImage: "checkmark.shield")
            } else if model.isSigningIn {
                HStack {
                    ProgressView()
                    Text("Anmeldung läuft …").foregroundStyle(.secondary)
                }
            } else {
                SignInWithAppleButton(.signIn) { request in
                    request.requestedScopes = []
                    request.nonce = model.prepareNonce()
                } onCompletion: { result in
                    handleAppleResult(result)
                }
                .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
                .frame(height: 48)
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
            }
            if let message = model.accountMessage {
                Text(message).font(.footnote).foregroundStyle(.secondary)
            }
        } header: {
            Text("Konto")
        } footer: {
            Text(
                profile.appleLinked || profile.email != nil
                    ? "Auf einem neuen Gerät meldest du dich auf der Startseite an und erhältst deine Daten zurück."
                    : "Dein Konto ist anonym und an dieses Gerät gebunden. Mit E-Mail und Passwort oder deiner Apple-ID sicherst du es und findest deine Daten auf einem neuen Gerät wieder."
            )
        }
    }

    /// Abmelden gibt es nur für Konten, in die man wieder hineinkommt.
    @ViewBuilder
    private func signOutSection(_ profile: ProfileRecord) -> some View {
        if profile.email != nil || profile.appleLinked {
            Section {
                Button("Abmelden") { showsSignOutConfirmation = true }
                    .confirmationDialog(
                        "Auf diesem Gerät abmelden?",
                        isPresented: $showsSignOutConfirmation,
                        titleVisibility: .visible
                    ) {
                        Button("Abmelden", role: .destructive) {
                            Task {
                                // Solange das Token noch gilt: keine Mitteilungen mehr an dieses Gerät.
                                await environment.push.deactivate()
                                await environment.sync.signOut()
                                dismiss()
                            }
                        }
                        Button("Abbrechen", role: .cancel) {}
                    } message: {
                        Text(
                            environment.sync.pendingChanges > 0
                                ? "Deine Daten werden von diesem Gerät entfernt und bleiben im Konto gespeichert. \(environment.sync.pendingChanges) Änderungen sind noch nicht gesendet; ohne Verbindung gehen sie verloren."
                                : "Deine Daten werden von diesem Gerät entfernt und bleiben im Konto gespeichert."
                        )
                    }
            }
        }
    }

    private var dataSection: some View {
        Section {
            if let url = model.exportURL {
                ShareLink(item: url) {
                    Label("Export sichern oder teilen", systemImage: "square.and.arrow.up")
                }
            }
            Button {
                Task { await model.prepareExport(environment: environment) }
            } label: {
                if model.isExporting {
                    HStack {
                        ProgressView()
                        Text("Export wird vorbereitet …")
                    }
                } else {
                    Label(
                        model.exportURL == nil ? "Meine Daten exportieren" : "Export neu erstellen",
                        systemImage: "arrow.down.doc"
                    )
                }
            }
            .disabled(model.isExporting)
            NavigationLink {
                BlockedUsersView()
            } label: {
                Label("Blockierte Konten", systemImage: "hand.raised")
            }
        } header: {
            Text("Deine Daten")
        } footer: {
            Text("Der Export enthält alles, was der Server über dein Konto speichert, als JSON-Datei.")
        }
    }

    private func legalSection(_ profile: ProfileRecord) -> some View {
        Section {
            Link(destination: environment.config.privacyURL) {
                Label("Datenschutzerklärung", systemImage: "lock.doc")
            }
            Link(destination: environment.config.imprintURL) {
                Label("Impressum", systemImage: "building.2")
            }
            if !environment.config.contactEmail.isEmpty,
               let mail = URL(string: "mailto:\(environment.config.contactEmail)") {
                Link(destination: mail) {
                    Label("Kontakt", systemImage: "envelope")
                }
            }
            if let consentAt = profile.consentAt {
                LabeledContent("Einwilligung erteilt") {
                    Text(consentAt.formatted(date: .abbreviated, time: .omitted))
                }
            }
            OpenFoodFactsAttribution()
        } header: {
            Text("Rechtliches")
        } footer: {
            Text("Deine Daten liegen bei Railway in der EU. Der Betreiber kann sie zur Unterstützung und Moderation einsehen und bearbeiten; jeder Zugriff wird protokolliert.")
        }
    }

    private var deleteSection: some View {
        Section {
            Button(role: .destructive) {
                showsDeleteConfirmation = true
            } label: {
                if model.isDeleting {
                    HStack {
                        ProgressView()
                        Text("Konto wird gelöscht …")
                    }
                } else {
                    Label("Konto und Daten löschen", systemImage: "trash")
                }
            }
            .disabled(model.isDeleting)
        } footer: {
            Text("Zum Löschen braucht die App eine Verbindung zum Server.")
        }
    }

    private var statusSection: some View {
        Section {
            LabeledContent("Zuletzt abgeglichen") {
                if let last = environment.sync.lastSyncAt {
                    Text(last.formatted(date: .abbreviated, time: .shortened))
                } else {
                    Text("Noch nie")
                }
            }
            if environment.sync.pendingChanges > 0 {
                LabeledContent("Noch nicht gesendet", value: "\(environment.sync.pendingChanges)")
            }
            Button("Jetzt abgleichen") {
                Task { await environment.sync.syncNow() }
            }
            .disabled(environment.sync.status == .syncing)
            LabeledContent("Server", value: environment.config.environmentLabel)
        } footer: {
            Text(
                environment.config.isProduction
                    ? "\(environment.config.appName) \(environment.config.version)"
                    : "\(environment.config.appName) \(environment.config.version) · Dieser Build spricht mit der Testumgebung. Ihre Daten sind von der Produktion getrennt; im Admin siehst du sie nur unter der Staging-Adresse."
            )
        }
    }

    // MARK: - Mit Apple anmelden

    private func handleAppleResult(_ result: Result<ASAuthorization, Error>) {
        switch result {
        case .success(let authorization):
            guard
                let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                let tokenData = credential.identityToken,
                let token = String(data: tokenData, encoding: .utf8)
            else {
                model.signInFailed()
                return
            }
            Task { await model.link(identityToken: token, environment: environment) }
        case .failure(let error):
            // Abbrechen ist kein Fehler.
            if let authError = error as? ASAuthorizationError, authError.code == .canceled { return }
            model.signInFailed()
        }
    }
}

/// E-Mail und Passwort zu einem anonymen Konto hinzufügen.
struct AddCredentialsView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @State private var model = AuthViewModel()

    var body: some View {
        Form {
            Section {
                TextField("E-Mail-Adresse", text: $model.email)
                    .keyboardType(.emailAddress)
                    .textContentType(.username)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                SecureField("Passwort", text: $model.password)
                    .textContentType(.newPassword)
            } footer: {
                Text("Mindestens \(AuthViewModel.minimumPasswordLength) Zeichen. Danach kannst du dich auf jedem Gerät mit diesen Daten anmelden.")
            }
            if let message = model.errorMessage {
                Section {
                    Label(message, systemImage: "exclamationmark.triangle").foregroundStyle(.red)
                }
            }
            Section {
                Button {
                    Task {
                        if await model.addCredentials(environment: environment) { dismiss() }
                    }
                } label: {
                    if model.isWorking {
                        ProgressView()
                    } else {
                        Text("Sichern").fontWeight(.semibold)
                    }
                }
                .disabled(!model.canSubmit(.register))
            }
        }
        .navigationTitle("E-Mail und Passwort")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Liste der blockierten Konten mit «Blockierung aufheben».
struct BlockedUsersView: View {
    @Environment(AppEnvironment.self) private var environment
    @State private var users: [BlockedUser] = []
    @State private var isLoading = true
    @State private var errorMessage: String?

    var body: some View {
        Group {
            if isLoading {
                ProgressView("Wird geladen …")
            } else if let errorMessage, users.isEmpty {
                ErrorStateView(message: errorMessage) {
                    Task { await load() }
                }
            } else if users.isEmpty {
                EmptyStateView(
                    systemImage: "hand.raised",
                    title: "Niemand blockiert",
                    message: "Blockierst du ein Konto in der Community, erscheint es hier. Beiträge und Kommentare blockierter Konten siehst du nicht."
                )
            } else {
                List {
                    Section {
                        ForEach(users) { user in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(user.displayName)
                                    Text("Blockiert am \(user.createdAt.formatted(date: .abbreviated, time: .omitted))")
                                        .font(.footnote)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                Button("Aufheben") {
                                    Task { await unblock(user) }
                                }
                                .buttonStyle(.bordered)
                                .accessibilityLabel("Blockierung von \(user.displayName) aufheben")
                            }
                        }
                    } footer: {
                        if let errorMessage {
                            Text(errorMessage).foregroundStyle(.red)
                        }
                    }
                }
            }
        }
        .navigationTitle("Blockierte Konten")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private func load() async {
        errorMessage = nil
        do {
            users = try await environment.community.blockedUsers()
        } catch {
            errorMessage = CommunityViewModel.message(for: error)
        }
        isLoading = false
    }

    private func unblock(_ user: BlockedUser) async {
        errorMessage = nil
        do {
            try await environment.community.setBlocked(userID: user.userId, blocked: false)
            users.removeAll { $0.id == user.id }
        } catch {
            errorMessage = CommunityViewModel.message(for: error)
        }
    }
}
