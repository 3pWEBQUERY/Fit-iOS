import SwiftData
import SwiftUI
import UIKit

extension AchievementDefinition.Tier {
    var title: String {
        switch self {
        case .bronze: return "Bronze"
        case .silver: return "Silber"
        case .gold: return "Gold"
        }
    }

    /// Verlauf der Plakette (hell nach dunkel).
    var colors: [Color] {
        switch self {
        case .bronze: return [Color(red: 0.86, green: 0.56, blue: 0.3), Color(red: 0.55, green: 0.3, blue: 0.1)]
        case .silver: return [Color(red: 0.8, green: 0.83, blue: 0.88), Color(red: 0.45, green: 0.5, blue: 0.57)]
        case .gold: return [Color(red: 0.99, green: 0.82, blue: 0.33), Color(red: 0.76, green: 0.52, blue: 0.04)]
        }
    }
}

/// Plakette eines Erfolgs. Nicht verdiente Plaketten sind grau.
struct BadgeView: View {
    let definition: AchievementDefinition
    var earned = true
    var size: CGFloat = 96

    var body: some View {
        let colors = earned ? definition.tier.colors : [Color(.systemGray4), Color(.systemGray3)]
        ZStack {
            Circle()
                .fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
            Circle()
                .strokeBorder(.white.opacity(earned ? 0.55 : 0.3), lineWidth: size * 0.035)
                .padding(size * 0.07)
            Image(systemName: earned ? definition.systemImage : "lock.fill")
                .font(.system(size: size * 0.36, weight: .semibold))
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(earned ? 0.25 : 0), radius: 2, y: 1)
        }
        .frame(width: size, height: size)
        .shadow(color: .black.opacity(earned ? 0.25 : 0), radius: size * 0.06, y: size * 0.03)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(definition.title), \(definition.tier.title)\(earned ? "" : ", noch nicht verdient")")
    }
}

/// Konfetti, das von oben fällt. Läuft einmal und endet von selbst.
struct ConfettiView: View {
    private struct Piece {
        let x: Double
        let delay: Double
        let speed: Double
        let sway: Double
        let phase: Double
        let size: Double
        let aspect: Double
        let spin: Double
        let color: Int
    }

    static let duration = 3.4

    private let pieces: [Piece]
    private let colors: [Color] = [
        Color("PetalWater"), Color("PetalSteps"), Color("PetalTraining"), Color("PetalEnergy"),
        Color("PetalSleep"), Color("PetalCalories"), Color("PetalProtein"),
    ]
    @State private var start = Date()

    init(count: Int = 110) {
        pieces = (0..<count).map { index in
            Piece(
                x: .random(in: 0...1), delay: .random(in: 0...0.9), speed: .random(in: 0.22...0.5),
                sway: .random(in: 2...5), phase: .random(in: 0...(2 * .pi)), size: .random(in: 6...11),
                aspect: .random(in: 0.5...1.6), spin: .random(in: -6...6), color: index % 7
            )
        }
    }

    var body: some View {
        TimelineView(.animation) { timeline in
            Canvas { context, size in
                let elapsed = timeline.date.timeIntervalSince(start)
                for piece in pieces {
                    let local = elapsed - piece.delay
                    guard local > 0, local < Self.duration else { continue }
                    let y = -20 + (piece.speed * local + 0.12 * local * local) * size.height
                    guard y < size.height + 20 else { continue }
                    let x = piece.x * size.width + sin(local * piece.sway + piece.phase) * 22
                    var layer = context
                    layer.translateBy(x: x, y: y)
                    layer.rotate(by: .radians(local * piece.spin + piece.phase))
                    layer.opacity = min(1, max(0, (Self.duration - local) / 0.7))
                    let rect = CGRect(
                        x: -piece.size / 2, y: -piece.size * piece.aspect / 2,
                        width: piece.size, height: piece.size * piece.aspect
                    )
                    layer.fill(Path(roundedRect: rect, cornerRadius: 1.5), with: .color(colors[piece.color]))
                }
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// Feier über dem ganzen Bildschirm, wenn ein Erfolg freigeschaltet wird.
struct CelebrationOverlay: View {
    let definition: AchievementDefinition
    let onShare: () -> Void
    let onDismiss: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var appeared = false
    @State private var showsConfetti = true

    var body: some View {
        ZStack {
            Color.black.opacity(0.6)
                .ignoresSafeArea()
                .onTapGesture(perform: onDismiss)

            VStack(spacing: 18) {
                Text("ERFOLG GESCHAFFT")
                    .font(.caption.weight(.bold))
                    .tracking(2)
                    .foregroundStyle(.secondary)
                BadgeView(definition: definition, size: 132)
                    .scaleEffect(appeared || reduceMotion ? 1 : 0.4)
                    .rotationEffect(.degrees(appeared || reduceMotion ? 0 : -25))
                VStack(spacing: 6) {
                    Text(definition.title)
                        .font(.title.weight(.bold))
                        .multilineTextAlignment(.center)
                    Text(definition.detail)
                        .font(.body)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                VStack(spacing: 10) {
                    Button(action: onShare) {
                        Label("Teilen", systemImage: "square.and.arrow.up")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    Button("Weiter", action: onDismiss)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .padding(.top, 4)
            }
            .padding(24)
            .frame(maxWidth: 340)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .padding(24)
            .accessibilityElement(children: .contain)
            .accessibilityAddTraits(.isModal)

            if showsConfetti, !reduceMotion {
                ConfettiView()
                    .ignoresSafeArea()
            }
        }
        .onAppear {
            Haptics.success()
            UIAccessibility.post(
                notification: .announcement,
                argument: "Erfolg geschafft: \(definition.title). \(definition.detail)"
            )
        }
        .task(id: definition.key) {
            appeared = false
            showsConfetti = true
            withAnimation(reduceMotion ? nil : .spring(duration: 0.6, bounce: 0.45)) { appeared = true }
            try? await Task.sleep(for: .seconds(ConfettiView.duration + 1))
            showsConfetti = false
        }
    }
}

/// Karte zum Teilen einer Plakette (wird als Bild gerendert).
struct BadgeCardView: View {
    let definition: AchievementDefinition
    let appName: String

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [Color(red: 0.1, green: 0.08, blue: 0.2), Color(red: 0.28, green: 0.12, blue: 0.36)],
                startPoint: .top, endPoint: .bottom
            )
            RadialGradient(colors: [.white.opacity(0.16), .clear], center: .center, startRadius: 10, endRadius: 260)
            VStack(spacing: 20) {
                Text("ERFOLG GESCHAFFT")
                    .font(.system(size: 13, weight: .bold))
                    .tracking(2.5)
                    .opacity(0.8)
                BadgeView(definition: definition, size: 170)
                VStack(spacing: 8) {
                    Text(definition.title)
                        .font(.system(size: 32, weight: .heavy, design: .rounded))
                        .multilineTextAlignment(.center)
                    Text(definition.detail)
                        .font(.system(size: 17))
                        .opacity(0.85)
                        .multilineTextAlignment(.center)
                }
                Text(appName)
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .opacity(0.8)
                    .padding(.top, 8)
            }
            .foregroundStyle(.white)
            .padding(28)
        }
        .frame(width: 360, height: 450)
    }
}

/// Plakette als Bild teilen oder in der Community posten.
struct AchievementShareView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @Query private var profiles: [ProfileRecord]
    let definition: AchievementDefinition

    @State private var rendered: UIImage?
    @State private var isPosting = false
    @State private var posted = false
    @State private var errorMessage: String?

    private var hasDisplayName: Bool { !(profiles.first?.displayName ?? "").isEmpty }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    BadgeCardView(definition: definition, appName: environment.config.appName)
                        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                        .scaleEffect(0.82)
                        .frame(height: 450 * 0.82)

                    if let rendered {
                        ShareLink(
                            item: Image(uiImage: rendered),
                            preview: SharePreview("\(environment.config.appName): \(definition.title)", image: Image(uiImage: rendered))
                        ) {
                            Label("Bild teilen", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.large)
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        Button {
                            Task { await post() }
                        } label: {
                            if isPosting {
                                ProgressView().frame(maxWidth: .infinity)
                            } else {
                                Label(posted ? "In der Community geteilt" : "In der Community posten", systemImage: posted ? "checkmark" : "person.2")
                                    .frame(maxWidth: .infinity)
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.large)
                        .disabled(isPosting || posted || !hasDisplayName)
                        if !hasDisplayName {
                            Text("Zum Posten brauchst du einen Anzeigenamen. Lege ihn im Profil fest.")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                        if let errorMessage {
                            Text(errorMessage).font(.footnote).foregroundStyle(.red)
                        }
                    }
                }
                .padding(16)
            }
            .background(Theme.screenBackground)
            .navigationTitle("Erfolg teilen")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Schliessen") { dismiss() }
                }
            }
            .task(id: definition.key) { rendered = render() }
        }
    }

    private func render() -> UIImage? {
        let renderer = ImageRenderer(content: BadgeCardView(definition: definition, appName: environment.config.appName))
        renderer.scale = 3
        return renderer.uiImage
    }

    private func post() async {
        errorMessage = nil
        guard let image = rendered ?? render() else {
            errorMessage = "Das Bild konnte nicht erstellt werden."
            return
        }
        isPosting = true
        defer { isPosting = false }
        do {
            let data = try ImageStore.prepare(image)
            let mediaID = try await environment.images.upload(data, purpose: .post, api: environment.api)
            _ = try await environment.community.createPost(
                NewPost(
                    id: UUID(), kind: .achievement, text: nil, imageId: mediaID,
                    payload: ["key": .text(definition.key), "title": .text(definition.title)],
                    challengeId: nil
                )
            )
            posted = true
            Haptics.success()
        } catch {
            errorMessage = CommunityViewModel.message(for: error)
        }
    }
}

/// Alle Plaketten: verdiente mit Datum, die übrigen als Ausblick.
struct AchievementsView: View {
    @Query(sort: \AchievementRecord.unlockedAt) private var records: [AchievementRecord]
    @State private var shared: AchievementDefinition?

    private let columns = [GridItem(.adaptive(minimum: 104), spacing: 14)]

    var body: some View {
        let unlocked = Dictionary(
            records.filter { !$0.revoked }.map { ($0.key, $0.unlockedAt) }, uniquingKeysWith: { first, _ in first }
        )
        ScrollView {
            LazyVGrid(columns: columns, spacing: 22) {
                ForEach(AchievementCatalog.all) { definition in
                    let date = unlocked[definition.key]
                    Button {
                        if date != nil { shared = definition }
                    } label: {
                        VStack(spacing: 8) {
                            BadgeView(definition: definition, earned: date != nil, size: 84)
                            Text(definition.title)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.primary)
                                .multilineTextAlignment(.center)
                            Text(date.map { $0.formatted(date: .abbreviated, time: .omitted) } ?? definition.detail)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .multilineTextAlignment(.center)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .combine)
                    .accessibilityHint(date != nil ? "Zum Teilen antippen" : "")
                }
            }
            .padding(16)
        }
        .background(Theme.screenBackground)
        .navigationTitle("Erfolge")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $shared) { definition in
            AchievementShareView(definition: definition)
        }
    }
}
