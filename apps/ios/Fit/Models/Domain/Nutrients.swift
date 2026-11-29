import Foundation

/// Nährwerte pro 100 g. `nil` bedeutet «unbekannt» (Open Food Facts liefert
/// nicht immer alle Felder).
struct NutrientsPer100g: Codable, Equatable, Sendable {
    var kcal: Double?
    var proteinG: Double?
    var carbsG: Double?
    var sugarG: Double?
    var fatG: Double?
    var saturatedFatG: Double?
    var fiberG: Double?
    var saltG: Double?

    init(
        kcal: Double? = nil,
        proteinG: Double? = nil,
        carbsG: Double? = nil,
        sugarG: Double? = nil,
        fatG: Double? = nil,
        saturatedFatG: Double? = nil,
        fiberG: Double? = nil,
        saltG: Double? = nil
    ) {
        self.kcal = kcal
        self.proteinG = proteinG
        self.carbsG = carbsG
        self.sugarG = sugarG
        self.fatG = fatG
        self.saturatedFatG = saturatedFatG
        self.fiberG = fiberG
        self.saltG = saltG
    }

    /// `true`, wenn mindestens der Brennwert oder ein Makro bekannt ist.
    var hasCoreValues: Bool {
        kcal != nil || proteinG != nil || carbsG != nil || fatG != nil
    }
}

/// Nährwerte für eine konkrete Menge (Snapshot eines Eintrags).
struct NutrientTotals: Codable, Equatable, Sendable {
    var kcal: Double
    var proteinG: Double
    var carbsG: Double
    var fatG: Double
    var sugarG: Double?
    var saturatedFatG: Double?
    var fiberG: Double?
    var saltG: Double?

    static let zero = NutrientTotals(kcal: 0, proteinG: 0, carbsG: 0, fatG: 0)

    init(
        kcal: Double,
        proteinG: Double,
        carbsG: Double,
        fatG: Double,
        sugarG: Double? = nil,
        saturatedFatG: Double? = nil,
        fiberG: Double? = nil,
        saltG: Double? = nil
    ) {
        self.kcal = kcal
        self.proteinG = proteinG
        self.carbsG = carbsG
        self.fatG = fatG
        self.sugarG = sugarG
        self.saturatedFatG = saturatedFatG
        self.fiberG = fiberG
        self.saltG = saltG
    }
}
