import Foundation
import Observation

/// Registrieren, Anmelden und Passwort zurücksetzen auf der Startseite.
@MainActor
@Observable
final class AuthViewModel {
    enum Mode: String, Identifiable {
        case register
        case login

        var id: String { rawValue }
        var title: String { self == .register ? "Konto erstellen" : "Anmelden" }
    }

    static let minimumPasswordLength = 8

    var email = ""
    var password = ""
    // Passwort zurücksetzen
    var resetCode = ""
    var newPassword = ""
    private(set) var resetCodeSent = false

    private(set) var isWorking = false
    var errorMessage: String?
    private var appleNonce = ""

    var trimmedEmail: String { email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }

    var isEmailValid: Bool {
        let parts = trimmedEmail.split(separator: "@", omittingEmptySubsequences: false)
        return parts.count == 2 && !parts[0].isEmpty && parts[1].contains(".") && !parts[1].hasSuffix(".")
            && !trimmedEmail.contains(" ") && trimmedEmail.count <= 254
    }

    func canSubmit(_ mode: Mode) -> Bool {
        guard isEmailValid, !isWorking else { return false }
        return mode == .register ? password.count >= Self.minimumPasswordLength : !password.isEmpty
    }

    var canResetPassword: Bool {
        isEmailValid && !isWorking && resetCode.filter(\.isNumber).count == 6
            && newPassword.count >= Self.minimumPasswordLength
    }

    // MARK: - Registrieren und Anmelden

    /// Legt das Konto an oder meldet an. Liefert `true`, wenn das Gerät danach angemeldet ist.
    func submit(_ mode: Mode, environment: AppEnvironment) async -> Bool {
        guard canSubmit(mode) else { return false }
        return await run(environment) {
            switch mode {
            case .register:
                return try await environment.api.register(email: self.trimmedEmail, password: self.password)
            case .login:
                return try await environment.api.login(email: self.trimmedEmail, password: self.password)
            }
        }
    }

    /// Hängt E-Mail und Passwort an das bestehende (anonyme) Konto.
    func addCredentials(environment: AppEnvironment) async -> Bool {
        guard canSubmit(.register) else { return false }
        errorMessage = nil
        isWorking = true
        defer { isWorking = false }
        // Das Konto muss auf dem Server existieren und auf dem neuesten Stand sein.
        await environment.sync.syncNow()
        do {
            let response = try await environment.api.addCredentials(email: trimmedEmail, password: password)
            environment.store.profile().email = response.profile.email
            environment.store.save()
            password = ""
            Haptics.success()
            return true
        } catch {
            errorMessage = Self.message(for: error)
            return false
        }
    }

    // MARK: - Passwort vergessen

    func requestResetCode(environment: AppEnvironment) async {
        guard isEmailValid, !isWorking else { return }
        errorMessage = nil
        isWorking = true
        defer { isWorking = false }
        do {
            try await environment.api.requestPasswordReset(email: trimmedEmail)
            resetCodeSent = true
        } catch {
            errorMessage = Self.message(for: error)
        }
    }

    func resetPassword(environment: AppEnvironment) async -> Bool {
        guard canResetPassword else { return false }
        let code = resetCode.filter(\.isNumber)
        return await run(environment) {
            try await environment.api.resetPassword(email: self.trimmedEmail, code: code, password: self.newPassword)
        }
    }

    // MARK: - Mit Apple anmelden

    /// Neue Nonce für eine Anmeldung; an Apple geht ihr SHA-256.
    func prepareAppleNonce() -> String {
        let nonce = AppleSignInNonce()
        appleNonce = nonce.raw
        return nonce.hashed
    }

    func appleSignInFailed() {
        errorMessage = "Die Anmeldung mit Apple hat nicht geklappt. Versuche es noch einmal."
    }

    func signInWithApple(identityToken: String, environment: AppEnvironment) async -> Bool {
        let nonce = appleNonce
        errorMessage = nil
        isWorking = true
        defer { isWorking = false }
        do {
            let response = try await environment.api.signInWithApple(identityToken: identityToken, nonce: nonce)
            guard let token = response.token else {
                errorMessage = "Die Anmeldung mit Apple hat nicht geklappt. Versuche es noch einmal."
                return false
            }
            await environment.sync.adoptAccount(token: token, profile: response.profile)
            Haptics.success()
            return true
        } catch {
            errorMessage = Self.message(for: error)
            return false
        }
    }

    // MARK: - Hilfen

    private func run(_ environment: AppEnvironment, _ request: () async throws -> DeviceRegistration) async -> Bool {
        errorMessage = nil
        isWorking = true
        defer { isWorking = false }
        do {
            let session = try await request()
            await environment.sync.adoptAccount(token: session.token, profile: session.profile)
            password = ""
            newPassword = ""
            Haptics.success()
            return true
        } catch {
            errorMessage = Self.message(for: error)
            return false
        }
    }

    static func message(for error: Error) -> String {
        if let api = error as? APIError {
            if api.status == 422 { return "Prüfe E-Mail-Adresse und Passwort (mindestens \(minimumPasswordLength) Zeichen)." }
            return api.message
        }
        if error is URLError { return "Keine Verbindung. Dafür braucht die App Internet." }
        return "Das hat nicht geklappt. Versuche es noch einmal."
    }
}
