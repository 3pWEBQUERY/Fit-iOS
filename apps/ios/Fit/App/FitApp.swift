import SwiftData
import SwiftUI

@main
struct FitApp: App {
    @UIApplicationDelegateAdaptor(PushAppDelegate.self) private var pushDelegate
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

    /// Als Host der Unit-Tests zeigt die App nichts an und startet keinen
    /// Abgleich, damit Testläufe keine Konten auf dem Server anlegen.
    private static let isHostingTests = NSClassFromString("XCTestCase") != nil

    var body: some Scene {
        WindowGroup {
            if Self.isHostingTests {
                Color.clear
            } else {
                RootView()
                    .environment(environment)
                    .modelContainer(container)
                    .tint(Theme.accent)
            }
        }
    }
}
