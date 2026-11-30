import Foundation
import Observation
import UIKit
import UserNotifications

/// Nimmt das Gerätetoken von iOS entgegen (SwiftUI hat dafür keinen eigenen Weg)
/// und zeigt Mitteilungen auch bei geöffneter App.
final class PushAppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    /// Wird mit dem Token als Hex-Text aufgerufen.
    static var onToken: ((String) -> Void)?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        Self.onToken?(token)
    }

    // iOS ruft das nicht zwingend auf dem Hauptthread auf.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }
}

/// Mitteilungen: Erlaubnis einholen und das Gerätetoken beim Server hinterlegen.
@MainActor
@Observable
final class PushService {
    private(set) var isAuthorized = false
    @ObservationIgnored private var registeredToken: String?
    private let api: APIClient
    private let keychain: KeychainStore

    init(api: APIClient, keychain: KeychainStore) {
        self.api = api
        self.keychain = keychain
        PushAppDelegate.onToken = { [weak self] token in
            Task { @MainActor in await self?.send(token) }
        }
    }

    /// APNs-Umgebung dieses Builds: Entwicklungs-Builds aus Xcode nutzen die
    /// Sandbox, TestFlight und App Store die Produktion.
    static var environment: PushEnvironment {
        guard
            let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
            let data = try? Data(contentsOf: url),
            let text = String(data: data, encoding: .isoLatin1),
            let range = text.range(of: "<key>aps-environment</key>")
        else { return .production }
        let tail = text[range.upperBound...].prefix(80)
        return tail.contains("development") ? .sandbox : .production
    }

    /// Fragt (einmal) nach der Erlaubnis und meldet das Gerät bei Apple an.
    /// - Parameter prompt: `false` meldet nur an, wenn die Erlaubnis schon besteht.
    func activate(prompt: Bool) async {
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        switch settings.authorizationStatus {
        case .authorized, .provisional, .ephemeral:
            isAuthorized = true
        case .notDetermined where prompt:
            isAuthorized = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        default:
            isAuthorized = false
        }
        if isAuthorized {
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    /// Wer jemandem folgt, möchte in der Regel von dessen Erfolgen hören:
    /// Dann fragt iOS (einmal) nach der Erlaubnis, sofern Mitteilungen nicht aus sind.
    func activateAfterFollowing(profile: ProfileRecord) async {
        guard profile.pushScope != .off else { return }
        await activate(prompt: true)
    }

    private func send(_ token: String) async {
        guard keychain.token != nil, token != registeredToken else { return }
        do {
            try await api.registerPushDevice(token: token, environment: Self.environment)
            registeredToken = token
        } catch {
            // Beim nächsten Start der App erneut.
        }
    }

    /// Entfernt das Gerät beim Server (Abmelden, Mitteilungen aus).
    func deactivate() async {
        guard let token = registeredToken else { return }
        try? await api.unregisterPushDevice(token: token)
        registeredToken = nil
    }
}
