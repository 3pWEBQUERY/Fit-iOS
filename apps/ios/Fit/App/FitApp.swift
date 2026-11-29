import SwiftData
import SwiftUI

@main
struct FitApp: App {
    private let container: ModelContainer
    @State private var environment: AppEnvironment

    init() {
        do {
            let container = try FitSchema.makeContainer()
            self.container = container
            _environment = State(initialValue: AppEnvironment(container: container))
        } catch {
            fatalError("Der lokale Speicher konnte nicht geöffnet werden: \(error)")
        }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(environment)
                .modelContainer(container)
                .tint(Theme.accent)
        }
    }
}
