import XCTest
#if canImport(Fit)
@testable import Fit
#else
@testable import FitCore
#endif

/// Dieselben Fälle und Erwartungswerte wie im Backend
/// (`apps/web/tests/unit/nutrition.test.ts`).
final class NutritionCalculatorTests: XCTestCase {
    private let oats = NutrientsPer100g(
        kcal: 372, proteinG: 13.5, carbsG: 58.7, sugarG: 0.7, fatG: 7, saturatedFatG: 1.3, fiberG: 10, saltG: 0.02
    )
    private let milk = NutrientsPer100g(
        kcal: 64, proteinG: 3.3, carbsG: 4.8, sugarG: 4.8, fatG: 3.5, saturatedFatG: 2.3, fiberG: nil, saltG: 0.1
    )

    func testTotalsScaleToAmountAndRound() throws {
        let totals = try NutritionCalculator.totals(per100g: oats, grams: 60)
        XCTAssertEqual(
            totals,
            NutrientTotals(kcal: 223, proteinG: 8.1, carbsG: 35.2, fatG: 4.2, sugarG: 0.4, saturatedFatG: 0.8, fiberG: 6, saltG: 0.01)
        )
    }

    func testUnknownOptionalValuesStayNilAndRequiredBecomeZero() throws {
        let totals = try NutritionCalculator.totals(per100g: NutrientsPer100g(carbsG: 10), grams: 50)
        XCTAssertEqual(totals.kcal, 0)
        XCTAssertEqual(totals.proteinG, 0)
        XCTAssertEqual(totals.carbsG, 5)
        XCTAssertEqual(totals.fatG, 0)
        XCTAssertNil(totals.sugarG)
        XCTAssertNil(totals.fiberG)
    }

    func testZeroAndInvalidAmounts() throws {
        XCTAssertEqual(try NutritionCalculator.totals(per100g: oats, grams: 0).kcal, 0)
        XCTAssertThrowsError(try NutritionCalculator.totals(per100g: oats, grams: -1))
        XCTAssertThrowsError(try NutritionCalculator.totals(per100g: oats, grams: .nan))
    }

    func testScaleSnapshotToNewAmount() throws {
        let original = try NutritionCalculator.totals(per100g: oats, grams: 60)
        let scaled = try NutritionCalculator.scale(original, from: 60, to: 120)
        XCTAssertEqual(scaled.kcal, 446)
        XCTAssertEqual(scaled.proteinG, 16.2)
        XCTAssertEqual(scaled.fiberG, 12)
        XCTAssertThrowsError(try NutritionCalculator.scale(original, from: 0, to: 100))

        let milkTotals = try NutritionCalculator.totals(per100g: milk, grams: 200)
        let half = try NutritionCalculator.scale(milkTotals, from: 200, to: 100)
        XCTAssertNil(half.fiberG)
        XCTAssertEqual(half.kcal, 64)
    }

    func testSumTreatsUnknownAsZero() throws {
        let sum = NutritionCalculator.sum([
            try NutritionCalculator.totals(per100g: oats, grams: 60),
            try NutritionCalculator.totals(per100g: milk, grams: 200),
        ])
        XCTAssertEqual(sum.kcal, 351)
        XCTAssertEqual(sum.proteinG, 14.7)
        XCTAssertEqual(sum.fiberG, 6)

        let empty = NutritionCalculator.sum([])
        XCTAssertEqual(empty, NutrientTotals(kcal: 0, proteinG: 0, carbsG: 0, fatG: 0))
        XCTAssertNil(empty.sugarG)
    }

    func testRecipePer100g() {
        let per100 = NutritionCalculator.recipePer100g(ingredients: [(60, oats), (200, milk)])
        XCTAssertEqual(per100?.kcal, 135)
        XCTAssertEqual(per100?.proteinG, 5.7)
        XCTAssertNil(NutritionCalculator.recipePer100g(ingredients: []))
    }

    func testMifflinStJeor() {
        XCTAssertEqual(
            CalorieGoalCalculator.basalMetabolicRate(sex: .male, weightKg: 80, heightCm: 180, ageYears: 30), 1780
        )
        XCTAssertEqual(
            CalorieGoalCalculator.basalMetabolicRate(sex: .female, weightKg: 65, heightCm: 168, ageYears: 35), 1364
        )
    }

    func testCalorieGoalSuggestion() {
        let suggestion = CalorieGoalCalculator.suggest(
            sex: .male, weightKg: 80, heightCm: 180, ageYears: 30, activity: .moderate, goal: .lose
        )
        XCTAssertEqual(suggestion.maintenanceKcal, 2760)
        XCTAssertEqual(suggestion.kcal, 2260)
        XCTAssertFalse(suggestion.flooredToMinimum)
    }

    func testCalorieGoalNeverBelowFloor() {
        let suggestion = CalorieGoalCalculator.suggest(
            sex: .female, weightKg: 45, heightCm: 150, ageYears: 70, activity: .sedentary, goal: .lose
        )
        XCTAssertEqual(suggestion.kcal, 1200)
        XCTAssertTrue(suggestion.flooredToMinimum)
    }

    func testMacroGoalsAddUpToCalorieGoal() {
        let macros = CalorieGoalCalculator.macroGoals(calorieGoalKcal: 2260, weightKg: 80)
        XCTAssertEqual(macros, CalorieGoalCalculator.MacroGoals(proteinG: 144, carbsG: 259, fatG: 72))
        XCTAssertEqual(NutritionCalculator.kcal(proteinG: 144, carbsG: 259, fatG: 72), 2260)
    }

    func testWaterGoal() {
        XCTAssertEqual(CalorieGoalCalculator.waterGoalMl(weightKg: 70), 2250)
        XCTAssertEqual(CalorieGoalCalculator.waterGoalMl(weightKg: 40), 1500)
        XCTAssertEqual(CalorieGoalCalculator.waterGoalMl(weightKg: 160), 4000)
    }
}
