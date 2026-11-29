import SwiftData
import SwiftUI

/// Entscheidet zwischen Startseite, Einrichten und der eigentlichen App und
/// stösst den Abgleich bei Start und Rückkehr in den Vordergrund an.
struct RootView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.scenePhase) private var scenePhase
    @Query private var profiles: [ProfileRecord]
    /// «Ohne Konto ausprobieren» wurde gewählt; gilt bis zum Ende des Einrichtens.
    @State private var startsWithoutAccount = false

    private var isSignedIn: Bool { profiles.first?.isRegistered ?? false }

    var body: some View {
        Group {
            if let profile = profiles.first, profile.onboardingCompletedAt != nil {
                MainTabView()
            } else if isSignedIn || startsWithoutAccount {
                OnboardingView(onBack: leaveOnboarding)
            } else {
                WelcomeView { startsWithoutAccount = true }
            }
        }
        .animation(.default, value: isSignedIn)
        .animation(.default, value: startsWithoutAccount)
        .task {
            await environment.becameActive()
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await environment.becameActive() }
            }
        }
        .alert(
            "Konto nicht mehr verfügbar",
            isPresented: Binding(
                get: { environment.sync.accountEndedNotice },
                set: { shown in
                    if !shown { environment.sync.acknowledgeAccountEnded() }
                }
            )
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Dein bisheriges Konto wurde gelöscht oder ist auf diesem Gerät nicht mehr angemeldet. Die Daten auf diesem Gerät wurden entfernt. Hast du dein Konto mit deiner Apple-ID gesichert, kannst du es nach dem Einrichten im Profil wiederherstellen.")
        }
    }
}

extension RootView {
    /// Zurück zur Startseite. Ein angemeldetes Konto wird dabei abgemeldet.
    private func leaveOnboarding() {
        startsWithoutAccount = false
        if isSignedIn {
            Task { await environment.sync.signOut() }
        }
    }
}

struct MainTabView: View {
    @Environment(AppEnvironment.self) private var environment
    @State private var sharedAchievement: AchievementDefinition?

    var body: some View {
        tabs
            .overlay {
                if let current = environment.achievements.current {
                    CelebrationOverlay(
                        definition: current,
                        onShare: {
                            sharedAchievement = current
                            environment.achievements.dismissCurrent()
                        },
                        onDismiss: { environment.achievements.dismissCurrent() }
                    )
                    .transition(.opacity)
                }
            }
            .animation(.default, value: environment.achievements.current)
            .sheet(item: $sharedAchievement) { definition in
                AchievementShareView(definition: definition)
            }
    }

    private var tabs: some View {
        TabView {
            TodayView()
                .tabItem { Label("Heute", systemImage: "circle.circle") }
            FoodDiaryView()
                .tabItem { Label("Essen", systemImage: "fork.knife") }
            TrainingView()
                .tabItem { Label("Training", systemImage: "dumbbell") }
            ProgressScreen()
                .tabItem { Label("Fortschritt", systemImage: "chart.xyaxis.line") }
            CommunityView()
                .tabItem { Label("Community", systemImage: "person.2") }
        }
    }
}
