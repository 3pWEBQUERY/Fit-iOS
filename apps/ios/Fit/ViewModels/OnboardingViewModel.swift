import Foundation
import Observation

/// Zustand des Onboardings: Angaben sammeln, Kalorienziel vorschlagen,
/// Einwilligung festhalten.
@MainActor
@Observable
final class OnboardingViewModel {
    enum Step: Int, CaseIterable {
        case welcome
        case body
        case activity
        case goal
        case plan
    }

    static let minimumAge = 16

    var step: Step = .welcome
    var consentGiven = false
    var birthYear: Int
    var sex: Sex = .female
    var heightText = ""
    var weightText = ""
    var activity: ActivityLevel = .light
    var goal: Goal = .lose
    var calorieGoalText = ""
    /// `true`, sobald die Person den Vorschlag selbst angepasst hat.
    var calorieGoalEdited = false

    private let currentYear: Int

    init(now: Date = Date()) {
        currentYear = Calendar.current.component(.year, from: now)
        birthYear = currentYear - 30
    }

    var birthYearRange: ClosedRange<Int> { (currentYear - 100)...(currentYear - Self.minimumAge) }
    var age: Int { currentYear - birthYear }
    var heightCm: Double? { Format.parseNumber(heightText).flatMap { (100...250).contains($0) ? $0 : nil } }
    var weightKg: Double? { Format.parseNumber(weightText).flatMap { (30...300).contains($0) ? $0 : nil } }

    var suggestion: CalorieGoalCalculator.Suggestion? {
        guard let heightCm, let weightKg else { return nil }
        return CalorieGoalCalculator.suggest(
            sex: sex, weightKg: weightKg, heightCm: heightCm, ageYears: age, activity: activity, goal: goal
        )
    }

    var calorieFloor: Int { CalorieGoalCalculator.floor(for: sex) }

    /// Eingegebenes Ziel; darf die Untergrenze nicht unterschreiten.
    var calorieGoal: Int? {
        guard let value = Format.parseNumber(calorieGoalText) else { return nil }
        let rounded = Int(value.rounded())
        return (calorieFloor...8000).contains(rounded) ? rounded : nil
    }

    var isBelowFloor: Bool {
        guard let value = Format.parseNumber(calorieGoalText) else { return false }
        return Int(value.rounded()) < calorieFloor
    }

    var canContinue: Bool {
        switch step {
        case .welcome: return consentGiven
        case .body: return heightCm != nil && weightKg != nil
        case .activity, .goal: return true
        case .plan: return calorieGoal != nil
        }
    }

    func next() {
        guard canContinue, let following = Step(rawValue: step.rawValue + 1) else { return }
        step = following
        if following == .plan, !calorieGoalEdited, let suggestion {
            calorieGoalText = String(suggestion.kcal)
        }
    }

    func back() {
        if let previous = Step(rawValue: step.rawValue - 1) { step = previous }
    }

    func resetToSuggestion() {
        guard let suggestion else { return }
        calorieGoalText = String(suggestion.kcal)
        calorieGoalEdited = false
    }

    /// Schreibt Profil, Ziele und das Startgewicht und schliesst das Onboarding ab.
    func finish(environment: AppEnvironment) {
        guard let calorieGoal, let heightCm, let weightKg else { return }
        let store = environment.store
        let profile = store.profile()
        let macros = CalorieGoalCalculator.macroGoals(calorieGoalKcal: calorieGoal, weightKg: weightKg)
        let now = Date()

        profile.birthYear = birthYear
        profile.sex = sex
        profile.heightCm = heightCm
        profile.activityLevel = activity
        profile.goal = goal
        profile.calorieGoalKcal = calorieGoal
        profile.proteinGoalG = macros.proteinG
        profile.carbsGoalG = macros.carbsG
        profile.fatGoalG = macros.fatG
        profile.waterGoalMl = CalorieGoalCalculator.waterGoalMl(weightKg: weightKg)
        profile.consentAt = now
        profile.consentVersion = environment.config.privacyVersion
        profile.onboardingCompletedAt = now
        store.markChanged(.profile, id: profile.id)

        let weight = WeightEntryRecord(day: Day.today(), weightKg: weightKg)
        store.context.insert(weight)
        store.markChanged(.weightEntry, id: weight.id)

        environment.sync.localDataChanged()
        Haptics.success()
    }
}
