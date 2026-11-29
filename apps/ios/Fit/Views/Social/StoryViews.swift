import SwiftUI

/// Story-Leiste oben auf «Heute»: eigener Erfolg, Stories der Community,
/// Personen finden.
struct StoryRail: View {
    @Environment(AppEnvironment.self) private var environment
    let model: StoriesViewModel
    let onCompose: () -> Void

    @State private var viewed: StorySelection?
    @State private var showsPeople = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Stories").font(.headline)
                Spacer()
                Button {
                    showsPeople = true
                } label: {
                    Label("Personen finden", systemImage: "person.badge.plus")
                        .labelStyle(.iconOnly)
                        .frame(width: 44, height: 36)
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 14) {
                    Button(action: onCompose) {
                        VStack(spacing: 6) {
                            ZStack {
                                Circle()
                                    .strokeBorder(style: StrokeStyle(lineWidth: 2, dash: [5, 4]))
                                    .foregroundStyle(.secondary)
                                Image(systemName: "plus")
                                    .font(.title2.weight(.semibold))
                                    .foregroundStyle(Theme.accent)
                            }
                            .frame(width: 71, height: 71)
                            caption("Teilen")
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Eigenen Erfolg teilen")

                    ForEach(Array(model.groups.enumerated()), id: \.element.id) { index, group in
                        Button {
                            viewed = StorySelection(index: index)
                        } label: {
                            VStack(spacing: 6) {
                                StoryBubble(authors: group.authors, seen: group.seen)
                                caption(group.title)
                            }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(
                            "\(group.duel == nil ? "Story" : "Wettkampf") von \(group.title)\(group.seen ? ", gesehen" : ", neu")"
                        )
                    }
                }
                .padding(.vertical, 2)
            }
            if model.hasLoaded, model.groups.isEmpty {
                Text("Noch keine Stories. Folge anderen oder teile deinen ersten Erfolg.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .card()
        .fullScreenCover(item: $viewed) { selection in
            StoryViewer(groups: model.groups, startIndex: selection.index) { group in
                model.markSeen(group, environment: environment)
            }
        }
        .sheet(isPresented: $showsPeople, onDismiss: { Task { await model.load(environment: environment) } }) {
            PeopleSearchView()
        }
    }

    private func caption(_ text: String) -> some View {
        Text(text)
            .font(.caption)
            .foregroundStyle(.primary)
            .lineLimit(1)
            .frame(maxWidth: 84)
    }
}

struct StorySelection: Identifiable {
    let index: Int
    var id: Int { index }
}

/// Story-Ansicht über den ganzen Bildschirm. Tippen rechts: weiter, links:
/// zurück. Nach der letzten Story einer Gruppe folgt die nächste Gruppe.
struct StoryViewer: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    let groups: [StoryGroup]
    let onSeen: (StoryGroup) -> Void

    @State private var groupIndex: Int
    @State private var pageIndex = 0
    @State private var likes: [UUID: LikeState] = [:]
    @State private var profile: PostAuthor?

    init(groups: [StoryGroup], startIndex: Int, onSeen: @escaping (StoryGroup) -> Void) {
        self.groups = groups
        self.onSeen = onSeen
        _groupIndex = State(initialValue: min(max(startIndex, 0), max(groups.count - 1, 0)))
    }

    private var group: StoryGroup? { groups.indices.contains(groupIndex) ? groups[groupIndex] : nil }

    /// Seiten einer Gruppe: bei einem Wettkampf zuerst der Vergleich, dann die Beiträge.
    private var pageCount: Int {
        guard let group else { return 0 }
        return group.items.count + (group.duel == nil ? 0 : 1)
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let group {
                page(for: group)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
                    .overlay {
                        HStack(spacing: 0) {
                            Color.clear.contentShape(Rectangle()).onTapGesture { step(-1) }
                                .accessibilityLabel("Zurück").accessibilityAddTraits(.isButton)
                            Color.clear.contentShape(Rectangle()).onTapGesture { step(1) }
                                .accessibilityLabel("Weiter").accessibilityAddTraits(.isButton)
                        }
                    }
                VStack(spacing: 12) {
                    header(group)
                    Spacer()
                    footer(group)
                }
                .padding(16)
            }
        }
        .environment(\.colorScheme, .dark)
        .onAppear { if let group { onSeen(group) } }
        .onChange(of: groupIndex) { _, _ in
            if let group { onSeen(group) }
        }
        .sheet(item: $profile) { author in
            NavigationStack { UserProfileView(userID: author.id, fallbackName: author.displayName) }
        }
    }

    // MARK: - Aufbau

    private func header(_ group: StoryGroup) -> some View {
        VStack(spacing: 10) {
            HStack(spacing: 4) {
                ForEach(0..<max(pageCount, 1), id: \.self) { index in
                    Capsule()
                        .fill(.white.opacity(index <= pageIndex ? 0.95 : 0.35))
                        .frame(height: 3)
                }
            }
            .accessibilityHidden(true)
            HStack(spacing: 10) {
                Button {
                    profile = group.authors.first
                } label: {
                    HStack(spacing: 10) {
                        StoryBubble(authors: group.authors, seen: true, size: 34)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(group.title).font(.subheadline.weight(.semibold))
                            Text(group.latestAt.formatted(.relative(presentation: .named)))
                                .font(.caption)
                                .opacity(0.75)
                        }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityHint("Profil öffnen")
                Spacer()
                Button {
                    dismiss()
                } label: {
                    Image(systemName: "xmark")
                        .font(.headline)
                        .frame(width: 44, height: 44)
                }
                .accessibilityLabel("Schliessen")
            }
            .foregroundStyle(.white)
        }
    }

    @ViewBuilder
    private func page(for group: StoryGroup) -> some View {
        if let duel = group.duel, pageIndex == 0 {
            DuelCardView(duel: duel, appName: environment.config.appName)
                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                .padding(.horizontal, 16)
        } else if let post = currentPost(in: group) {
            StoryPostView(post: post, appName: environment.config.appName)
        }
    }

    private func currentPost(in group: StoryGroup) -> PostDTO? {
        let index = pageIndex - (group.duel == nil ? 0 : 1)
        return group.items.indices.contains(index) ? group.items[index] : nil
    }

    @ViewBuilder
    private func footer(_ group: StoryGroup) -> some View {
        if let post = currentPost(in: group) {
            let state = likes[post.id] ?? LikeState(likedByMe: post.likedByMe, likeCount: post.likeCount)
            HStack(alignment: .bottom, spacing: 12) {
                if let text = post.text, !text.isEmpty {
                    Text(text)
                        .font(.body)
                        .foregroundStyle(.white)
                        .lineLimit(4)
                        .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    Spacer()
                }
                Button {
                    Task { await toggleLike(post, current: state) }
                } label: {
                    Label("\(state.likeCount)", systemImage: state.likedByMe ? "heart.fill" : "heart")
                        .font(.headline)
                        .foregroundStyle(state.likedByMe ? Color.pink : .white)
                        .padding(.horizontal, 14)
                        .frame(minHeight: 44)
                        .background(.white.opacity(0.16), in: Capsule())
                }
                .accessibilityLabel(state.likedByMe ? "Gefällt mir entfernen" : "Gefällt mir")
                .accessibilityValue("\(state.likeCount)")
            }
        }
    }

    // MARK: - Bedienung

    private func step(_ delta: Int) {
        let next = pageIndex + delta
        if next >= pageCount {
            if groupIndex + 1 < groups.count {
                groupIndex += 1
                pageIndex = 0
            } else {
                dismiss()
            }
        } else if next < 0 {
            if groupIndex > 0 {
                groupIndex -= 1
                pageIndex = 0
            }
        } else {
            pageIndex = next
        }
    }

    private func toggleLike(_ post: PostDTO, current: LikeState) async {
        if let state = try? await environment.api.setLike(postID: post.id, liked: !current.likedByMe) {
            likes[post.id] = state
            Haptics.tap()
        }
    }
}

/// Ein Beitrag als Story: das geteilte Bild, sonst eine Karte aus dem Inhalt.
struct StoryPostView: View {
    let post: PostDTO
    let appName: String

    var body: some View {
        if post.imageId != nil {
            MediaImage(
                mediaID: post.imageId,
                accessibilityText: "Geteilter Erfolg von \(post.author.displayName)",
                contentMode: .fit
            )
            .padding(.horizontal, 16)
            .padding(.vertical, 90)
        } else if post.kind == PostKind.achievement.rawValue,
                  case .text(let key)? = post.payload?["key"],
                  let definition = AchievementCatalog.definition(for: key) {
            BadgeCardView(definition: definition, appName: appName)
                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        } else {
            Text(post.text ?? "")
                .font(.title2.weight(.semibold))
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .padding(32)
        }
    }
}
