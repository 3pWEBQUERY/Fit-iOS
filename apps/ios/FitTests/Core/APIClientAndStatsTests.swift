import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
#if canImport(Fit)
@testable import Fit
#else
@testable import FitCore
#endif

final class APIClientTests: XCTestCase {
    private func makeClient(_ transport: StubTransport, token: String? = "geheimes-token") -> APIClient {
        APIClient(
            baseURL: URL(string: "https://api.example.ch")!,
            transport: transport,
            userAgent: "Fit/1.0 (iOS)",
            tokenProvider: { token }
        )
    }

    func testRegisterDeviceNeedsNoTokenAndDecodesProfile() async throws {
        let transport = StubTransport()
        transport.enqueue(status: 201, json: """
        {"token":"abc","privacyVersion":"2026-11-29","profile":{"id":"11111111-1111-4111-8111-111111111111",
        "createdAt":"2026-11-29T10:00:00.123Z","updatedAt":"2026-11-29T10:00:00.123Z","deletedAt":null,"rev":"7",
        "displayName":null,"appleLinked":false,"blocked":false}}
        """)
        let registration = try await makeClient(transport, token: nil).registerDevice()
        XCTAssertEqual(registration.token, "abc")
        XCTAssertEqual(registration.profile.rev, "7")
        XCTAssertNil(registration.profile.displayName)

        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.url?.absoluteString, "https://api.example.ch/api/v1/auth/device")
        XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
        XCTAssertEqual(request.value(forHTTPHeaderField: "User-Agent"), "Fit/1.0 (iOS)")
    }

    private let accountJSON = """
    {"token":"neu","privacyVersion":"2026-11-29","profile":{"id":"11111111-1111-4111-8111-111111111111",
    "displayName":null,"appleLinked":false,"blocked":false,"email":"lena@example.ch","hasPassword":true}}
    """

    func testRegisterAndLoginSendCredentialsWithoutToken() async throws {
        let transport = StubTransport()
        transport.enqueue(status: 201, json: accountJSON)
        transport.enqueue(json: accountJSON)
        let client = makeClient(transport, token: nil)

        let registered = try await client.register(email: "lena@example.ch", password: "ein-gutes-passwort")
        XCTAssertEqual(registered.token, "neu")
        XCTAssertEqual(registered.profile.email, "lena@example.ch")
        XCTAssertEqual(registered.profile.hasPassword, true)
        let loggedIn = try await client.login(email: "lena@example.ch", password: "ein-gutes-passwort")
        XCTAssertEqual(loggedIn.token, "neu")

        XCTAssertEqual(transport.requests.map { $0.url?.path }, ["/api/v1/auth/register", "/api/v1/auth/login"])
        for request in transport.requests {
            XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
            let body = try XCTUnwrap(request.httpBody)
            let json = try XCTUnwrap(JSONSerialization.jsonObject(with: body) as? [String: String])
            XCTAssertEqual(json, ["email": "lena@example.ch", "password": "ein-gutes-passwort"])
        }
    }

    func testPasswordResetFlowAndErrors() async throws {
        let transport = StubTransport()
        transport.enqueue(json: #"{"sent":true}"#)
        transport.enqueue(json: accountJSON)
        transport.enqueue(status: 503, json: #"{"error":{"code":"mail_unavailable","message":"Nicht verfügbar."}}"#)
        let client = makeClient(transport, token: nil)

        try await client.requestPasswordReset(email: "lena@example.ch")
        let session = try await client.resetPassword(email: "lena@example.ch", code: "123456", password: "neues-passwort")
        XCTAssertEqual(session.token, "neu")
        XCTAssertEqual(transport.requests.map { $0.url?.path }, ["/api/v1/auth/password/forgot", "/api/v1/auth/password/reset"])
        let body = try XCTUnwrap(transport.requests[1].httpBody)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: body) as? [String: String])
        XCTAssertEqual(json["code"], "123456")

        do {
            try await client.requestPasswordReset(email: "lena@example.ch")
            XCTFail("503 muss als Fehler ankommen")
        } catch let error as APIError {
            XCTAssertEqual(error.code, "mail_unavailable")
        }
    }

    func testAppleSignInWithoutAccountSendsNoTokenAndDecodesCreated() async throws {
        let transport = StubTransport()
        transport.enqueue(status: 201, json: """
        {"status":"created","token":"apple-token","profile":{"id":"11111111-1111-4111-8111-111111111111","appleLinked":true}}
        """)
        let response = try await makeClient(transport, token: nil).signInWithApple(identityToken: "jwt", nonce: "nonce")
        XCTAssertEqual(response.status, .created)
        XCTAssertEqual(response.token, "apple-token")
        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
        XCTAssertEqual(request.url?.path, "/api/v1/auth/apple")
    }

    func testDecodesStoriesWithSingleAuthorAndDuelGroup() async throws {
        let transport = StubTransport()
        transport.enqueue(json: """
        {"scope":"following","groups":[
          {"id":"user:11111111-1111-4111-8111-111111111111","authors":[{"id":"11111111-1111-4111-8111-111111111111","displayName":"Lena","avatarId":null}],
           "duel":null,"seen":false,"latestAt":"2026-11-29T10:00:00.000Z",
           "items":[{"id":"33333333-3333-4333-8333-333333333333","createdAt":"2026-11-29T10:00:00.000Z","kind":"ACHIEVEMENT","text":null,"imageId":null,
             "payload":{"key":"water_goal_first"},"challengeId":null,"duelId":null,
             "author":{"id":"11111111-1111-4111-8111-111111111111","displayName":"Lena","avatarId":null},"mine":false,"likeCount":2,"commentCount":0,"likedByMe":false}]},
          {"id":"duel:44444444-4444-4444-8444-444444444444","authors":[{"id":"11111111-1111-4111-8111-111111111111","displayName":"Lena","avatarId":null},{"id":"22222222-2222-4222-8222-222222222222","displayName":"Marco","avatarId":"55555555-5555-4555-8555-555555555555"}],
           "duel":{"id":"44444444-4444-4444-8444-444444444444","createdAt":"2026-11-28T09:00:00.000Z","metric":"TRAINING_VOLUME_KG","startDate":"2026-11-28","endDate":"2026-11-28","status":"FINISHED",
             "creator":{"user":{"id":"11111111-1111-4111-8111-111111111111","displayName":"Lena","avatarId":null},"score":4200},
             "opponent":{"user":{"id":"22222222-2222-4222-8222-222222222222","displayName":"Marco","avatarId":"55555555-5555-4555-8555-555555555555"},"score":3900.5},
             "winnerId":"11111111-1111-4111-8111-111111111111","isTie":false,"mine":null},
           "seen":true,"latestAt":"2026-11-29T08:00:00.000Z","items":[]}
        ]}
        """)
        let response = try await makeClient(transport).stories(scope: .following)
        XCTAssertEqual(transport.requests.first?.url?.query, "scope=following")
        XCTAssertEqual(response.groups.count, 2)
        let single = response.groups[0]
        XCTAssertEqual(single.title, "Lena")
        XCTAssertFalse(single.seen)
        XCTAssertEqual(single.items.first?.kind, "ACHIEVEMENT")
        let duelGroup = response.groups[1]
        XCTAssertEqual(duelGroup.title, "Lena & Marco")
        let duel = try XCTUnwrap(duelGroup.duel)
        XCTAssertEqual(duel.state, .finished)
        XCTAssertEqual(duel.challengeMetric, .trainingVolumeKg)
        XCTAssertEqual(duel.leader?.user.displayName, "Lena")
        XCTAssertNil(duel.sides, "Als Zuschauer gibt es keine eigene Seite")
        XCTAssertNotNil(duelGroup.authors[1].avatarId)
    }

    func testFollowDuelAndPushCallsUseTheAgreedPathsAndBodies() async throws {
        let transport = StubTransport()
        let userID = UUID(uuidString: "22222222-2222-4222-8222-222222222222")!
        let duelID = UUID(uuidString: "44444444-4444-4444-8444-444444444444")!
        let duelJSON = """
        {"duel":{"id":"44444444-4444-4444-8444-444444444444","createdAt":"2026-11-29T09:00:00.000Z","metric":"WORKOUTS","startDate":"2026-11-29","endDate":"2026-12-05","status":"PENDING",
        "creator":{"user":{"id":"11111111-1111-4111-8111-111111111111","displayName":"Lena","avatarId":null},"score":0},
        "opponent":{"user":{"id":"22222222-2222-4222-8222-222222222222","displayName":"Marco","avatarId":null},"score":0},
        "winnerId":null,"isTie":false,"mine":"opponent"}}
        """
        transport.enqueue(json: #"{"followedByMe":true,"followerCount":3}"#)
        transport.enqueue(status: 201, json: duelJSON)
        transport.enqueue(json: duelJSON)
        transport.enqueue(status: 204, json: "")
        transport.enqueue(status: 204, json: "")
        let client = makeClient(transport)

        let follow = try await client.setFollow(userID: userID, following: true)
        XCTAssertEqual(follow, FollowState(followedByMe: true, followerCount: 3))
        let created = try await client.createDuel(
            NewDuel(id: duelID, opponentId: userID, metric: .workouts, startDate: Day("2026-11-29")!, endDate: Day("2026-12-05")!)
        )
        XCTAssertTrue(created.isIncomingInvitation)
        XCTAssertEqual(created.sides?.me.user.displayName, "Marco")
        _ = try await client.respondToDuel(id: duelID, accept: true)
        try await client.markStoriesSeen(postIDs: [duelID])
        try await client.registerPushDevice(token: "abcdef0123456789abcdef0123456789", environment: .sandbox)

        XCTAssertEqual(transport.requests.map { "\($0.httpMethod ?? "") \($0.url?.path ?? "")" }, [
            "PUT /api/v1/users/22222222-2222-4222-8222-222222222222/follow",
            "POST /api/v1/duels",
            "POST /api/v1/duels/44444444-4444-4444-8444-444444444444/accept",
            "POST /api/v1/stories/seen",
            "PUT /api/v1/push/device",
        ])
        let duelBody = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(transport.requests[1].httpBody)) as? [String: Any])
        XCTAssertEqual(duelBody["metric"] as? String, "WORKOUTS")
        XCTAssertEqual(duelBody["startDate"] as? String, "2026-11-29")
        let pushBody = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(transport.requests[4].httpBody)) as? [String: String])
        XCTAssertEqual(pushBody, ["token": "abcdef0123456789abcdef0123456789", "environment": "sandbox"])
    }

    func testAuthorizedRequestsSendBearerToken() async throws {
        let transport = StubTransport()
        transport.enqueue(json: #"{"cursor":"42","hasMore":false,"serverTime":"2026-11-29T10:00:00.000Z","changes":{"profile":null,"foods":[],"recipes":[],"recipeIngredients":[],"foodEntries":[],"waterEntries":[],"weightEntries":[],"workouts":[],"workoutExercises":[],"exerciseSets":[],"exercises":[],"guides":[]}}"#)
        let page = try await makeClient(transport).pull(cursor: "17", limit: 500)
        XCTAssertEqual(page.cursor, "42")
        XCTAssertFalse(page.hasMore)

        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer geheimes-token")
        XCTAssertEqual(request.url?.path, "/api/v1/sync/pull")
        XCTAssertEqual(request.url?.query, "cursor=17&limit=500")
    }

    func testMissingTokenFailsBeforeTheNetwork() async {
        let transport = StubTransport()
        do {
            _ = try await makeClient(transport, token: nil).me()
            XCTFail("Ohne Token darf keine Anfrage gesendet werden")
        } catch {
            XCTAssertEqual(error as? APIClientError, .missingToken)
        }
        XCTAssertTrue(transport.requests.isEmpty)
    }

    func testErrorResponsesBecomeAPIError() async {
        let transport = StubTransport()
        transport.enqueue(
            status: 429,
            json: #"{"error":{"code":"rate_limited","message":"Zu viele Anfragen. Bitte kurz warten."}}"#,
            headers: ["Retry-After": "12"]
        )
        do {
            _ = try await makeClient(transport).me()
            XCTFail("429 muss als Fehler ankommen")
        } catch let error as APIError {
            XCTAssertEqual(error.status, 429)
            XCTAssertEqual(error.code, "rate_limited")
            XCTAssertEqual(error.message, "Zu viele Anfragen. Bitte kurz warten.")
            XCTAssertEqual(error.retryAfter, 12)
        } catch {
            XCTFail("Falscher Fehlertyp: \(error)")
        }
    }

    func testUnknownBarcodeIsNilNotAnError() async throws {
        let transport = StubTransport()
        transport.enqueue(status: 404, json: #"{"error":{"code":"not_found","message":"Unbekannt"}}"#)
        let food = try await makeClient(transport).food(barcode: "7610200337450")
        XCTAssertNil(food)
    }

    func testPushEncodesChangesLikeTheServerExpects() async throws {
        let transport = StubTransport()
        let entryID = UUID(uuidString: "22222222-2222-4222-8222-222222222222")!
        let waterID = UUID(uuidString: "33333333-3333-4333-8333-333333333333")!
        transport.enqueue(json: """
        {"results":[{"entity":"foodEntry","id":"22222222-2222-4222-8222-222222222222","status":"applied"},
        {"entity":"waterEntry","id":"33333333-3333-4333-8333-333333333333","status":"rejected","code":"validation_failed","message":"amountMl"}]}
        """)
        let results = try await makeClient(transport).push([
            .upsert(.foodEntry(Sample.foodEntry(id: entryID, note: "Nach dem Training"))),
            .delete(.waterEntry, id: waterID),
        ])
        XCTAssertEqual(results.map(\.status), [.applied, .rejected])
        XCTAssertEqual(results[1].code, "validation_failed")

        let body = try XCTUnwrap(transport.requests.first?.httpBody)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: body) as? [String: Any])
        let changes = try XCTUnwrap(json["changes"] as? [[String: Any]])
        XCTAssertEqual(changes.count, 2)
        XCTAssertEqual(changes[0]["entity"] as? String, "foodEntry")
        XCTAssertEqual(changes[0]["op"] as? String, "upsert")
        XCTAssertEqual(changes[0]["id"] as? String, "22222222-2222-4222-8222-222222222222")
        let data = try XCTUnwrap(changes[0]["data"] as? [String: Any])
        XCTAssertEqual(data["date"] as? String, "2026-11-29")
        XCTAssertEqual(data["meal"] as? String, "BREAKFAST")
        XCTAssertEqual(data["grams"] as? Double, 60)
        XCTAssertEqual(data["note"] as? String, "Nach dem Training")
        XCTAssertNil(data["imageId"], "Leere Felder werden weggelassen; der Server liest sie als null")
        XCTAssertEqual(changes[1]["op"] as? String, "delete")
        XCTAssertNil(changes[1]["data"])
    }

    func testDatesAreSentWithoutFractionAndReadWithFraction() throws {
        let encoded = try JSONCoding.makeEncoder().encode(Sample.water())
        let text = String(decoding: encoded, as: UTF8.self)
        XCTAssertTrue(text.contains(#""loggedAt":"2026-11-29T10:00:00Z""#), text)

        let decoder = JSONCoding.makeDecoder()
        struct Wrapper: Decodable { let at: Date }
        let fraction = try decoder.decode(Wrapper.self, from: Data(#"{"at":"2026-11-29T10:00:00.500Z"}"#.utf8))
        XCTAssertEqual(fraction.at.timeIntervalSince1970, 1_795_946_400.5, accuracy: 0.001)
        let plain = try decoder.decode(Wrapper.self, from: Data(#"{"at":"2026-11-29T11:00:00+01:00"}"#.utf8))
        XCTAssertEqual(plain.at.timeIntervalSince1970, 1_795_946_400, accuracy: 0.001)
    }

    func testDecodesFeedWithMixedPayload() async throws {
        let transport = StubTransport()
        transport.enqueue(json: """
        {"posts":[{"id":"44444444-4444-4444-8444-444444444444","createdAt":"2026-11-29T10:00:00.000Z","kind":"MACROS",
        "text":"Ziel erreicht","imageId":null,"payload":{"kcal":1850,"label":"Protein","done":true},"challengeId":null,
        "author":{"id":"55555555-5555-4555-8555-555555555555","displayName":"Lena"},"mine":false,
        "likeCount":3,"commentCount":1,"likedByMe":true}],"nextCursor":null}
        """)
        let page = try await makeClient(transport).feed(cursor: nil)
        let post = try XCTUnwrap(page.posts.first)
        XCTAssertEqual(post.payload?["kcal"], .number(1850))
        XCTAssertEqual(post.payload?["label"], .text("Protein"))
        XCTAssertEqual(post.payload?["done"], .flag(true))
        XCTAssertEqual(post.author.displayName, "Lena")
        XCTAssertNil(page.nextCursor)
    }
}

final class StatsCalculatorTests: XCTestCase {
    private func day(_ value: String) -> Day { Day(value)! }

    func testDaySummary() {
        let summary = StatsCalculator.daySummary(
            entries: [
                NutrientTotals(kcal: 223, proteinG: 8.1, carbsG: 35.2, fatG: 4.2, fiberG: 6),
                NutrientTotals(kcal: 128, proteinG: 6.6, carbsG: 9.6, fatG: 7),
            ],
            waterAmountsMl: [250, 500, 500],
            calorieGoal: 2100,
            waterGoalMl: 2500
        )
        XCTAssertEqual(summary.consumed.kcal, 351)
        XCTAssertEqual(summary.remainingKcal, 1749)
        XCTAssertEqual(summary.calorieProgress, 351.0 / 2100.0, accuracy: 0.0001)
        XCTAssertEqual(summary.waterMl, 1250)
        XCTAssertEqual(summary.waterProgress, 0.5, accuracy: 0.0001)
        XCTAssertFalse(summary.waterGoalReached)
        XCTAssertFalse(summary.isOverCalorieGoal)
    }

    func testSummaryWithoutGoalsAndOverGoal() {
        let empty = StatsCalculator.daySummary(entries: [], waterAmountsMl: [], calorieGoal: nil, waterGoalMl: nil)
        XCTAssertNil(empty.remainingKcal)
        XCTAssertEqual(empty.calorieProgress, 0)
        XCTAssertEqual(empty.waterGoalMl, 2000)

        let over = StatsCalculator.daySummary(
            entries: [NutrientTotals(kcal: 2500, proteinG: 0, carbsG: 0, fatG: 0)],
            waterAmountsMl: [2000], calorieGoal: 2000, waterGoalMl: 2000
        )
        XCTAssertEqual(over.remainingKcal, -500)
        XCTAssertEqual(over.calorieProgress, 1)
        XCTAssertTrue(over.isOverCalorieGoal)
        XCTAssertTrue(over.waterGoalReached)
    }

    func testStreakCountsUntilTodayOrYesterday() {
        let today = day("2026-11-29")
        let days: Set<Day> = [day("2026-11-27"), day("2026-11-28"), day("2026-11-29"), day("2026-11-20"), day("2026-11-21")]
        XCTAssertEqual(StatsCalculator.streak(days: days, today: today), Streak(current: 3, longest: 3))

        // Heute noch nichts erfasst: die Serie bis gestern bleibt bestehen.
        let untilYesterday: Set<Day> = [day("2026-11-26"), day("2026-11-27"), day("2026-11-28")]
        XCTAssertEqual(StatsCalculator.streak(days: untilYesterday, today: today).current, 3)

        // Ein ganzer Tag Lücke beendet die Serie; die längste bleibt bekannt.
        let broken: Set<Day> = [day("2026-11-10"), day("2026-11-11"), day("2026-11-12"), day("2026-11-13"), day("2026-11-27")]
        XCTAssertEqual(StatsCalculator.streak(days: broken, today: today), Streak(current: 0, longest: 4))
        XCTAssertEqual(StatsCalculator.streak(days: [], today: today), Streak(current: 0, longest: 0))
    }

    func testWaterGoalDays() {
        let amounts = [day("2026-11-27"): 2600, day("2026-11-28"): 1800, day("2026-11-29"): 2500]
        XCTAssertEqual(
            StatsCalculator.daysReachingGoal(amountsByDay: amounts, goal: 2500),
            [day("2026-11-27"), day("2026-11-29")]
        )
    }

    func testDailyTotalsFillGapsAndBalanceSkipsEmptyDays() {
        let values: [(day: Day, value: Double)] = [
            (day("2026-11-27"), 800), (day("2026-11-27"), 900), (day("2026-11-29"), 2300), (day("2026-11-01"), 999),
        ]
        let totals = StatsCalculator.dailyTotals(values: values, from: day("2026-11-27"), through: day("2026-11-29"))
        XCTAssertEqual(totals.map(\.value), [1700, 0, 2300])

        let balance = StatsCalculator.calorieBalance(consumed: totals, goal: 2000)
        XCTAssertEqual(balance.map(\.value), [-300, 300])
        XCTAssertEqual(StatsCalculator.average(balance), 0)
    }

    func testMacroShareAndTrainingVolume() {
        let share = StatsCalculator.macroShare(NutrientTotals(kcal: 0, proteinG: 100, carbsG: 200, fatG: 50))
        XCTAssertEqual(share.protein, 400.0 / 1650.0, accuracy: 0.0001)
        XCTAssertEqual(share.carbs, 800.0 / 1650.0, accuracy: 0.0001)
        XCTAssertEqual(share.fat, 450.0 / 1650.0, accuracy: 0.0001)
        XCTAssertEqual(StatsCalculator.macroShare(.zero), MacroShare(protein: 0, carbs: 0, fat: 0))

        let sets = [
            TrainingSetValue(day: day("2026-11-25"), reps: 10, weightKg: 80, completed: true),
            TrainingSetValue(day: day("2026-11-25"), reps: 8, weightKg: 85, completed: true),
            TrainingSetValue(day: day("2026-11-25"), reps: 8, weightKg: 85, completed: false),
            TrainingSetValue(day: day("2026-11-26"), reps: nil, weightKg: nil, completed: true),
        ]
        let volume = StatsCalculator.trainingVolume(sets: sets, from: day("2026-11-25"), through: day("2026-11-26"))
        XCTAssertEqual(volume.map(\.value), [1480, 0])
    }

    func testChange() {
        let values = [DayValue(day: day("2026-11-01"), value: 78.4), DayValue(day: day("2026-11-29"), value: 75.2)]
        XCTAssertEqual(StatsCalculator.change(in: values) ?? 0, -3.2, accuracy: 0.0001)
        XCTAssertNil(StatsCalculator.change(in: [values[0]]))
    }
}
