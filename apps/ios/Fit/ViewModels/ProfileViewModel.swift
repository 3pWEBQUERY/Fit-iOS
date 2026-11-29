import CryptoKit
import Foundation
import Observation

/// Zustand des Profils: Anzeigename und Ziele bearbeiten, Konto sichern,
/// Daten exportieren, Konto löschen.
@MainActor
@Observable
final class ProfileViewModel {
    var displayName = ""
    var calorieText = ""
    var proteinText = ""
    var carbsText = ""
    var fatText = ""
    var waterText = ""
    var weightGoalText = ""

    private(set) var sex: Sex?
    private(set) var isLoaded = false
    var errorMessage: String?

    // Konto sichern
    private(set) var isSigningIn = false
    /// Identity-Token, das auf die Bestätigung der Wiederherstellung wartet.
    private(set) var pendingRestore: (identityToken: String, nonce: String)?
    var showsRestoreConfirmation = false
    var accountMessage: String?
    private(set) var currentNonce = ""

    // Export und Löschen
    private(set) var isExporting = false
    private(set) var exportURL: URL?
    private(set) var isDeleting = false

    // MARK: - Laden und Prüfen

    func load(from profile: ProfileRecord) {
        guard !isLoaded else { return }
        displayName = profile.displayName ?? ""
        calorieText = profile.calorieGoalKcal.map(String.init) ?? ""
        proteinText = profile.proteinGoalG.map(String.init) ?? ""
        carbsText = profile.carbsGoalG.map(String.init) ?? ""
        fatText = profile.fatGoalG.map(String.init) ?? ""
        waterText = profile.waterGoalMl.map(String.init) ?? ""
        weightGoalText = profile.weightGoalKg.map { Format.weight($0) } ?? ""
        sex = profile.sex
        isLoaded = true
    }

    /// Untergrenze für das Kalorienziel; ohne Angabe zum Geschlecht die höchste.
    var calorieFloor: Int {
        sex.map(CalorieGoalCalculator.floor(for:)) ?? CalorieGoalCalculator.floor(for: .male)
    }

    var isBelowFloor: Bool {
        guard let value = Format.parseNumber(calorieText) else { return false }
        return Int(value.rounded()) < calorieFloor
    }

    private func integer(_ text: String, in range: ClosedRange<Int>) throws -> Int? {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty { return nil }
        guard let value = Format.parseNumber(trimmed) else { throw ValidationError.invalid }
        let rounded = Int(value.rounded())
        guard range.contains(rounded) else { throw ValidationError.invalid }
        return rounded
    }

    private enum ValidationError: Error {
        case invalid
    }

    /// Prüft die Eingaben und schreibt sie ins Profil. Liefert `false` und
    /// setzt `errorMessage`, wenn etwas nicht stimmt.
    func save(environment: AppEnvironment) -> Bool {
        errorMessage = nil
        let name = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard name.isEmpty || (2...40).contains(name.count) else {
            errorMessage = "Der Anzeigename braucht 2 bis 40 Zeichen."
            return false
        }

        let calories: Int?
        let protein: Int?
        let carbs: Int?
        let fat: Int?
        let water: Int?
        do {
            calories = try integer(calorieText, in: calorieFloor...8000)
        } catch {
            errorMessage = isBelowFloor
                ? "Das Kalorienziel darf nicht unter \(calorieFloor) kcal liegen."
                : "Gib ein Kalorienziel zwischen \(calorieFloor) und 8000 kcal ein."
            return false
        }
        do {
            protein = try integer(proteinText, in: 0...1000)
            carbs = try integer(carbsText, in: 0...2000)
            fat = try integer(fatText, in: 0...1000)
        } catch {
            errorMessage = "Prüfe die Makroziele. Erlaubt sind ganze Gramm."
            return false
        }
        do {
            water = try integer(waterText, in: 250...10_000)
        } catch {
            errorMessage = "Gib ein Wasserziel zwischen 250 und 10 000 ml ein."
            return false
        }
        var weightGoal: Double?
        let weightTrimmed = weightGoalText.trimmingCharacters(in: .whitespaces)
        if !weightTrimmed.isEmpty {
            guard let value = Format.parseNumber(weightTrimmed), (30...300).contains(value) else {
                errorMessage = "Gib ein Zielgewicht zwischen 30 und 300 kg ein."
                return false
            }
            weightGoal = (value * 10).rounded() / 10
        }

        let profile = environment.store.profile()
        profile.displayName = name.isEmpty ? nil : name
        profile.calorieGoalKcal = calories
        profile.proteinGoalG = protein
        profile.carbsGoalG = carbs
        profile.fatGoalG = fat
        profile.waterGoalMl = water
        profile.weightGoalKg = weightGoal
        environment.store.markChanged(.profile, id: profile.id)
        environment.sync.localDataChanged()
        return true
    }

    /// Berechnet Kalorien-, Makro- und Wasserziel neu aus Profil und letztem Gewicht.
    func applySuggestion(profile: ProfileRecord, latestWeightKg: Double?) {
        errorMessage = nil
        guard
            let sex = profile.sex, let height = profile.heightCm, let birthYear = profile.birthYear,
            let activity = profile.activityLevel, let goal = profile.goal, let weight = latestWeightKg
        else {
            errorMessage = "Für einen Vorschlag fehlen Angaben (Grösse, Jahrgang, Aktivität, Ziel oder ein Gewichtseintrag)."
            return
        }
        let age = Calendar.current.component(.year, from: Date()) - birthYear
        let suggestion = CalorieGoalCalculator.suggest(
            sex: sex, weightKg: weight, heightCm: height, ageYears: age, activity: activity, goal: goal
        )
        let macros = CalorieGoalCalculator.macroGoals(calorieGoalKcal: suggestion.kcal, weightKg: weight)
        calorieText = String(suggestion.kcal)
        proteinText = String(macros.proteinG)
        carbsText = String(macros.carbsG)
        fatText = String(macros.fatG)
        waterText = String(CalorieGoalCalculator.waterGoalMl(weightKg: weight))
    }

    // MARK: - Mit Apple anmelden

    /// Neue Nonce für eine Anmeldung; an Apple geht ihr SHA-256.
    func prepareNonce() -> String {
        let bytes = (0..<32).map { _ in UInt8.random(in: UInt8.min...UInt8.max) }
        currentNonce = bytes.map { String(format: "%02x", $0) }.joined()
        let digest = SHA256.hash(data: Data(currentNonce.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    func signInFailed() {
        accountMessage = "Die Anmeldung mit Apple hat nicht geklappt. Versuche es noch einmal."
    }

    /// Verknüpft die Apple-ID mit diesem Konto. Gibt es mit ihr schon ein
    /// gesichertes Konto, fragt die App nach, ob es wiederhergestellt werden soll.
    func link(identityToken: String, environment: AppEnvironment) async {
        accountMessage = nil
        isSigningIn = true
        defer { isSigningIn = false }
        let nonce = currentNonce
        do {
            // Das Gerätekonto muss existieren, bevor es verknüpft werden kann.
            await environment.sync.syncNow()
            let response = try await environment.api.signInWithApple(
                identityToken: identityToken, nonce: nonce, mode: .link
            )
            let profile = environment.store.profile()
            profile.appleLinked = response.profile.appleLinked ?? true
            environment.store.save()
            accountMessage = "Dein Konto ist jetzt mit deiner Apple-ID gesichert."
            Haptics.success()
        } catch let error as APIError where error.code == "apple_account_exists" {
            pendingRestore = (identityToken: identityToken, nonce: nonce)
            showsRestoreConfirmation = true
        } catch {
            accountMessage = Self.message(for: error)
        }
    }

    /// Wechselt in das gesicherte Konto. Die Daten dieses Geräts werden ersetzt.
    func restore(environment: AppEnvironment) async {
        guard let pending = pendingRestore else { return }
        pendingRestore = nil
        accountMessage = nil
        isSigningIn = true
        defer { isSigningIn = false }
        do {
            let response = try await environment.api.signInWithApple(
                identityToken: pending.identityToken, nonce: pending.nonce, mode: .restore
            )
            guard response.status == .restored, let token = response.token else {
                accountMessage = "Dein Konto ist jetzt mit deiner Apple-ID gesichert."
                return
            }
            await environment.sync.adoptRestoredAccount(token: token, profile: response.profile)
            isLoaded = false
            load(from: environment.store.profile())
            accountMessage = "Dein gesichertes Konto wurde wiederhergestellt."
            Haptics.success()
        } catch {
            accountMessage = Self.message(for: error)
        }
    }

    func cancelRestore() {
        pendingRestore = nil
    }

    // MARK: - Export und Löschen

    /// Holt alle eigenen Daten vom Server und legt sie als Datei zum Teilen ab.
    func prepareExport(environment: AppEnvironment) async {
        errorMessage = nil
        isExporting = true
        defer { isExporting = false }
        // Zuerst alles senden, damit der Export vollständig ist.
        await environment.sync.syncNow()
        do {
            let data = try await environment.api.exportData()
            let name = "\(environment.config.appName.lowercased())-export-\(Day.today().value).json"
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
            try data.write(to: url, options: [.atomic, .completeFileProtection])
            exportURL = url
        } catch {
            errorMessage = Self.message(for: error)
        }
    }

    /// Löscht Konto und Daten. Liefert `true`, wenn alles entfernt wurde.
    func deleteAccount(environment: AppEnvironment) async -> Bool {
        errorMessage = nil
        isDeleting = true
        defer { isDeleting = false }
        do {
            try await environment.deleteAccount()
            if let exportURL { try? FileManager.default.removeItem(at: exportURL) }
            return true
        } catch {
            errorMessage = Self.message(for: error)
            return false
        }
    }

    static func message(for error: Error) -> String {
        if let api = error as? APIError { return api.message }
        if error is URLError { return "Keine Verbindung. Dafür braucht die App Internet." }
        if case APIClientError.missingToken = error {
            return "Die App ist noch nicht mit dem Server verbunden. Versuche es gleich noch einmal."
        }
        return "Das hat nicht geklappt. Versuche es noch einmal."
    }
}
