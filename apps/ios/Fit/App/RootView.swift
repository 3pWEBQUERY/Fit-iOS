import SwiftData
import SwiftUI

/// Entscheidet zwischen Onboarding und der eigentlichen App und stösst den
/// Abgleich bei Start und Rückkehr in den Vordergrund an.
struct RootView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.scenePhase) private var scenePhase
    @Query private var profiles: [ProfileRecord]

    var body: some View {
        Group {
            if let profile = profiles.first, profile.onboardingCompletedAt != nil {
                MainTabView()
            } else {
                OnboardingView()
            }
        }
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

struct MainTabView: View {
    var body: some View {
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
