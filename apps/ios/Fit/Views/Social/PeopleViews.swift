import SwiftUI

/// Personen suchen und folgen; darunter, wem man schon folgt.
struct PeopleSearchView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @State private var model: PeopleViewModel?

    var body: some View {
        NavigationStack {
            Group {
                if let model {
                    list(model)
                } else {
                    ProgressView()
                }
            }
            .navigationTitle("Personen")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Schliessen") { dismiss() }
                }
            }
        }
        .task {
            if model == nil {
                let created = PeopleViewModel(environment: environment)
                model = created
                await created.loadFollowing()
            }
        }
    }

    @ViewBuilder
    private func list(_ model: PeopleViewModel) -> some View {
        @Bindable var model = model
        List {
            if model.trimmedQuery.count >= 2 {
                Section("Treffer") {
                    if model.isSearching {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("Suche läuft")
                        }
                        .foregroundStyle(.secondary)
                    } else if model.results.isEmpty {
                        Text("Niemand gefunden. Gesucht wird nach dem Anzeigenamen.")
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(model.results) { user in
                            PersonRow(user: user) { follow in
                                Task { await model.setFollowing(user, follow) }
                            }
                        }
                    }
                }
            }
            Section("Du folgst") {
                if model.following.isEmpty {
                    Text("Noch niemandem. Suche oben nach einem Anzeigenamen.")
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(model.following) { user in
                        PersonRow(user: user) { follow in
                            Task { await model.setFollowing(user, follow) }
                        }
                    }
                }
            }
            if let message = model.errorMessage {
                Section {
                    Label(message, systemImage: "exclamationmark.triangle").foregroundStyle(.red)
                }
            }
        }
        .searchable(text: $model.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Anzeigename suchen")
        .autocorrectionDisabled()
    }
}

/// Zeile mit Profilbild, Name und «Folgen».
struct PersonRow: View {
    let user: UserSummary
    let onFollow: (Bool) -> Void

    var body: some View {
        HStack(spacing: 12) {
            NavigationLink {
                UserProfileView(userID: user.id, fallbackName: user.displayName)
            } label: {
                HStack(spacing: 12) {
                    AvatarView(name: user.displayName, mediaID: user.avatarId, size: 40)
                    Text(user.displayName)
                }
            }
            Button(user.followedByMe ? "Gefolgt" : "Folgen") {
                onFollow(!user.followedByMe)
            }
            .buttonStyle(.bordered)
            .tint(user.followedByMe ? .secondary : Theme.accent)
            .accessibilityLabel(user.followedByMe ? "\(user.displayName) nicht mehr folgen" : "\(user.displayName) folgen")
        }
    }
}

/// Profil einer anderen Person: folgen, Plaketten, herausfordern.
struct UserProfileView: View {
    @Environment(AppEnvironment.self) private var environment
    let userID: UUID
    let fallbackName: String

    @State private var user: UserProfileDTO?
    @State private var errorMessage: String?
    @State private var isWorking = false
    @State private var showsDuel = false
    @State private var reportItem: ReportItem?
    @State private var showsBlockConfirmation = false

    private let columns = [GridItem(.adaptive(minimum: 84), spacing: 12)]

    var body: some View {
        ScrollView {
            if let user {
                content(user)
            } else if let errorMessage {
                ErrorStateView(message: errorMessage) { Task { await load() } }
                    .padding(.top, 60)
            } else {
                ProgressView().padding(.top, 80)
            }
        }
        .background(Theme.screenBackground)
        .navigationTitle(user?.displayName ?? fallbackName)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let user {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Button("Konto melden", systemImage: "flag") {
                            reportItem = ReportItem(target: .user, id: user.id, title: "Konto melden")
                        }
                        Button("\(user.displayName) blockieren", systemImage: "hand.raised", role: .destructive) {
                            showsBlockConfirmation = true
                        }
                    } label: {
                        Label("Mehr", systemImage: "ellipsis.circle")
                    }
                }
            }
        }
        .task { await load() }
        .sheet(isPresented: $showsDuel) {
            if let user {
                NewDuelView(opponent: PostAuthor(id: user.id, displayName: user.displayName, avatarId: user.avatarId))
            }
        }
        .sheet(item: $reportItem) { item in
            ReportSheet(item: item, model: CommunityViewModel(repository: environment.community))
        }
        .confirmationDialog(
            "\(user?.displayName ?? fallbackName) blockieren?",
            isPresented: $showsBlockConfirmation,
            titleVisibility: .visible
        ) {
            Button("Blockieren", role: .destructive) {
                Task {
                    try? await environment.community.setBlocked(userID: userID, blocked: true)
                    await load()
                }
            }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text("Ihr seht gegenseitig keine Beiträge und Stories mehr und folgt euch nicht mehr.")
        }
    }

    private func content(_ user: UserProfileDTO) -> some View {
        VStack(spacing: 18) {
            VStack(spacing: 12) {
                AvatarView(name: user.displayName, mediaID: user.avatarId, size: 96)
                Text(user.displayName).font(.title2.weight(.bold))
                if user.followsMe {
                    Text("Folgt dir").font(.footnote).foregroundStyle(.secondary)
                }
                HStack(spacing: 28) {
                    stat("\(user.postCount)", "Beiträge")
                    stat("\(user.followerCount)", "Follower")
                    stat("\(user.followingCount)", "Gefolgt")
                }
                if user.blockedByMe {
                    Text("Du hast dieses Konto blockiert. Im Profil unter «Blockierte Konten» hebst du das auf.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                } else {
                    HStack(spacing: 12) {
                        Button {
                            Task { await toggleFollow(user) }
                        } label: {
                            Text(user.followedByMe ? "Gefolgt" : "Folgen").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(user.followedByMe ? Color(.systemGray) : Theme.accent)
                        .disabled(isWorking)
                        Button {
                            showsDuel = true
                        } label: {
                            Text("Herausfordern").lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                    }
                    .controlSize(.large)
                }
                if let errorMessage {
                    Text(errorMessage).font(.footnote).foregroundStyle(.red)
                }
            }
            .card()

            VStack(alignment: .leading, spacing: 14) {
                Text("Erfolge").font(.headline)
                let definitions = user.achievements.compactMap { AchievementCatalog.definition(for: $0.key) }
                if definitions.isEmpty {
                    Text("Noch keine Plaketten.").foregroundStyle(.secondary)
                } else {
                    LazyVGrid(columns: columns, spacing: 16) {
                        ForEach(definitions) { definition in
                            VStack(spacing: 6) {
                                BadgeView(definition: definition, size: 64)
                                Text(definition.title)
                                    .font(.caption)
                                    .multilineTextAlignment(.center)
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
            }
            .card()
        }
        .padding(16)
    }

    private func stat(_ value: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.headline)
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    private func load() async {
        do {
            user = try await environment.api.user(id: userID)
            errorMessage = nil
        } catch {
            errorMessage = SocialError.message(for: error)
        }
    }

    private func toggleFollow(_ current: UserProfileDTO) async {
        isWorking = true
        defer { isWorking = false }
        do {
            let state = try await environment.api.setFollow(userID: current.id, following: !current.followedByMe)
            user?.followedByMe = state.followedByMe
            user?.followerCount = state.followerCount
            errorMessage = nil
            Haptics.tap()
            if state.followedByMe {
                await environment.push.activateAfterFollowing(profile: environment.store.profile())
            }
        } catch {
            errorMessage = SocialError.message(for: error)
        }
    }
}
