import Foundation
import XCTest
#if canImport(Fit)
@testable import Fit
#else
@testable import FitCore
#endif

final class AchievementTests: XCTestCase {
    private let today = Day("2026-11-29")!

    private func days(_ count: Int, endingAt end: Day) -> [Day] {
        (0..<count).map { end.adding(days: -$0) }
    }

    func testCatalogKeysAreUniqueAndValidForTheServer() {
        let keys = AchievementCatalog.all.map(\.key)
        XCTAssertEqual(Set(keys).count, keys.count)
        for key in keys {
            XCTAssertNotNil(key.range(of: "^[a-z0-9_]{3,40}$", options: .regularExpression), key)
        }
        XCTAssertEqual(AchievementCatalog.definition(for: "water_goal_first")?.title, "Gut getrunken")
        XCTAssertNil(AchievementCatalog.definition(for: "gibt_es_nicht"))
    }

    func testNothingIsEarnedWithoutData() {
        XCTAssertTrue(AchievementEvaluator.earnedKeys(AchievementInput(today: today)).isEmpty)
    }

    func testFirstWaterGoalAndWaterStreaks() {
        var input = AchievementInput(today: today, waterGoalMl: 2000)
        input.waterByDay = [today: 1999]
        XCTAssertFalse(AchievementEvaluator.earnedKeys(input).contains("water_goal_first"))

        input.waterByDay = [today: 2000]
        XCTAssertEqual(AchievementEvaluator.earnedKeys(input), ["water_goal_first"])

        // Sieben Tage in Folge, die vor drei Tagen endeten, zählen weiterhin.
        for day in days(7, endingAt: today.adding(days: -3)) { input.waterByDay[day] = 2500 }
        let earned = AchievementEvaluator.earnedKeys(input)
        XCTAssertTrue(earned.isSuperset(of: ["water_goal_first", "water_streak_3", "water_streak_7"]))
        XCTAssertFalse(earned.contains("water_streak_30"))
    }

    func testTrackingStreaksAndCalorieGoalDay() {
        var input = AchievementInput(today: today, calorieGoal: 2000)
        for day in days(3, endingAt: today) { input.caloriesByDay[day] = 2600 }
        var earned = AchievementEvaluator.earnedKeys(input)
        XCTAssertTrue(earned.isSuperset(of: ["first_meal", "tracking_streak_3"]))
        XCTAssertFalse(earned.contains("tracking_streak_7"))
        XCTAssertFalse(earned.contains("calorie_goal_day"), "2600 liegt mehr als 10 % über 2000")

        input.caloriesByDay[today] = 2190
        earned = AchievementEvaluator.earnedKeys(input)
        XCTAssertTrue(earned.contains("calorie_goal_day"))

        // Eine Lücke unterbricht die Serie.
        input.caloriesByDay = [today: 2000, today.adding(days: -2): 2000, today.adding(days: -3): 2000]
        XCTAssertFalse(AchievementEvaluator.earnedKeys(input).contains("tracking_streak_3"))
    }

    func testWorkoutAndVolumeThresholds() {
        var input = AchievementInput(today: today)
        input.finishedWorkouts = 10
        input.totalVolumeKg = 9_999
        var earned = AchievementEvaluator.earnedKeys(input)
        XCTAssertTrue(earned.isSuperset(of: ["first_workout", "workouts_10"]))
        XCTAssertFalse(earned.contains("workouts_50"))
        XCTAssertFalse(earned.contains("volume_10t"))

        input.finishedWorkouts = 50
        input.totalVolumeKg = 100_000
        earned = AchievementEvaluator.earnedKeys(input)
        XCTAssertTrue(earned.isSuperset(of: ["workouts_50", "volume_10t", "volume_100t"]))
    }

    func testWeightGoalDependsOnDirectionAndNeedsMoreThanOneEntry() {
        var input = AchievementInput(today: today)
        input.weightEntryCount = 1
        input.latestWeightKg = 70
        input.weightGoalKg = 70
        input.goal = .lose
        XCTAssertEqual(AchievementEvaluator.earnedKeys(input), ["first_weight"])

        input.weightEntryCount = 5
        XCTAssertTrue(AchievementEvaluator.earnedKeys(input).contains("weight_goal_reached"))
        input.latestWeightKg = 70.4
        XCTAssertFalse(AchievementEvaluator.earnedKeys(input).contains("weight_goal_reached"))
        input.goal = .gain
        XCTAssertTrue(AchievementEvaluator.earnedKeys(input).contains("weight_goal_reached"))
        input.goal = .maintain
        input.latestWeightKg = 71.5
        XCTAssertFalse(AchievementEvaluator.earnedKeys(input).contains("weight_goal_reached"))
    }

    func testCelebratesAtMostThreeAndPrefersHigherTiers() {
        let few = AchievementEvaluator.toCelebrate(newKeys: ["first_meal", "water_goal_first"])
        XCTAssertEqual(few.map(\.key), ["first_meal", "water_goal_first"])

        let many: Set<String> = ["first_meal", "tracking_streak_3", "tracking_streak_7", "water_goal_first", "workouts_50"]
        let chosen = AchievementEvaluator.toCelebrate(newKeys: many)
        XCTAssertEqual(chosen.count, 3)
        XCTAssertTrue(chosen.map(\.key).contains("workouts_50"))
        XCTAssertTrue(chosen.map(\.key).contains("tracking_streak_7"))
    }

    func testAchievementSyncFormatAndPullWithoutTheListFromOlderServers() throws {
        let dto = AchievementDTO(
            id: UUID(uuidString: "22222222-2222-4222-8222-222222222222")!, deletedAt: nil, rev: nil,
            key: "water_goal_first", unlockedAt: Date(timeIntervalSince1970: 1_795_946_400)
        )
        let change = PushChange.upsert(.achievement(dto))
        let json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: JSONCoding.makeEncoder().encode(change)) as? [String: Any]
        )
        XCTAssertEqual(json["entity"] as? String, "achievement")
        XCTAssertEqual((json["data"] as? [String: Any])?["key"] as? String, "water_goal_first")

        let oldServer = #"{"cursor":"5","hasMore":false,"changes":{"profile":null,"foods":[],"waterEntries":[]}}"#
        let page = try JSONCoding.makeDecoder().decode(PullResponse.self, from: Data(oldServer.utf8))
        XCTAssertTrue(page.changes.achievements.isEmpty)
        XCTAssertEqual(page.cursor, "5")

        let newServer = #"{"cursor":"9","hasMore":false,"changes":{"achievements":[{"id":"22222222-2222-4222-8222-222222222222","rev":"9","deletedAt":null,"key":"first_meal","unlockedAt":"2026-11-29T10:00:00.000Z"}]}}"#
        let withAchievement = try JSONCoding.makeDecoder().decode(PullResponse.self, from: Data(newServer.utf8))
        XCTAssertEqual(withAchievement.changes.records.map(\.entity), [.achievement])
    }
}
