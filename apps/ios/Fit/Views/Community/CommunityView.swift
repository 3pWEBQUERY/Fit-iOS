import SwiftUI

/// Tab «Community»: Feed mit Beiträgen, Likes und Kommentaren, Challenges
/// und Wettkämpfe zu zweit.
struct CommunityView: View {
    private enum Mode: String, CaseIterable, Identifiable {
        case feed = "Feed"
        case challenges = "Challenges"
        case duels = "Wettkämpfe"
        var id: String { rawValue }
    }

    @Environment(AppEnvironment.self) private var environment
    @State private var model: CommunityViewModel?
    @State private var duels = DuelsViewModel()
    @State private var mode: Mode = .feed
    @State private var showsComposer = false
    @State private var showsPeople = false

    var body: some View {
        NavigationStack {
            Group {
                if let model {
                    content(model)
                } else {
                    ProgressView()
                }
            }
            .navigationTitle("Community")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        showsPeople = true
                    } label: {
                        Label("Personen finden", systemImage: "person.badge.plus")
                    }
                }
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        showsComposer = true
                    } label: {
                        Label("Erfolg teilen", systemImage: "square.and.pencil")
                    }
                }
            }
            .sheet(isPresented: $showsComposer) {
                ShareCardComposerView(initialKind: .macros) { post in
                    model?.insert(post)
                }
            }
            .sheet(isPresented: $showsPeople) {
                PeopleSearchView()
            }
        }
        .task {
            if model == nil {
                let created = CommunityViewModel(repository: environment.community)
                model = created
                await created.loadFeed()
                await created.loadChallenges()
            }
        }
    }

    @ViewBuilder
    private func content(_ model: CommunityViewModel) -> some View {
        VStack(spacing: 0) {
            Picker("Bereich", selection: $mode) {
                ForEach(Mode.allCases) { mode in
                    Text(mode.rawValue).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)

            switch mode {
            case .feed: FeedList(model: model, compose: { showsComposer = true })
            case .challenges: ChallengeList(model: model)
            case .duels: DuelList(model: duels)
            }
        }
        .background(Theme.screenBackground)
        .alert(
            "Hinweis",
            isPresented: Binding(get: { model.actionError != nil }, set: { if !$0 { model.actionError = nil } })
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.actionError ?? "")
        }
    }
}

private struct FeedList: View {
    let model: CommunityViewModel
    let compose: () -> Void
    @State private var reportTarget: ReportItem?

    var body: some View {
        Group {
            switch model.feedPhase {
            case .loading:
                ProgressView("Feed wird geladen")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            case .failed(let message):
                ErrorStateView(message: message) {
                    Task { await model.loadFeed() }
                }
            case .loaded:
                if model.posts.isEmpty {
                    EmptyStateView(
                        systemImage: "bubble.left.and.bubble.right",
                        title: "Noch keine Beiträge",
                        message: "Teile deinen ersten Erfolg mit der Community.",
                        actionTitle: "Erfolg teilen",
                        action: compose
                    )
                } else {
                    ScrollView {
                        LazyVStack(spacing: 14) {
                            ForEach(model.posts) { post in
                                PostCard(post: post, model: model, onReport: { reportTarget = $0 })
                                    .task { await model.loadMoreIfNeeded(current: post) }
                            }
                            if model.isLoadingMore {
                                ProgressView().padding()
                            }
                        }
                        .padding(16)
                    }
                    .refreshable { await model.loadFeed() }
                }
            }
        }
        .sheet(item: $reportTarget) { item in
            ReportSheet(item: item, model: model)
        }
    }
}

/// Was gemeldet wird.
struct ReportItem: Identifiable {
    let target: ReportTarget
    let id: UUID
    let title: String
}

struct PostCard: View {
    let post: PostDTO
    let model: CommunityViewModel
    let onReport: (ReportItem) -> Void
    @State private var showsDeleteConfirmation = false
    @State private var showsBlockConfirmation = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                NavigationLink {
                    UserProfileView(userID: post.author.id, fallbackName: post.author.displayName)
                } label: {
                    HStack(spacing: 10) {
                        AvatarView(name: post.author.displayName, mediaID: post.author.avatarId, size: 40)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(post.author.displayName).font(.headline)
                            Text(post.createdAt.formatted(.relative(presentation: .named)))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityHint("Profil öffnen")
                Spacer()
                Menu {
                    if post.mine {
                        Button("Beitrag löschen", systemImage: "trash", role: .destructive) {
                            showsDeleteConfirmation = true
                        }
                    } else {
                        Button("Beitrag melden", systemImage: "flag") {
                            onReport(ReportItem(target: .post, id: post.id, title: "Beitrag melden"))
                        }
                        Button("Konto melden", systemImage: "person.crop.circle.badge.exclamationmark") {
                            onReport(ReportItem(target: .user, id: post.author.id, title: "Konto melden"))
                        }
                        Button("\(post.author.displayName) blockieren", systemImage: "hand.raised", role: .destructive) {
                            showsBlockConfirmation = true
                        }
                    }
                } label: {
                    Label("Mehr", systemImage: "ellipsis")
                        .labelStyle(.iconOnly)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
            }

            if let text = post.text, !text.isEmpty {
                Text(text)
            }
            if let imageID = post.imageId {
                MediaImage(mediaID: imageID, accessibilityText: "Bild von \(post.author.displayName)")
                    .aspectRatio(1, contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            }

            HStack(spacing: 18) {
                Button {
                    Task { await model.toggleLike(post) }
                } label: {
                    Label("\(post.likeCount)", systemImage: post.likedByMe ? "heart.fill" : "heart")
                        .foregroundStyle(post.likedByMe ? Theme.fat : Color.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(post.likedByMe ? "Gefällt mir entfernen" : "Gefällt mir")
                .accessibilityValue("\(post.likeCount) Likes")

                NavigationLink {
                    PostDetailView(post: post, model: model)
                } label: {
                    Label("\(post.commentCount)", systemImage: "bubble.left")
                        .foregroundStyle(.secondary)
                }
                .accessibilityLabel("Kommentare")
                .accessibilityValue("\(post.commentCount)")
                Spacer()
            }
            .font(.subheadline)
        }
        .card()
        .confirmationDialog("Beitrag löschen?", isPresented: $showsDeleteConfirmation, titleVisibility: .visible) {
            Button("Löschen", role: .destructive) {
                Task { await model.delete(post) }
            }
            Button("Abbrechen", role: .cancel) {}
        }
        .confirmationDialog(
            "\(post.author.displayName) blockieren?",
            isPresented: $showsBlockConfirmation,
            titleVisibility: .visible
        ) {
            Button("Blockieren", role: .destructive) {
                Task { await model.block(userID: post.author.id) }
            }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text("Ihr seht gegenseitig keine Beiträge und Kommentare mehr. Du kannst das im Profil rückgängig machen.")
        }
    }
}

/// Beitrag mit Kommentaren.
struct PostDetailView: View {
    let post: PostDTO
    let model: CommunityViewModel
    @State private var comments: [CommentDTO] = []
    @State private var phase: CommunityViewModel.Phase = .loading
    @State private var draft = ""
    @State private var isSending = false
    @State private var reportTarget: ReportItem?

    private var trimmedDraft: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(post.author.displayName).font(.headline)
                    if let text = post.text, !text.isEmpty { Text(text) }
                    if let imageID = post.imageId {
                        MediaImage(mediaID: imageID, accessibilityText: "Bild von \(post.author.displayName)")
                            .aspectRatio(1, contentMode: .fit)
                            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }
                }
            }

            Section("Kommentare") {
                switch phase {
                case .loading:
                    ProgressView("Kommentare werden geladen")
                case .failed(let message):
                    ErrorStateView(message: message) { Task { await load() } }
                case .loaded:
                    if comments.isEmpty {
                        Text("Noch keine Kommentare. Schreib den ersten.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(comments) { comment in
                        VStack(alignment: .leading, spacing: 3) {
                            HStack {
                                Text(comment.author.displayName).font(.subheadline.weight(.semibold))
                                Spacer()
                                Text(comment.createdAt.formatted(.relative(presentation: .named)))
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Text(comment.text)
                        }
                        .swipeActions(edge: .trailing) {
                            if comment.mine {
                                Button("Löschen", systemImage: "trash", role: .destructive) {
                                    Task { await delete(comment) }
                                }
                            } else {
                                Button("Melden", systemImage: "flag") {
                                    reportTarget = ReportItem(target: .comment, id: comment.id, title: "Kommentar melden")
                                }
                                .tint(.orange)
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Beitrag")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            HStack(spacing: 10) {
                TextField("Kommentar schreiben", text: $draft, axis: .vertical)
                    .lineLimit(1...4)
                    .textFieldStyle(.roundedBorder)
                Button {
                    Task { await send() }
                } label: {
                    if isSending {
                        ProgressView()
                    } else {
                        Label("Senden", systemImage: "arrow.up.circle.fill").labelStyle(.iconOnly).font(.title2)
                    }
                }
                .disabled(trimmedDraft.isEmpty || isSending)
            }
            .padding(12)
            .background(.bar)
        }
        .task { await load() }
        .sheet(item: $reportTarget) { item in
            ReportSheet(item: item, model: model)
        }
    }

    private func load() async {
        do {
            comments = try await model.comments(postID: post.id)
            phase = .loaded
        } catch {
            phase = .failed(CommunityViewModel.message(for: error))
        }
    }

    private func send() async {
        let text = String(trimmedDraft.prefix(500))
        guard !text.isEmpty else { return }
        isSending = true
        defer { isSending = false }
        do {
            comments = try await model.addComment(postID: post.id, text: text)
            model.commentCountChanged(postID: post.id, count: comments.count)
            draft = ""
        } catch {
            model.actionError = CommunityViewModel.message(for: error)
        }
    }

    private func delete(_ comment: CommentDTO) async {
        do {
            try await model.deleteComment(id: comment.id)
            comments.removeAll { $0.id == comment.id }
            model.commentCountChanged(postID: post.id, count: comments.count)
        } catch {
            model.actionError = CommunityViewModel.message(for: error)
        }
    }
}

/// Melden eines Beitrags, Kommentars oder Kontos.
struct ReportSheet: View {
    @Environment(\.dismiss) private var dismiss
    let item: ReportItem
    let model: CommunityViewModel
    @State private var reason: ReportReason = .inappropriate
    @State private var details = ""
    @State private var isSending = false
    @State private var sent = false
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            Form {
                if let errorMessage {
                    Section {
                        Label(errorMessage, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.red)
                    }
                }
                if sent {
                    Section {
                        Label("Danke. Die Meldung ist bei der Moderation eingegangen.", systemImage: "checkmark.circle.fill")
                    }
                } else {
                    Section("Grund") {
                        Picker("Grund", selection: $reason) {
                            ForEach(ReportReason.allCases) { reason in
                                Text(reason.title).tag(reason)
                            }
                        }
                        .pickerStyle(.inline)
                        .labelsHidden()
                    }
                    Section("Details (optional)") {
                        TextField("Was ist das Problem?", text: $details, axis: .vertical)
                            .lineLimit(3...6)
                    }
                }
            }
            .navigationTitle(item.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(sent ? "Fertig" : "Abbrechen") { dismiss() }
                }
                if !sent {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Melden") {
                            Task {
                                isSending = true
                                errorMessage = nil
                                sent = await model.report(target: item.target, id: item.id, reason: reason, details: details)
                                if !sent {
                                    // Der Fehler gehört in dieses Blatt, nicht in den Hinweis darunter.
                                    errorMessage = model.actionError ?? "Die Meldung konnte nicht gesendet werden."
                                    model.actionError = nil
                                }
                                isSending = false
                            }
                        }
                        .disabled(isSending)
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

private struct ChallengeList: View {
    let model: CommunityViewModel

    var body: some View {
        Group {
            switch model.challengePhase {
            case .loading:
                ProgressView("Challenges werden geladen")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            case .failed(let message):
                ErrorStateView(message: message) {
                    Task { await model.loadChallenges() }
                }
            case .loaded:
                if model.challenges.isEmpty {
                    EmptyStateView(
                        systemImage: "trophy",
                        title: "Gerade keine Challenge",
                        message: "Sobald eine neue Challenge startet, erscheint sie hier."
                    )
                } else {
                    ScrollView {
                        LazyVStack(spacing: 14) {
                            ForEach(model.challenges) { challenge in
                                NavigationLink {
                                    ChallengeDetailView(challenge: challenge, model: model)
                                } label: {
                                    ChallengeCard(challenge: challenge)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(16)
                    }
                    .refreshable { await model.loadChallenges() }
                }
            }
        }
    }
}

private struct ChallengeCard: View {
    let challenge: ChallengeDTO

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(challenge.title).font(.headline)
                Spacer()
                if challenge.completed {
                    Label("Geschafft", systemImage: "checkmark.seal.fill")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.green)
                }
            }
            Text(challenge.description)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .lineLimit(3)
            if challenge.joined {
                ChallengeProgress(challenge: challenge)
            }
            Text("\(Format.day(challenge.startDate, style: .dateTime.day().month())) bis \(Format.day(challenge.endDate, style: .dateTime.day().month())) · \(challenge.participantCount) dabei")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .card()
        .accessibilityElement(children: .combine)
    }
}

private struct ChallengeProgress: View {
    let challenge: ChallengeDTO

    private var unit: String { ChallengeMetric(rawValue: challenge.metric)?.unit ?? "" }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ProgressView(value: min(1, Double(challenge.progress) / Double(max(1, challenge.target))))
            Text("\(challenge.progress) von \(challenge.target) \(unit)")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Fortschritt")
        .accessibilityValue("\(challenge.progress) von \(challenge.target) \(unit)")
    }
}

/// Challenge mit Rangliste und Teilnahme.
struct ChallengeDetailView: View {
    @State private var challenge: ChallengeDTO
    let model: CommunityViewModel
    @State private var isWorking = false

    init(challenge: ChallengeDTO, model: CommunityViewModel) {
        _challenge = State(initialValue: challenge)
        self.model = model
    }

    private var unit: String { ChallengeMetric(rawValue: challenge.metric)?.unit ?? "" }

    var body: some View {
        List {
            Section {
                Text(challenge.description)
                LabeledContent("Ziel", value: "\(challenge.target) \(unit)")
                LabeledContent(
                    "Zeitraum",
                    value: "\(Format.day(challenge.startDate, style: .dateTime.day().month())) bis \(Format.day(challenge.endDate, style: .dateTime.day().month().year()))"
                )
                LabeledContent("Teilnehmende", value: "\(challenge.participantCount)")
            }

            Section {
                if challenge.joined {
                    ChallengeProgress(challenge: challenge)
                    Button("Teilnahme beenden", role: .destructive) {
                        Task { await setJoined(false) }
                    }
                    .disabled(isWorking)
                } else {
                    Button("Mitmachen") {
                        Task { await setJoined(true) }
                    }
                    .disabled(isWorking)
                }
            } footer: {
                Text("Der Fortschritt wird aus deinen erfassten Einträgen berechnet. In der Rangliste erscheinen dein Anzeigename und dein Fortschritt.")
            }

            if let leaderboard = challenge.leaderboard, !leaderboard.isEmpty {
                Section("Rangliste") {
                    ForEach(Array(leaderboard.enumerated()), id: \.element.id) { index, entry in
                        HStack {
                            Text("\(index + 1).")
                                .monospacedDigit()
                                .foregroundStyle(.secondary)
                                .frame(width: 30, alignment: .leading)
                            Text(entry.me ? "\(entry.displayName) (du)" : entry.displayName)
                                .fontWeight(entry.me ? .semibold : .regular)
                            Spacer()
                            Text("\(entry.progress) \(unit)").monospacedDigit()
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            }
        }
        .navigationTitle(challenge.title)
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if let detailed = try? await model.loadChallenge(id: challenge.id) {
                challenge = detailed
            }
        }
    }

    private func setJoined(_ joined: Bool) async {
        isWorking = true
        defer { isWorking = false }
        if let updated = await model.setParticipation(challenge, joined: joined) {
            challenge = updated
        }
    }
}
