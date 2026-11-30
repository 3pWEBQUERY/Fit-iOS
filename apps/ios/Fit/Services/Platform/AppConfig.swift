import Foundation

/// Konfiguration aus Info.plist. Die Werte kommen aus den xcconfig-Dateien
/// (Debug und Release = production; staging nur über `Local.xcconfig`).
struct AppConfig: Sendable {
    let apiBaseURL: URL
    let appName: String
    let version: String
    let contactEmail: String
    /// Fassung der Datenschutzerklärung, der im Onboarding zugestimmt wird.
    let privacyVersion: String
    /// Umgebung des Servers: `production` oder `staging`. Beide haben eigene
    /// Daten. Alle Builds sprechen mit `production`, sofern `Local.xcconfig` nichts anderes setzt.
    var environmentName = "production"

    var isProduction: Bool { environmentName == "production" }
    /// Bezeichnung für die Anzeige im Profil.
    var environmentLabel: String {
        switch environmentName {
        case "production": return "Produktion"
        case "staging": return "Staging (Testdaten)"
        default: return environmentName
        }
    }

    static let current: AppConfig = {
        let info = Bundle.main.infoDictionary ?? [:]
        func string(_ key: String) -> String {
            (info[key] as? String)?.trimmingCharacters(in: .whitespaces) ?? ""
        }
        guard let url = URL(string: string("FitAPIBaseURL")), url.scheme == "https" || url.scheme == "http" else {
            fatalError("FitAPIBaseURL fehlt oder ist ungültig. Prüfe Config/*.xcconfig.")
        }
        return AppConfig(
            apiBaseURL: url,
            appName: string("CFBundleDisplayName").isEmpty ? "Fit" : string("CFBundleDisplayName"),
            version: string("CFBundleShortVersionString").isEmpty ? "1.0" : string("CFBundleShortVersionString"),
            contactEmail: string("FitContactEmail"),
            privacyVersion: string("FitPrivacyVersion").isEmpty ? "2026-11-29" : string("FitPrivacyVersion"),
            environmentName: string("FitEnvironment").isEmpty ? "production" : string("FitEnvironment").lowercased()
        )
    }()

    /// `Fit/1.0 (kontakt@example.ch)`, wie von Open Food Facts verlangt.
    var userAgent: String {
        contactEmail.isEmpty ? "\(appName)/\(version)" : "\(appName)/\(version) (\(contactEmail))"
    }

    var privacyURL: URL { apiBaseURL.appendingPathComponent("datenschutz") }
    var imprintURL: URL { apiBaseURL.appendingPathComponent("impressum") }
}
