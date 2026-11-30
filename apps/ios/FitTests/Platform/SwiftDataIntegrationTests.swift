#if canImport(Fit)
import SwiftData
import SwiftUI
import UIKit
import XCTest
@testable import Fit

/// Prüft die Plattformschicht gegen echtes SwiftData (nur unter Xcode): alle
/// Abfragen der Ansichten, die Outbox und den Abgleich über `LocalStore`.
@MainActor
final class SwiftDataIntegrationTests: XCTestCase {
    private var container: ModelContainer!
    private var environment: AppEnvironment!
    private var transport: StubTransport!
    private var store: LocalStore { environment.store }

    /// Die Speicher bleiben bis zum Prozessende bestehen. In Tests gerenderte
    /// Ansichten beobachten ihren Speicher über das Testende hinaus; wird er
    /// freigegeben, bricht SwiftData beim nächsten Speichern ab. Die App hat
    /// nur einen Speicher für ihre ganze Laufzeit und kennt das Problem nicht.
    private static var retainedContainers: [ModelContainer] = []

    override func setUp() async throws {
        container = try FitSchema.makeContainer(inMemory: true)
        Self.retainedContainers.append(container)
        // Kein Server: Anfragen scheitern, die App arbeitet mit lokalen Daten.
        let config = AppConfig(
            apiBaseURL: URL(string: "https://127.0.0.1:9")!,
            appName: "Fit", version: "1.0", contactEmail: "", privacyVersion: "2026-11-29"
        )
        // Jede Anfrage scheitert, solange ein Test keine Antwort hinterlegt.
        transport = StubTransport()
        environment = AppEnvironment(container: container, config: config, transport: transport)
    }

    override func tearDown() async throws {
        environment.keychain.setToken(nil)
        environment = nil
        container = nil
    }

    // MARK: - Hilfen

    @discardableResult
    private func insertFood(
        _ name: String, brand: String? = nil, source: FoodSource = .admin, owned: Bool = false,
        barcode: String? = nil, lastUsedAt: Date? = nil
    ) -> FoodRecord {
        let food = FoodRecord(id: UUID(), name: name, sourceRaw: source.rawValue, owned: owned)
        food.brand = brand
        food.barcode = barcode
        food.kcal = 52
        food.proteinG = 0.3
        food.carbsG = 14
        food.fatG = 0.2
        food.lastUsedAt = lastUsedAt
        store.context.insert(food)
        return food
    }

    private func completeOnboarding() {
        let profile = store.profile()
        profile.onboardingCompletedAt = Date()
        profile.calorieGoalKcal = 2000
        profile.waterGoalMl = 2000
        profile.sex = .female
        store.save()
    }

    private func waitUntil(timeout: TimeInterval = 5, _ condition: () -> Bool) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while !condition() {
            if Date() > deadline { return XCTFail("Bedingung nach \(timeout) s nicht erfüllt") }
            try await Task.sleep(for: .milliseconds(50))
        }
    }

    /// Zeigt eine Ansicht im Fenster des Test-Hosts und lässt SwiftUI arbeiten.
    /// Mit `snapshot` landet ein Bildschirmfoto unter `/tmp/fit-screenshots`
    /// (der Simulator schreibt ins Dateisystem des Macs; CI lädt den Ordner hoch).
    private func render(
        _ view: some View, for duration: Duration = .milliseconds(700), snapshot: String? = nil
    ) async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let host = UIHostingController(
            rootView: view.environment(environment).modelContainer(container)
        )
        let window = UIWindow(windowScene: scene)
        window.rootViewController = host
        window.makeKeyAndVisible()
        host.view.layoutIfNeeded()
        try await Task.sleep(for: duration)
        if let snapshot {
            let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
                window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
            }
            let folder = URL(fileURLWithPath: "/tmp/fit-screenshots", isDirectory: true)
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try? image.pngData()?.write(to: folder.appendingPathComponent("\(snapshot).png"))
        }
        window.isHidden = true
        window.rootViewController = nil
    }

    // MARK: - Lebensmittelsuche

    func testQueriesOfTheFoodSearchSheet() throws {
        insertFood("Apfel", lastUsedAt: Date())
        insertFood("Birne", brand: "Migros")
        insertFood("Eigenes Müesli", source: .custom, owned: true, lastUsedAt: Date().addingTimeInterval(-60))
        store.save()

        let recent = try store.context.fetch(
            FetchDescriptor<FoodRecord>(
                predicate: FoodRecord.recentlyUsed,
                sortBy: [SortDescriptor(\FoodRecord.lastUsedAt, order: .reverse)]
            )
        )
        XCTAssertEqual(recent.map(\.name), ["Apfel", "Eigenes Müesli"])

        let own = try store.context.fetch(
            FetchDescriptor<FoodRecord>(predicate: FoodRecord.ownedOnly, sortBy: [SortDescriptor(\FoodRecord.name)])
        )
        XCTAssertEqual(own.map(\.name), ["Eigenes Müesli"])
    }

    func testLocalSearchMatchesNameAndBrand() {
        insertFood("Apfel")
        insertFood("Birne", brand: "Migros")
        insertFood("Apfelsaft", brand: nil, barcode: "7610200337450")
        store.save()

        XCTAssertEqual(store.searchFoods("apf").map(\.name), ["Apfel", "Apfelsaft"])
        XCTAssertEqual(store.searchFoods("migros").map(\.name), ["Birne"])
        XCTAssertEqual(store.searchFoods("xyz").count, 0)
        XCTAssertEqual(store.food(barcode: "7610200337450")?.name, "Apfelsaft")
        XCTAssertNil(store.food(barcode: "0000000000000"))
    }

    func testLiveSearchFallsBackToLocalFoodsWithoutServer() async throws {
        insertFood("Apfel")
        insertFood("Birne", brand: "Migros")
        store.save()

        let model = FoodSearchViewModel(environment: environment)
        model.query = "apf"
        XCTAssertTrue(model.isSearching)
        try await waitUntil { !model.isSearching }
        XCTAssertEqual(model.results.map(\.name), ["Apfel"])
        XCTAssertTrue(model.isOfflineResult)

        model.query = "a"
        XCTAssertFalse(model.isSearching)
        XCTAssertTrue(model.results.isEmpty)

        model.query = "migros"
        try await waitUntil { !model.isSearching }
        XCTAssertEqual(model.results.map(\.name), ["Birne"])
    }

    func testIncompleteOFFSnapshotIsRefreshedWhenTapped() async throws {
        // So speicherte eine frühere Version Treffer der OFF-Suche.
        let barcode = "4063367013751"
        let stale = FoodRecord(
            id: Identifiers.offFoodID(barcode: barcode), name: "Joghurt mild",
            sourceRaw: FoodSource.openFoodFacts.rawValue, owned: false
        )
        stale.barcode = barcode
        stale.brand = "xx:k-classic"
        stale.lastUsedAt = Date()
        store.context.insert(stale)
        store.save()
        transport.route("/api/v2/product/\(barcode).json", data: try Fixtures.data("off-product-4063367013751"))

        let model = FoodSearchViewModel(environment: environment)
        let fromSearch = await model.adoptRefreshing(stale.dto)
        XCTAssertEqual(fromSearch.id, stale.id)
        XCTAssertEqual(fromSearch.kcal, 64)
        XCTAssertEqual(fromSearch.brand, "K-Classic")
        // Der bessere Stand geht mit dem nächsten Abgleich an den Server.
        XCTAssertTrue(try store.hasPendingOperation(entity: .food, id: stale.id))

        // Vollständige Snapshots lösen keine weitere Abfrage aus.
        let requestsBefore = transport.requests.count
        let again = await model.refreshed(fromSearch)
        XCTAssertEqual(again.kcal, 64)
        XCTAssertEqual(transport.requests.count, requestsBefore)
    }

    func testIncompleteOFFSnapshotStaysUsableWithoutNetwork() async throws {
        let barcode = "4063367013751"
        let stale = FoodRecord(
            id: Identifiers.offFoodID(barcode: barcode), name: "Joghurt mild",
            sourceRaw: FoodSource.openFoodFacts.rawValue, owned: false
        )
        stale.barcode = barcode
        store.context.insert(stale)
        store.save()

        let model = FoodSearchViewModel(environment: environment)
        let record = await model.refreshed(stale)
        XCTAssertEqual(record.id, stale.id)
        XCTAssertNil(record.kcal)
    }

    func testAdoptingASearchResultAndLoggingIt() throws {
        completeOnboarding()
        let dto = insertFood("Apfel").dto
        let model = FoodSearchViewModel(environment: environment)
        let food = model.adopt(dto)

        let editor = EntryEditorViewModel(source: .food(food), meal: .lunch, day: Day.today())
        editor.gramsText = "150"
        XCTAssertTrue(editor.save(environment: environment))

        let value = Day.today().value
        let entries = try store.context.fetch(
            FetchDescriptor<FoodEntryRecord>(predicate: #Predicate { $0.day == value })
        )
        XCTAssertEqual(entries.count, 1)
        XCTAssertEqual(entries.first?.totals.kcal ?? 0, 78, accuracy: 0.01)
        XCTAssertTrue(try store.hasPendingOperation(entity: .foodEntry, id: XCTUnwrap(entries.first?.id)))
    }

    // MARK: - Konto: registrieren, anmelden, abmelden

    private let accountJSON = Data("""
    {"token":"konto-token","privacyVersion":"2026-11-29","profile":{"id":"11111111-1111-4111-8111-111111111111",
    "displayName":null,"appleLinked":false,"blocked":false,"email":"lena@example.ch","hasPassword":true}}
    """.utf8)

    func testRegisteringSignsTheDeviceInAndLeadsToSetup() async throws {
        transport.route("/api/v1/auth/register", status: 201, data: accountJSON)
        let model = AuthViewModel()
        model.email = " Lena@Example.ch "
        model.password = "kurz"
        XCTAssertFalse(model.canSubmit(.register))
        model.password = "ein-gutes-passwort"
        XCTAssertTrue(model.canSubmit(.register))

        let signedIn = await model.submit(.register, environment: environment)

        XCTAssertTrue(signedIn)
        XCTAssertEqual(environment.keychain.token, "konto-token")
        let profile = store.profile()
        XCTAssertTrue(profile.isRegistered)
        XCTAssertEqual(profile.email, "lena@example.ch")
        XCTAssertEqual(profile.id.uuidString.lowercased(), "11111111-1111-4111-8111-111111111111")
        XCTAssertNil(profile.onboardingCompletedAt)
        XCTAssertEqual(model.password, "")
        // Die Adresse geht klein geschrieben und ohne Leerzeichen an den Server.
        let request = try XCTUnwrap(transport.requests.first { $0.url?.path == "/api/v1/auth/register" })
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? [String: String])
        XCTAssertEqual(body["email"], "lena@example.ch")
    }

    func testLoginReplacesLocalDataAndWrongPasswordShowsTheServerMessage() async throws {
        completeOnboarding()
        insertFood("Altes Lebensmittel", source: .custom, owned: true)
        store.save()
        transport.route(
            "/api/v1/auth/login", status: 401,
            data: Data(#"{"error":{"code":"invalid_credentials","message":"E-Mail-Adresse oder Passwort ist falsch."}}"#.utf8)
        )
        let model = AuthViewModel()
        model.email = "lena@example.ch"
        model.password = "falsch"
        let failed = await model.submit(.login, environment: environment)
        XCTAssertFalse(failed)
        XCTAssertEqual(model.errorMessage, "E-Mail-Adresse oder Passwort ist falsch.")
        XCTAssertNil(environment.keychain.token)
        XCTAssertEqual(try store.context.fetchCount(FetchDescriptor<FoodRecord>()), 1)
    }

    func testSignOutRemovesTokenAndLocalData() async throws {
        transport.route("/api/v1/auth/login", data: accountJSON)
        let model = AuthViewModel()
        model.email = "lena@example.ch"
        model.password = "ein-gutes-passwort"
        let signedIn = await model.submit(.login, environment: environment)
        XCTAssertTrue(signedIn)
        store.context.insert(WaterEntryRecord(day: Day.today(), amountMl: 250))
        store.save()

        await environment.sync.signOut()

        XCTAssertNil(environment.keychain.token)
        XCTAssertEqual(try store.context.fetchCount(FetchDescriptor<WaterEntryRecord>()), 0)
        XCTAssertEqual(try store.context.fetchCount(FetchDescriptor<ProfileRecord>()), 0)
        XCTAssertTrue(transport.requests.contains { $0.url?.path == "/api/v1/auth/logout" })
    }

    func testSignOutKeepsTheAppleHealthSwitchOfThisDevice() async throws {
        completeOnboarding()
        store.profile().healthKitEnabled = true
        store.profile().displayName = "Lena"
        store.save()

        await environment.sync.signOut()

        // Kontodaten sind weg, der Schalter für Apple Health gehört zum Gerät und bleibt.
        let profile = store.profile()
        XCTAssertTrue(profile.healthKitEnabled)
        XCTAssertNil(profile.displayName)
        XCTAssertNil(profile.onboardingCompletedAt)
    }

    func testDailyChartNamesWhyAHealthValueIsMissing() async throws {
        completeOnboarding()
        store.context.insert(WeightEntryRecord(day: Day.today(), weightKg: 70))
        store.save()
        let summary = DaySummary(consumed: NutrientTotals(kcal: 500, proteinG: 30, carbsG: 50, fatG: 10), calorieGoal: 2000, waterMl: 500, waterGoalMl: 2000)
        let connected = DailyMetrics.make(
            summary: summary, proteinGoalG: 120, healthConnected: true, steps: 6000, activeEnergyKcal: nil,
            sleepHours: nil, weightKg: 70, heightCm: 170, completedSets: 0, plannedSets: 0, finishedWorkouts: 0
        )
        let energy = try XCTUnwrap(connected.first { $0.kind == .activeEnergy })
        XCTAssertTrue(energy.valueText.contains("geschätzt"), energy.valueText)
        XCTAssertFalse(connected.contains { $0.valueText.contains("nicht verbunden") })
        try await render(
            ScrollView { DailyFlowerCard(metrics: connected).padding(16) }.background(Theme.screenBackground),
            snapshot: "heute-health-verbunden"
        )

        let off = DailyMetrics.make(
            summary: summary, proteinGoalG: 120, healthConnected: false, steps: nil, activeEnergyKcal: nil,
            sleepHours: nil, completedSets: 0, plannedSets: 0, finishedWorkouts: 0
        )
        XCTAssertEqual(off.filter { $0.valueText == "Apple Health nicht verbunden" }.count, 3)
        try await render(
            ScrollView { DailyFlowerCard(metrics: off, onConnectHealth: {}).padding(16) }.background(Theme.screenBackground),
            snapshot: "heute-health-aus"
        )
    }

    func testPasswordResetRequestsCodeThenSignsIn() async throws {
        transport.route("/api/v1/auth/password/forgot", data: Data(#"{"sent":true}"#.utf8))
        transport.route("/api/v1/auth/password/reset", data: accountJSON)
        let model = AuthViewModel()
        model.email = "lena@example.ch"
        await model.requestResetCode(environment: environment)
        XCTAssertTrue(model.resetCodeSent)
        XCTAssertNil(model.errorMessage)

        model.resetCode = "123 456"
        model.newPassword = "neues-passwort"
        XCTAssertTrue(model.canResetPassword)
        let done = await model.resetPassword(environment: environment)
        XCTAssertTrue(done)
        XCTAssertEqual(environment.keychain.token, "konto-token")
    }

    func testWelcomeAndSignInFormsRender() async throws {
        try await render(WelcomeView {}, for: .milliseconds(1200), snapshot: "welcome")
        try await render(AuthSheet(mode: .register), snapshot: "konto-erstellen")
        try await render(AuthSheet(mode: .login))
        try await render(NavigationStack { PasswordResetView(email: "lena@example.ch") {} })
    }

    func testOnboardingStepsRenderWithTheirPhotos() async throws {
        try await render(OnboardingView(onBack: {}), for: .milliseconds(900), snapshot: "onboarding-start")

        let activity = OnboardingViewModel()
        activity.step = .activity
        activity.activity = .moderate
        try await render(OnboardingView(model: activity), snapshot: "onboarding-aktivitaet")

        let plan = OnboardingViewModel()
        plan.consentGiven = true
        plan.heightText = "168"
        plan.weightText = "62"
        plan.step = .goal
        plan.next()
        XCTAssertEqual(plan.step, .plan)
        XCTAssertNotNil(plan.calorieGoal)
        try await render(OnboardingView(model: plan), snapshot: "onboarding-vorschlag")
        try await render(OnboardingView(model: { let body = OnboardingViewModel(); body.step = .body; return body }()))
        // Jeder Schritt hat sein Foto im Asset-Katalog.
        for name in ["WelcomeHero", "OnboardingWelcome", "OnboardingBody", "OnboardingActivity", "OnboardingGoal", "OnboardingPlan"] {
            XCTAssertNotNil(UIImage(named: name), name)
        }
    }

    // MARK: - Erfolge

    func testReachingTheWaterGoalUnlocksAndQueuesACelebration() throws {
        completeOnboarding()
        let center = environment.achievements
        center.evaluate()
        XCTAssertNil(center.current, "Ohne Daten gibt es nichts zu feiern")

        store.context.insert(WaterEntryRecord(day: Day.today(), amountMl: 2000))
        environment.sync.localDataChanged()

        XCTAssertEqual(center.current?.key, "water_goal_first")
        let record = try XCTUnwrap(store.achievements().first)
        XCTAssertEqual(record.key, "water_goal_first")
        XCTAssertFalse(record.celebrated)
        XCTAssertTrue(try store.hasPendingOperation(entity: .achievement, id: record.id))

        center.dismissCurrent()
        XCTAssertNil(center.current)
        XCTAssertTrue(record.celebrated)
        // Ein weiterer Schluck Wasser feiert nicht noch einmal.
        store.context.insert(WaterEntryRecord(day: Day.today(), amountMl: 250))
        environment.sync.localDataChanged()
        XCTAssertNil(center.current)
        XCTAssertEqual(store.achievements().count, 1)
    }

    func testAchievementFromTheServerReplacesTheLocalDuplicateWithoutCelebration() throws {
        completeOnboarding()
        let localID = try XCTUnwrap(store.unlockAchievement(key: "first_meal")).id
        store.save()
        let serverID = UUID()
        try store.upsertFromServer(.achievement(
            AchievementDTO(id: serverID, deletedAt: nil, rev: "7", key: "first_meal", unlockedAt: Date(timeIntervalSince1970: 1_795_000_000))
        ))
        try store.commit()

        XCTAssertEqual(store.achievements().map(\.id), [serverID])
        XCTAssertNil(store.achievement(id: localID))
        XCTAssertTrue(try XCTUnwrap(store.achievement(id: serverID)).celebrated)
        // Ein Abgleich schaltet stumm frei, was schon verdient war.
        store.context.insert(WaterEntryRecord(day: Day.today(), amountMl: 2000))
        store.save()
        environment.achievements.evaluate(celebrate: false)
        XCTAssertNil(environment.achievements.current)
        XCTAssertTrue(store.achievements().contains { $0.key == "water_goal_first" && $0.celebrated })
    }

    func testAchievementRemovedByTheServerIsNotUnlockedAgain() throws {
        completeOnboarding()
        store.context.insert(WaterEntryRecord(day: Day.today(), amountMl: 2000))
        store.save()
        environment.achievements.evaluate(celebrate: false)
        let record = try XCTUnwrap(store.achievements().first { $0.key == "water_goal_first" })

        // Die Moderation entfernt den Erfolg: Die Zeile bleibt als Merker.
        try store.deleteFromServer(entity: .achievement, id: record.id)
        try store.commit()
        environment.achievements.evaluate()

        XCTAssertEqual(store.achievements().filter { $0.key == "water_goal_first" }.map(\.id), [record.id])
        XCTAssertTrue(record.revoked)
        XCTAssertNil(environment.achievements.current)
        // Stellt der Server ihn wieder her, zählt er wieder.
        try store.upsertFromServer(.achievement(
            AchievementDTO(id: record.id, deletedAt: nil, rev: "9", key: "water_goal_first", unlockedAt: record.unlockedAt)
        ))
        XCTAssertFalse(record.revoked)
    }

    func testAchievementViewsRender() async throws {
        completeOnboarding()
        store.unlockAchievement(key: "water_goal_first", celebrated: true)
        store.unlockAchievement(key: "workouts_10", celebrated: true)
        store.save()
        let definition = try XCTUnwrap(AchievementCatalog.definition(for: "water_goal_first"))
        try await render(
            CelebrationOverlay(definition: definition, onShare: {}, onDismiss: {})
                .background(Color(.systemBackground)),
            for: .milliseconds(1500), snapshot: "erfolg"
        )
        try await render(NavigationStack { AchievementsView() }, snapshot: "plaketten")
        try await render(AchievementShareView(definition: definition))
    }

    // MARK: - Folgen, Stories, Wettkämpfe

    private let miaID = "22222222-2222-4222-8222-222222222222"
    private let meID = "11111111-1111-4111-8111-111111111111"
    private let duelID = "33333333-3333-4333-8333-333333333333"

    private var duelJSON: String {
        let today = Day.today()
        return """
        {"id":"\(duelID)","createdAt":"2026-11-28T08:00:00.000Z","metric":"WORKOUTS",
        "startDate":"\(today.adding(days: -2).value)","endDate":"\(today.adding(days: 4).value)","status":"ACTIVE",
        "creator":{"user":{"id":"\(meID)","displayName":"Lena","avatarId":null},"score":3},
        "opponent":{"user":{"id":"\(miaID)","displayName":"Mia","avatarId":null},"score":2},
        "winnerId":null,"isTie":false,"mine":"creator"}
        """
    }

    private func postJSON(id: String, author: String, name: String, kind: String, payload: String, duel: Bool = false) -> String {
        let now = ISO8601DateFormatter().string(from: Date().addingTimeInterval(-1800))
        return """
        {"id":"\(id)","createdAt":"\(now)","kind":"\(kind)","text":"Geschafft!","imageId":null,"payload":\(payload),
        "challengeId":null,"duelId":\(duel ? "\"\(duelID)\"" : "null"),
        "author":{"id":"\(author)","displayName":"\(name)","avatarId":null},
        "mine":false,"likeCount":4,"commentCount":0,"likedByMe":false}
        """
    }

    private func routeSocialServer() {
        environment.keychain.setToken("konto-token")
        let now = ISO8601DateFormatter().string(from: Date().addingTimeInterval(-1800))
        let badge = postJSON(
            id: "44444444-4444-4444-8444-444444444444", author: miaID, name: "Mia",
            kind: "ACHIEVEMENT", payload: #"{"key":"water_goal_first","title":"Erstes Wasserziel"}"#
        )
        let duelPost = postJSON(
            id: "55555555-5555-4555-8555-555555555555", author: miaID, name: "Mia",
            kind: "DUEL", payload: #"{"metric":"WORKOUTS","creatorScore":3,"opponentScore":2}"#, duel: true
        )
        transport.route("/api/v1/stories/seen", status: 204)
        transport.route("/api/v1/stories", data: Data("""
        {"scope":"following","groups":[
        {"id":"duel:\(duelID)","authors":[{"id":"\(meID)","displayName":"Lena","avatarId":null},
        {"id":"\(miaID)","displayName":"Mia","avatarId":null}],"duel":\(duelJSON),"seen":false,"latestAt":"\(now)","items":[\(duelPost)]},
        {"id":"user:\(miaID)","authors":[{"id":"\(miaID)","displayName":"Mia","avatarId":null}],
        "duel":null,"seen":false,"latestAt":"\(now)","items":[\(badge)]}]}
        """.utf8))
        transport.route("/follow", data: Data(#"{"followedByMe":true,"followerCount":8}"#.utf8))
        transport.route("users/search", data: Data("""
        {"users":[{"id":"\(miaID)","displayName":"Mia","avatarId":null,"followedByMe":false}]}
        """.utf8))
        transport.route("/api/v1/me/following", data: Data(#"{"users":[]}"#.utf8))
        transport.route("/api/v1/users/\(miaID)", data: Data("""
        {"user":{"id":"\(miaID)","displayName":"Mia","avatarId":null,"followerCount":7,"followingCount":3,"postCount":12,
        "followedByMe":false,"followsMe":true,"blockedByMe":false,
        "achievements":[{"key":"water_goal_first","unlockedAt":"2026-11-20T10:00:00.000Z"},
        {"key":"first_workout","unlockedAt":"2026-11-21T10:00:00.000Z"},{"key":"unbekannt_neu","unlockedAt":"2026-11-22T10:00:00.000Z"}]}}
        """.utf8))
        transport.route("/api/v1/duels", data: Data("{\"duels\":[\(duelJSON)]}".utf8))
    }

    func testStoriesFollowingAndDuelsAgainstTheServerContract() async throws {
        completeOnboarding()
        // Ohne Mitteilungen fragt das Folgen nicht nach der Erlaubnis (im Test gäbe es niemanden, der antwortet).
        store.profile().pushScope = .off
        store.profile().storyScope = .everyone
        store.save()
        routeSocialServer()

        let stories = StoriesViewModel()
        await stories.load(environment: environment)
        XCTAssertEqual(stories.groups.map(\.title), ["Lena & Mia", "Mia"])
        XCTAssertEqual(stories.groups.first?.duel?.leader?.user.displayName, "Lena")
        let request = try XCTUnwrap(transport.requests.last { $0.url?.path == "/api/v1/stories" })
        XCTAssertEqual(request.url?.query, "scope=everyone&today=\(Day.today().value)")
        stories.markSeen(stories.groups[1], environment: environment)
        XCTAssertTrue(stories.groups[1].seen)
        try await waitUntil { self.transport.requests.contains { $0.url?.path == "/api/v1/stories/seen" } }

        let people = PeopleViewModel(environment: environment)
        await people.loadFollowing()
        people.query = "Mi"
        try await waitUntil { !people.results.isEmpty }
        await people.setFollowing(people.results[0], true)
        XCTAssertEqual(people.following.map(\.displayName), ["Mia"])
        XCTAssertTrue(people.results[0].followedByMe)
        XCTAssertTrue(transport.requests.contains { $0.httpMethod == "PUT" && $0.url?.path.hasSuffix("/follow") == true })

        let duels = DuelsViewModel()
        await duels.load(environment: environment)
        XCTAssertEqual(duels.running.count, 1)
        XCTAssertTrue(duels.invitations.isEmpty)
        XCTAssertEqual(DuelText.standing(duels.duels[0]), "Du führst")
        // Was andere sehen (geteiltes Bild, Beitragstext), nennt den Namen.
        XCTAssertEqual(DuelText.standing(duels.duels[0], personal: false), "Lena führt")
    }

    func testSocialViewsRender() async throws {
        completeOnboarding()
        let profile = store.profile()
        profile.displayName = "Lena"
        profile.pushScope = .off
        store.save()
        routeSocialServer()

        try await render(TodayView(), for: .milliseconds(1500), snapshot: "heute-stories")

        let stories = StoriesViewModel()
        await stories.load(environment: environment)
        try await render(
            StoryViewer(groups: stories.groups, startIndex: 0, onSeen: { _ in }), for: .milliseconds(900), snapshot: "story-wettkampf"
        )
        try await render(StoryViewer(groups: stories.groups, startIndex: 1, onSeen: { _ in }), snapshot: "story-erfolg")

        let mia = try XCTUnwrap(UUID(uuidString: miaID))
        try await render(
            NavigationStack { UserProfileView(userID: mia, fallbackName: "Mia") }, for: .milliseconds(900), snapshot: "profil-person"
        )
        try await render(PeopleSearchView())

        let duels = DuelsViewModel()
        try await render(NavigationStack { DuelList(model: duels) }, for: .milliseconds(900), snapshot: "wettkaempfe")
        let duel = try XCTUnwrap(UUID(uuidString: duelID))
        try await render(NavigationStack { DuelDetailView(duelID: duel, model: duels) }, snapshot: "wettkampf")
        try await render(NewDuelView(opponent: PostAuthor(id: mia, displayName: "Mia")))
        try await render(Form { CommunitySettingsSection(profile: profile) }, snapshot: "community-einstellungen")
        try await render(CommunityView())
    }

    // MARK: - Ansichten rendern (führt ihre @Query-Abfragen wirklich aus)

    func testFoodSearchSheetRenders() async throws {
        completeOnboarding()
        insertFood("Apfel", lastUsedAt: Date())
        insertFood("Eigenes Müesli", source: .custom, owned: true)
        store.context.insert(RecipeRecord(name: "Birchermüesli", servings: 2))
        store.save()
        try await render(FoodSearchView(meal: .lunch, day: Day.today()))
    }

    func testMainScreensRender() async throws {
        completeOnboarding()
        let food = insertFood("Apfel", lastUsedAt: Date())
        let entry = FoodEntryRecord(
            day: Day.today(), meal: .breakfast, foodName: food.name, grams: 100,
            totals: NutrientTotals(kcal: 52, proteinG: 0.3, carbsG: 14, fatG: 0.2)
        )
        entry.foodID = food.id
        store.context.insert(entry)
        store.context.insert(WaterEntryRecord(day: Day.today(), amountMl: 250))
        store.context.insert(WeightEntryRecord(day: Day.today(), weightKg: 72.5))
        let workout = WorkoutRecord(name: "Ganzkörper", day: Day.today(), startedAt: Date())
        store.context.insert(workout)
        let exercise = WorkoutExerciseRecord(workoutID: workout.id, exerciseID: nil, exerciseName: "Kniebeuge", position: 0)
        store.context.insert(exercise)
        store.context.insert(
            ExerciseSetRecord(workoutExerciseID: exercise.id, workoutID: workout.id, position: 0, reps: 8, weightKg: 41.25)
        )
        store.save()

        try await render(TodayView(), for: .milliseconds(1200), snapshot: "heute")
        try await render(FoodDiaryView())
        try await render(TrainingView())
        try await render(ProgressScreen())
        try await render(ProfileView())
    }

    // MARK: - Outbox und Abgleich über LocalStore

    func testOutboxKeepsOrderAndRemovesProcessedOperations() throws {
        completeOnboarding()
        let food = insertFood("Eigenes Müesli", source: .custom, owned: true)
        store.markChanged(.food, id: food.id)
        let water = WaterEntryRecord(day: Day.today(), amountMl: 250)
        store.context.insert(water)
        store.markChanged(.waterEntry, id: water.id)
        store.markDeleted(.weightEntry, id: UUID())
        store.save()

        XCTAssertEqual(store.pendingCount, 3)
        XCTAssertTrue(try store.hasPendingOperation(entity: .waterEntry, id: water.id))
        XCTAssertFalse(try store.hasPendingOperation(entity: .waterEntry, id: UUID()))
        let operations = try store.pendingOperations(limit: 10)
        XCTAssertEqual(operations.map(\.entity), [.food, .waterEntry, .weightEntry])
        XCTAssertEqual(try store.pendingOperations(limit: 2).count, 2)

        try store.removeOperations(Array(operations.prefix(2).map(\.id)))
        try store.commit()
        XCTAssertEqual(try store.pendingOperations(limit: 10).map(\.entity), [.weightEntry])
    }

    func testCurrentRecordsForEveryEntity() throws {
        completeOnboarding()
        let own = insertFood("Eigenes Müesli", source: .custom, owned: true)
        let global = insertFood("Apfel")
        let recipe = RecipeRecord(name: "Birchermüesli", servings: 2)
        store.context.insert(recipe)
        let ingredient = RecipeIngredientRecord(recipeID: recipe.id, foodID: own.id, grams: 80, position: 0)
        store.context.insert(ingredient)
        let entry = FoodEntryRecord(
            day: Day.today(), meal: .breakfast, foodName: own.name, grams: 100,
            totals: NutrientTotals(kcal: 52, proteinG: 0.3, carbsG: 14, fatG: 0.2)
        )
        store.context.insert(entry)
        let water = WaterEntryRecord(day: Day.today(), amountMl: 250)
        store.context.insert(water)
        let weight = WeightEntryRecord(day: Day.today(), weightKg: 72.5)
        store.context.insert(weight)
        let workout = WorkoutRecord(name: "Ganzkörper", day: Day.today(), startedAt: Date())
        store.context.insert(workout)
        let exercise = WorkoutExerciseRecord(workoutID: workout.id, exerciseID: nil, exerciseName: "Kniebeuge", position: 0)
        store.context.insert(exercise)
        let set = ExerciseSetRecord(workoutExerciseID: exercise.id, workoutID: workout.id, position: 0, reps: 8, weightKg: 41.25)
        store.context.insert(set)
        store.save()

        XCTAssertNotNil(try store.currentRecord(entity: .profile, id: store.profile().id))
        XCTAssertNotNil(try store.currentRecord(entity: .food, id: own.id))
        // Globale Lebensmittel gehören nicht der Person und werden nie gesendet.
        XCTAssertNil(try store.currentRecord(entity: .food, id: global.id))
        XCTAssertNotNil(try store.currentRecord(entity: .recipe, id: recipe.id))
        XCTAssertNotNil(try store.currentRecord(entity: .recipeIngredient, id: ingredient.id))
        XCTAssertNotNil(try store.currentRecord(entity: .foodEntry, id: entry.id))
        XCTAssertNotNil(try store.currentRecord(entity: .waterEntry, id: water.id))
        XCTAssertNotNil(try store.currentRecord(entity: .weightEntry, id: weight.id))
        XCTAssertNotNil(try store.currentRecord(entity: .workout, id: workout.id))
        XCTAssertNotNil(try store.currentRecord(entity: .workoutExercise, id: exercise.id))
        XCTAssertNotNil(try store.currentRecord(entity: .exerciseSet, id: set.id))
        XCTAssertNil(try store.currentRecord(entity: .workout, id: UUID()))
        XCTAssertEqual(store.ingredients(recipeID: recipe.id).count, 1)
        XCTAssertEqual(store.exercises(workoutID: workout.id).count, 1)
        XCTAssertEqual(store.sets(workoutExerciseID: exercise.id).count, 1)
    }

    func testServerRowsAreAppliedAndRemoved() throws {
        completeOnboarding()
        var food = insertFood("Apfel").dto
        food.id = UUID()
        food.name = "Haferflocken"
        try store.upsertFromServer(.food(food))
        try store.saveCursor("42")
        try store.commit()
        XCTAssertEqual(store.food(id: food.id)?.name, "Haferflocken")
        XCTAssertEqual(try store.loadCursor(), "42")
        XCTAssertEqual(store.searchFoods("hafer").count, 1)

        try store.deleteFromServer(entity: .food, id: food.id)
        try store.commit()
        XCTAssertNil(store.food(id: food.id))
    }

    func testSyncPushesTheOutboxAndPullsServerChanges() async throws {
        completeOnboarding()
        let food = insertFood("Eigenes Müesli", source: .custom, owned: true)
        store.markChanged(.food, id: food.id)
        let water = WaterEntryRecord(day: Day.today(), amountMl: 250)
        store.context.insert(water)
        store.markChanged(.waterEntry, id: water.id)
        store.markDeleted(.weightEntry, id: UUID())
        store.save()

        // Der Server liefert beim Pull ein vom Admin angelegtes Lebensmittel.
        let transport = LoopbackTransport()
        var changes = PullResponse.Changes()
        var adminFood = food.dto
        adminFood.id = UUID()
        adminFood.owned = false
        adminFood.source = FoodSource.admin.rawValue
        adminFood.name = "Haferflocken"
        changes.foods = [adminFood]
        transport.page = PullResponse(cursor: "42", hasMore: false, changes: changes)

        let engine = SyncEngine(store: store, transport: transport)
        let report = try await engine.sync()

        XCTAssertEqual(report.pushed, 3)
        XCTAssertEqual(transport.pushed.count, 3)
        XCTAssertEqual(store.pendingCount, 0)
        XCTAssertEqual(try store.loadCursor(), "42")
        XCTAssertEqual(store.food(id: adminFood.id)?.name, "Haferflocken")
    }

    func testEnqueueEverythingAndWipe() throws {
        completeOnboarding()
        insertFood("Eigenes Müesli", source: .custom, owned: true)
        insertFood("Apfel")
        store.context.insert(WaterEntryRecord(day: Day.today(), amountMl: 250))
        store.save()

        store.enqueueEverything()
        store.save()
        // Profil, eigenes Lebensmittel und Wasser; das globale Lebensmittel nicht.
        XCTAssertEqual(store.pendingCount, 3)

        store.wipePersonalData()
        XCTAssertEqual(store.pendingCount, 0)
        XCTAssertEqual(try store.context.fetchCount(FetchDescriptor<FoodRecord>()), 0)
        XCTAssertEqual(try store.context.fetchCount(FetchDescriptor<WaterEntryRecord>()), 0)
    }
}

/// Abgleich ohne Netzwerk: nimmt jede Änderung an und liefert eine feste Seite.
private final class LoopbackTransport: SyncTransport, @unchecked Sendable {
    var pushed: [PushChange] = []
    var page = PullResponse(cursor: "1", hasMore: false, changes: PullResponse.Changes())

    func push(_ changes: [PushChange]) async throws -> [PushResult] {
        pushed += changes
        return changes.map { PushResult(entity: $0.entity, id: $0.id, status: .applied, code: nil, message: nil) }
    }

    func pull(cursor: String, limit: Int) async throws -> PullResponse {
        page
    }
}
#endif
