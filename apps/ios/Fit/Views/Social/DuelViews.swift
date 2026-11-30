import SwiftData
import SwiftUI
import UIKit

/// Texte rund um einen Wettkampf, an einer Stelle.
enum DuelText {
    static func score(_ value: Double, metric: ChallengeMetric?) -> String {
        metric == .trainingVolumeKg ? Format.kcal(value) : Format.count(value)
    }

    static func period(_ duel: DuelDTO) -> String {
        let style = Date.FormatStyle.dateTime.day().month(.abbreviated)
        return "\(Format.day(duel.startDate, style: style)) – \(Format.day(duel.endDate, style: style))"
    }

    /// Stand in einem Satz, z. B. «Mia führt» oder «Unentschieden».
    /// - Parameter personal: `true` spricht die eigene Seite mit «Du» an. Für
    ///   alles, was andere sehen (geteiltes Bild, Beitragstext), `false`.
    static func standing(_ duel: DuelDTO, personal: Bool = true) -> String {
        switch duel.state {
        case .pending:
            return personal && duel.isIncomingInvitation
                ? "\(duel.creator.user.displayName) fordert dich heraus"
                : "Wartet auf \(duel.opponent.user.displayName)"
        case .declined: return "Abgelehnt"
        case .cancelled: return "Zurückgezogen"
        case .active:
            guard let leader = duel.leader else { return "Gleichstand" }
            return personal && isMe(leader, in: duel) ? "Du führst" : "\(leader.user.displayName) führt"
        case .finished:
            if duel.isTie { return "Unentschieden" }
            guard let leader = duel.leader else { return "Beendet" }
            return personal && isMe(leader, in: duel) ? "Du hast gewonnen" : "\(leader.user.displayName) hat gewonnen"
        case nil: return "Beendet"
        }
    }

    private static func isMe(_ side: DuelSide, in duel: DuelDTO) -> Bool {
        duel.sides?.me.user.id == side.user.id
    }
}

/// Wettkampf als Karte: zwei Profilbilder, zwei Stände, wer vorne liegt.
/// Dient als Vorschau, als Story-Seite und als Bild zum Teilen.
struct DuelCardView: View {
    let duel: DuelDTO
    let appName: String
    /// `false` für das Bild, das andere sehen: Namen statt «Du».
    var personal = true

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [Color(red: 0.06, green: 0.1, blue: 0.22), Color(red: 0.2, green: 0.1, blue: 0.34)],
                startPoint: .top, endPoint: .bottom
            )
            VStack(spacing: 22) {
                VStack(spacing: 6) {
                    Text("WETTKAMPF")
                        .font(.system(size: 13, weight: .bold))
                        .tracking(2.5)
                        .opacity(0.8)
                    Text(duel.challengeMetric?.title ?? "Wettkampf")
                        .font(.system(size: 22, weight: .heavy, design: .rounded))
                        .multilineTextAlignment(.center)
                    Text(DuelText.period(duel))
                        .font(.system(size: 15))
                        .opacity(0.8)
                }
                HStack(alignment: .top, spacing: 10) {
                    side(duel.creator)
                    Text("VS")
                        .font(.system(size: 20, weight: .black, design: .rounded))
                        .opacity(0.7)
                        .padding(.top, 34)
                    side(duel.opponent)
                }
                Text(DuelText.standing(duel, personal: personal))
                    .font(.system(size: 19, weight: .bold, design: .rounded))
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 10)
                    .background(.white.opacity(0.14), in: Capsule())
                Text(appName)
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .opacity(0.8)
            }
            .foregroundStyle(.white)
            .padding(24)
        }
        .frame(width: 360, height: 450)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
    }

    private func side(_ side: DuelSide) -> some View {
        let leads = duel.leader?.user.id == side.user.id
        return VStack(spacing: 8) {
            ZStack(alignment: .topTrailing) {
                AvatarView(name: side.user.displayName, mediaID: side.user.avatarId, size: 88)
                    .overlay(Circle().strokeBorder(leads ? Color.yellow : .white.opacity(0.5), lineWidth: leads ? 4 : 2))
                if leads {
                    Image(systemName: duel.state == .finished ? "crown.fill" : "arrow.up.circle.fill")
                        .font(.system(size: 22))
                        .foregroundStyle(.yellow)
                        .background(Circle().fill(Color.black.opacity(0.55)).padding(-3))
                        .offset(x: 4, y: -4)
                }
            }
            Text(side.user.displayName)
                .font(.system(size: 16, weight: .semibold))
                .lineLimit(1)
            Text(DuelText.score(side.score, metric: duel.challengeMetric))
                .font(.system(size: 38, weight: .heavy, design: .rounded))
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            Text(duel.challengeMetric?.unit ?? "")
                .font(.system(size: 13))
                .opacity(0.8)
        }
        .frame(maxWidth: .infinity)
    }

    private var accessibilityText: String {
        let metric = duel.challengeMetric
        return "Wettkampf \(metric?.title ?? ""), \(DuelText.period(duel)). "
            + "\(duel.creator.user.displayName): \(DuelText.score(duel.creator.score, metric: metric)) \(metric?.unit ?? ""). "
            + "\(duel.opponent.user.displayName): \(DuelText.score(duel.opponent.score, metric: metric)) \(metric?.unit ?? ""). "
            + DuelText.standing(duel, personal: personal)
    }
}

/// Bereich «Wettkämpfe» in der Community.
struct DuelList: View {
    @Environment(AppEnvironment.self) private var environment
    let model: DuelsViewModel
    @State private var showsNew = false

    var body: some View {
        Group {
            switch model.phase {
            case .loading:
                ProgressView("Wettkämpfe werden geladen")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            case .failed(let message):
                ErrorStateView(message: message) {
                    Task { await model.load(environment: environment) }
                }
            case .loaded:
                if model.duels.isEmpty {
                    EmptyStateView(
                        systemImage: "flag.2.crossed",
                        title: "Noch kein Wettkampf",
                        message: "Fordere jemanden heraus, dem du folgst. Am Ende seht ihr, wer vorne liegt.",
                        actionTitle: "Wettkampf starten",
                        action: { showsNew = true }
                    )
                } else {
                    List {
                        section("Einladungen", model.invitations)
                        section("Laufend", model.running)
                        section("Beendet", model.finished)
                        Section {
                            Button {
                                showsNew = true
                            } label: {
                                Label("Wettkampf starten", systemImage: "plus")
                            }
                        }
                    }
                    .refreshable { await model.load(environment: environment) }
                }
            }
        }
        .task { await model.load(environment: environment) }
        .sheet(isPresented: $showsNew) {
            NewDuelView(opponent: nil, model: model)
        }
    }

    @ViewBuilder
    private func section(_ title: String, _ duels: [DuelDTO]) -> some View {
        if !duels.isEmpty {
            Section(title) {
                ForEach(duels) { duel in
                    NavigationLink {
                        DuelDetailView(duelID: duel.id, model: model)
                    } label: {
                        DuelRow(duel: duel)
                    }
                }
            }
        }
    }
}

struct DuelRow: View {
    let duel: DuelDTO

    var body: some View {
        HStack(spacing: 12) {
            StoryBubble(authors: [duel.creator.user, duel.opponent.user], seen: true, size: 40)
            VStack(alignment: .leading, spacing: 3) {
                Text(duel.challengeMetric?.title ?? "Wettkampf").font(.subheadline.weight(.semibold))
                Text(DuelText.standing(duel)).font(.footnote).foregroundStyle(.secondary)
                Text(DuelText.period(duel)).font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            if duel.state == .active || duel.state == .finished {
                Text(
                    "\(DuelText.score(duel.creator.score, metric: duel.challengeMetric)) : \(DuelText.score(duel.opponent.score, metric: duel.challengeMetric))"
                )
                .font(.headline.monospacedDigit())
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Jemanden herausfordern: Person, Kennzahl, Dauer.
struct NewDuelView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @Query private var profiles: [ProfileRecord]

    /// Vorgewählte Person (aus einem Profil) oder `nil` für die Auswahl.
    let opponent: PostAuthor?
    /// Liste, in der der neue Wettkampf erscheinen soll.
    var model: DuelsViewModel?

    @State private var own = DuelsViewModel()
    @State private var following: [UserSummary] = []
    @State private var selected: PostAuthor?
    @State private var metric: ChallengeMetric = .workouts
    @State private var days = 7
    @State private var loadError: String?
    @State private var hasLoaded = false

    private var active: DuelsViewModel { model ?? own }
    private var hasDisplayName: Bool { !(profiles.first?.displayName ?? "").isEmpty }
    private var target: PostAuthor? { opponent ?? selected }

    var body: some View {
        NavigationStack {
            Form {
                Section("Gegen wen") {
                    if let opponent {
                        personLabel(opponent)
                    } else if !hasLoaded {
                        ProgressView()
                    } else if following.isEmpty {
                        Text(loadError ?? "Du folgst noch niemandem. Suche zuerst unter «Personen finden» jemanden.")
                            .foregroundStyle(.secondary)
                    } else {
                        Picker("Person", selection: $selected) {
                            Text("Bitte wählen").tag(PostAuthor?.none)
                            ForEach(following) { user in
                                Text(user.displayName).tag(Optional(user.author))
                            }
                        }
                    }
                }
                Section {
                    Picker("Kennzahl", selection: $metric) {
                        ForEach(ChallengeMetric.allCases) { metric in
                            Text(metric.title).tag(metric)
                        }
                    }
                    Picker("Dauer", selection: $days) {
                        Text("Nur heute").tag(1)
                        Text("3 Tage").tag(3)
                        Text("7 Tage").tag(7)
                        Text("14 Tage").tag(14)
                        Text("30 Tage").tag(30)
                    }
                } header: {
                    Text("Worum es geht")
                } footer: {
                    Text("Der Wettkampf beginnt heute, sobald die andere Person annimmt. Gezählt wird, was ihr beide in der App erfasst. «Nur heute» passt, wenn ihr zusammen trainiert und euer Workout vergleichen wollt.")
                }
                if !hasDisplayName {
                    Section {
                        Label("Für einen Wettkampf brauchst du einen Anzeigenamen. Lege ihn im Profil fest.", systemImage: "person.crop.circle.badge.exclamationmark")
                            .foregroundStyle(.secondary)
                    }
                }
                if let message = active.errorMessage {
                    Section {
                        Label(message, systemImage: "exclamationmark.triangle").foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("Wettkampf starten")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Herausfordern") {
                        Task { await submit() }
                    }
                    .disabled(target == nil || !hasDisplayName || active.isWorking)
                }
            }
            .task {
                guard opponent == nil, !hasLoaded else { return }
                do {
                    following = try await environment.api.following()
                } catch {
                    loadError = SocialError.message(for: error)
                }
                hasLoaded = true
            }
        }
    }

    private func personLabel(_ person: PostAuthor) -> some View {
        HStack(spacing: 12) {
            AvatarView(name: person.displayName, mediaID: person.avatarId, size: 36)
            Text(person.displayName)
        }
    }

    private func submit() async {
        guard let target else { return }
        if await active.create(opponent: target.id, metric: metric, days: days, environment: environment) != nil {
            dismiss()
        }
    }
}

/// Ein Wettkampf im Detail: Stand, annehmen oder ablehnen, teilen, als Story posten.
struct DuelDetailView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    let duelID: UUID
    let model: DuelsViewModel

    @State private var rendered: UIImage?
    @State private var isPosting = false
    @State private var posted = false
    @State private var postError: String?
    @State private var showsCancelConfirmation = false

    private var duel: DuelDTO? { model.duels.first { $0.id == duelID } }

    var body: some View {
        ScrollView {
            if let duel {
                VStack(spacing: 18) {
                    DuelCardView(duel: duel, appName: environment.config.appName)
                        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                        .scaleEffect(0.9)
                        .frame(height: 450 * 0.9)
                    actions(duel)
                    if let message = model.errorMessage ?? postError {
                        Text(message).font(.footnote).foregroundStyle(.red)
                    }
                }
                .padding(16)
                .task(id: duel) { rendered = render(duel) }
            } else {
                EmptyStateView(
                    systemImage: "flag.2.crossed",
                    title: "Wettkampf nicht mehr vorhanden",
                    message: "Er wurde zurückgezogen oder abgelehnt."
                )
                .padding(.top, 60)
            }
        }
        .background(Theme.screenBackground)
        .navigationTitle("Wettkampf")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await model.load(environment: environment) }
        .confirmationDialog("Wettkampf zurückziehen?", isPresented: $showsCancelConfirmation, titleVisibility: .visible) {
            Button("Zurückziehen", role: .destructive) {
                Task {
                    if let duel { await model.cancel(duel, environment: environment) }
                    if model.errorMessage == nil { dismiss() }
                }
            }
            Button("Abbrechen", role: .cancel) {}
        }
    }

    @ViewBuilder
    private func actions(_ duel: DuelDTO) -> some View {
        VStack(spacing: 12) {
            if duel.isIncomingInvitation {
                Button {
                    Task { await model.respond(to: duel, accept: true, environment: environment) }
                } label: {
                    Label("Annehmen", systemImage: "checkmark").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                Button(role: .destructive) {
                    Task { await model.respond(to: duel, accept: false, environment: environment) }
                } label: {
                    Text("Ablehnen").frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
            } else if duel.state == .pending, duel.mine == "creator" {
                Button(role: .destructive) {
                    showsCancelConfirmation = true
                } label: {
                    Text("Herausforderung zurückziehen").frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
            }
            if duel.state == .active || duel.state == .finished {
                if let rendered {
                    ShareLink(
                        item: Image(uiImage: rendered),
                        preview: SharePreview("\(environment.config.appName): Wettkampf", image: Image(uiImage: rendered))
                    ) {
                        Label("Bild teilen", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                }
                if duel.sides != nil {
                    Button {
                        Task { await post(duel) }
                    } label: {
                        if isPosting {
                            ProgressView().frame(maxWidth: .infinity)
                        } else {
                            Label(posted ? "Als Story gepostet" : "Als Story posten", systemImage: posted ? "checkmark" : "person.2")
                                .frame(maxWidth: .infinity)
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(isPosting || posted)
                    Text("Posten beide ihren Stand, erscheint der Wettkampf mit beiden Profilbildern in den Stories.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
            }
        }
        .controlSize(.large)
        .disabled(model.isWorking)
    }

    private func render(_ duel: DuelDTO) -> UIImage? {
        let renderer = ImageRenderer(
            content: DuelCardView(duel: duel, appName: environment.config.appName, personal: false)
        )
        renderer.scale = 3
        return renderer.uiImage
    }

    private func post(_ duel: DuelDTO) async {
        postError = nil
        guard let image = rendered ?? render(duel) else {
            postError = "Das Bild konnte nicht erstellt werden."
            return
        }
        isPosting = true
        defer { isPosting = false }
        do {
            let data = try ImageStore.prepare(image)
            let mediaID = try await environment.images.upload(data, purpose: .post, api: environment.api)
            _ = try await environment.community.createPost(
                NewPost(
                    id: UUID(), kind: .duel, text: DuelText.standing(duel, personal: false), imageId: mediaID,
                    payload: [
                        "metric": .text(duel.metric),
                        "creatorScore": .number(duel.creator.score),
                        "opponentScore": .number(duel.opponent.score),
                    ],
                    challengeId: nil, duelId: duel.id
                )
            )
            posted = true
            Haptics.success()
        } catch {
            postError = SocialError.message(for: error)
        }
    }
}
