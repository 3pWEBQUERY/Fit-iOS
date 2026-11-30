import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Fehlerantwort der API: `{ "error": { "code": "…", "message": "…" } }`.
struct APIError: Error, Equatable, Sendable, LocalizedError {
    let status: Int
    let code: String
    let message: String
    /// Sekunden bis zum nächsten Versuch (bei 429).
    let retryAfter: TimeInterval?

    var errorDescription: String? { message }

    var isUnauthorized: Bool { status == 401 }
    var isBlocked: Bool { code == "account_blocked" }
    var isNotFound: Bool { status == 404 }
}

enum APIClientError: Error, Equatable {
    /// Es ist kein Token vorhanden; zuerst ein Gerätekonto anlegen.
    case missingToken
    case invalidResponse
}

/// Zugriff auf die eigene REST-API (`/api/v1`). Reines Foundation, damit die
/// Anfragen ohne Gerät testbar sind.
final class APIClient: @unchecked Sendable {
    let baseURL: URL
    private let transport: HTTPTransport
    private let userAgent: String
    private let tokenProvider: @Sendable () -> String?
    private let encoder = JSONCoding.makeEncoder()
    private let decoder = JSONCoding.makeDecoder()

    init(
        baseURL: URL,
        transport: HTTPTransport,
        userAgent: String,
        tokenProvider: @escaping @Sendable () -> String?
    ) {
        self.baseURL = baseURL
        self.transport = transport
        self.userAgent = userAgent
        self.tokenProvider = tokenProvider
    }

    // MARK: - Anfragen

    private struct ErrorEnvelope: Decodable {
        struct Body: Decodable {
            let code: String
            let message: String
        }
        let error: Body
    }

    private struct NoBody: Encodable {}

    func makeRequest(
        _ method: String,
        _ path: String,
        query: [URLQueryItem] = [],
        body: Data? = nil,
        authorized: Bool = true
    ) throws -> URLRequest {
        guard var components = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false) else {
            throw APIClientError.invalidResponse
        }
        if !query.isEmpty { components.queryItems = query }
        guard let url = components.url else { throw APIClientError.invalidResponse }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 30
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if authorized {
            guard let token = tokenProvider(), !token.isEmpty else { throw APIClientError.missingToken }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    private func perform(_ request: URLRequest) async throws -> Data {
        let (data, response) = try await transport.send(request)
        guard (200..<300).contains(response.statusCode) else {
            let envelope = try? decoder.decode(ErrorEnvelope.self, from: data)
            let retryAfter = response.value(forHTTPHeaderField: "Retry-After").flatMap(TimeInterval.init)
            throw APIError(
                status: response.statusCode,
                code: envelope?.error.code ?? "http_\(response.statusCode)",
                message: envelope?.error.message ?? "Der Server hat mit Status \(response.statusCode) geantwortet.",
                retryAfter: retryAfter
            )
        }
        return data
    }

    private func send<Response: Decodable>(
        _ method: String,
        _ path: String,
        query: [URLQueryItem] = [],
        body: (any Encodable)? = nil,
        authorized: Bool = true
    ) async throws -> Response {
        let data = try await sendRaw(method, path, query: query, body: body, authorized: authorized)
        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw APIClientError.invalidResponse
        }
    }

    @discardableResult
    private func sendRaw(
        _ method: String,
        _ path: String,
        query: [URLQueryItem] = [],
        body: (any Encodable)? = nil,
        authorized: Bool = true
    ) async throws -> Data {
        let encoded = try body.map { try encoder.encode($0) }
        let request = try makeRequest(method, path, query: query, body: encoded, authorized: authorized)
        return try await perform(request)
    }

    // MARK: - Konto

    /// Legt beim ersten Start ein anonymes Konto an.
    func registerDevice() async throws -> DeviceRegistration {
        try await send("POST", "api/v1/auth/device", body: NoBody(), authorized: false)
    }

    func me() async throws -> MeResponse {
        try await send("GET", "api/v1/me")
    }

    // MARK: - Konto mit E-Mail und Passwort

    private struct Credentials: Encodable {
        let email: String
        let password: String
    }

    /// Neues Konto mit E-Mail und Passwort (ohne bestehendes Konto).
    func register(email: String, password: String) async throws -> DeviceRegistration {
        try await send(
            "POST", "api/v1/auth/register",
            body: Credentials(email: email, password: password), authorized: false
        )
    }

    /// Hängt E-Mail und Passwort an das angemeldete (anonyme) Konto.
    func addCredentials(email: String, password: String) async throws -> MeResponse {
        try await send("POST", "api/v1/auth/register", body: Credentials(email: email, password: password))
    }

    func login(email: String, password: String) async throws -> DeviceRegistration {
        try await send(
            "POST", "api/v1/auth/login",
            body: Credentials(email: email, password: password), authorized: false
        )
    }

    /// Fordert einen Code zum Zurücksetzen des Passworts an.
    func requestPasswordReset(email: String) async throws {
        struct Body: Encodable { let email: String }
        try await sendRaw("POST", "api/v1/auth/password/forgot", body: Body(email: email), authorized: false)
    }

    /// Setzt das Passwort mit dem Code aus der E-Mail und meldet das Gerät an.
    func resetPassword(email: String, code: String, password: String) async throws -> DeviceRegistration {
        struct Body: Encodable {
            let email: String
            let code: String
            let password: String
        }
        return try await send(
            "POST", "api/v1/auth/password/reset",
            body: Body(email: email, code: code, password: password), authorized: false
        )
    }

    /// «Mit Apple anmelden» ohne bestehendes Konto: meldet an oder legt ein Konto an.
    func signInWithApple(identityToken: String, nonce: String?) async throws -> AppleSignInResponse {
        struct Body: Encodable {
            let identityToken: String
            let nonce: String?
        }
        return try await send(
            "POST", "api/v1/auth/apple",
            body: Body(identityToken: identityToken, nonce: nonce), authorized: false
        )
    }

    func signInWithApple(identityToken: String, nonce: String?, mode: AppleSignInMode) async throws -> AppleSignInResponse {
        struct Body: Encodable {
            let identityToken: String
            let nonce: String?
            let mode: AppleSignInMode
        }
        return try await send(
            "POST", "api/v1/auth/apple",
            body: Body(identityToken: identityToken, nonce: nonce, mode: mode)
        )
    }

    func logout() async throws {
        try await sendRaw("POST", "api/v1/auth/logout", body: NoBody())
    }

    /// Löscht das Konto und alle Daten unwiderruflich.
    func deleteAccount() async throws {
        try await sendRaw("DELETE", "api/v1/me")
    }

    /// Alle eigenen Daten als JSON-Datei.
    func exportData() async throws -> Data {
        try await sendRaw("GET", "api/v1/me/export")
    }

    // MARK: - Sync

    func push(_ changes: [PushChange]) async throws -> [PushResult] {
        let response: PushResponse = try await send("POST", "api/v1/sync/push", body: PushRequest(changes: changes))
        return response.results
    }

    func pull(cursor: String, limit: Int) async throws -> PullResponse {
        try await send(
            "GET", "api/v1/sync/pull",
            query: [URLQueryItem(name: "cursor", value: cursor), URLQueryItem(name: "limit", value: String(limit))]
        )
    }

    // MARK: - Lebensmittel

    private struct FoodsEnvelope: Decodable { let foods: [FoodDTO] }
    private struct FoodEnvelope: Decodable { let food: FoodDTO }

    /// Live-Suche in der eigenen Datenbank.
    func searchFoods(_ query: String, limit: Int = 25) async throws -> [FoodDTO] {
        let envelope: FoodsEnvelope = try await send(
            "GET", "api/v1/foods/search",
            query: [URLQueryItem(name: "q", value: query), URLQueryItem(name: "limit", value: String(limit))]
        )
        return envelope.foods
    }

    /// Barcode-Suche in der eigenen Datenbank; `nil`, wenn unbekannt.
    func food(barcode: String) async throws -> FoodDTO? {
        do {
            let envelope: FoodEnvelope = try await send("GET", "api/v1/foods/barcode/\(barcode)")
            return envelope.food
        } catch let error as APIError where error.isNotFound {
            return nil
        }
    }

    /// Speichert ein eigenes Lebensmittel oder einen OFF-Snapshot.
    func saveFood(_ food: FoodDTO) async throws -> FoodDTO {
        let envelope: FoodEnvelope = try await send("POST", "api/v1/foods", body: food)
        return envelope.food
    }

    // MARK: - Bilder

    func presignUpload(contentType: String, sizeBytes: Int, purpose: UploadPurpose, mediaID: UUID) async throws -> UploadTicket {
        struct Body: Encodable {
            let contentType: String
            let sizeBytes: Int
            let purpose: UploadPurpose
            let mediaId: String
        }
        return try await send(
            "POST", "api/v1/uploads/presign",
            body: Body(contentType: contentType, sizeBytes: sizeBytes, purpose: purpose, mediaId: mediaID.apiString)
        )
    }

    func confirmUpload(mediaID: UUID) async throws {
        struct Body: Encodable { let mediaId: String }
        try await sendRaw("POST", "api/v1/uploads/confirm", body: Body(mediaId: mediaID.apiString))
    }

    /// Kurzlebige signierte URL eines Bildes.
    func mediaLink(id: UUID) async throws -> MediaLink {
        try await send(
            "GET", "api/media/\(id.apiString)",
            query: [URLQueryItem(name: "format", value: "json")]
        )
    }

    // MARK: - Folgen und Profile

    private struct UserEnvelope: Decodable { let user: UserProfileDTO }
    private struct UsersEnvelope: Decodable { let users: [UserSummary] }

    func user(id: UUID) async throws -> UserProfileDTO {
        let envelope: UserEnvelope = try await send("GET", "api/v1/users/\(id.apiString)")
        return envelope.user
    }

    func searchUsers(_ query: String, limit: Int = 20) async throws -> [UserSummary] {
        let envelope: UsersEnvelope = try await send(
            "GET", "api/v1/users/search",
            query: [URLQueryItem(name: "q", value: query), URLQueryItem(name: "limit", value: String(limit))]
        )
        return envelope.users
    }

    func setFollow(userID: UUID, following: Bool) async throws -> FollowState {
        try await send(following ? "PUT" : "DELETE", "api/v1/users/\(userID.apiString)/follow")
    }

    func following() async throws -> [UserSummary] {
        let envelope: UsersEnvelope = try await send("GET", "api/v1/me/following")
        return envelope.users
    }

    func followers() async throws -> [UserSummary] {
        let envelope: UsersEnvelope = try await send("GET", "api/v1/me/followers")
        return envelope.users
    }

    // MARK: - Stories

    /// Stories der letzten 24 Stunden. Ohne `scope` gilt die Einstellung im Profil.
    /// - Parameter today: Kalendertag der App, für den Stand von Wettkämpfen in den Stories.
    func stories(scope: StoryScope? = nil, today: Day? = nil) async throws -> StoriesResponse {
        var query = scope.map { [URLQueryItem(name: "scope", value: $0.queryValue)] } ?? []
        if let today { query.append(URLQueryItem(name: "today", value: today.value)) }
        return try await send("GET", "api/v1/stories", query: query)
    }

    func markStoriesSeen(postIDs: [UUID]) async throws {
        struct Body: Encodable { let postIds: [String] }
        guard !postIDs.isEmpty else { return }
        try await sendRaw("POST", "api/v1/stories/seen", body: Body(postIds: postIDs.prefix(50).map(\.apiString)))
    }

    // MARK: - Wettkämpfe

    private struct DuelEnvelope: Decodable { let duel: DuelDTO }
    private struct DuelsEnvelope: Decodable { let duels: [DuelDTO] }

    func duels(today: Day) async throws -> [DuelDTO] {
        let envelope: DuelsEnvelope = try await send(
            "GET", "api/v1/duels", query: [URLQueryItem(name: "today", value: today.value)]
        )
        return envelope.duels
    }

    func duel(id: UUID, today: Day) async throws -> DuelDTO {
        let envelope: DuelEnvelope = try await send(
            "GET", "api/v1/duels/\(id.apiString)", query: [URLQueryItem(name: "today", value: today.value)]
        )
        return envelope.duel
    }

    func createDuel(_ duel: NewDuel) async throws -> DuelDTO {
        let envelope: DuelEnvelope = try await send("POST", "api/v1/duels", body: duel)
        return envelope.duel
    }

    func respondToDuel(id: UUID, accept: Bool) async throws -> DuelDTO {
        let envelope: DuelEnvelope = try await send(
            "POST", "api/v1/duels/\(id.apiString)/\(accept ? "accept" : "decline")", body: NoBody()
        )
        return envelope.duel
    }

    func cancelDuel(id: UUID) async throws {
        try await sendRaw("DELETE", "api/v1/duels/\(id.apiString)")
    }

    // MARK: - Mitteilungen

    private struct PushDeviceBody: Encodable {
        let token: String
        let environment: PushEnvironment?
    }

    func registerPushDevice(token: String, environment: PushEnvironment) async throws {
        try await sendRaw("PUT", "api/v1/push/device", body: PushDeviceBody(token: token, environment: environment))
    }

    func unregisterPushDevice(token: String) async throws {
        try await sendRaw("DELETE", "api/v1/push/device", body: PushDeviceBody(token: token, environment: nil))
    }

    // MARK: - Community

    func feed(cursor: String?, challengeID: UUID? = nil) async throws -> FeedPage {
        var query: [URLQueryItem] = []
        if let cursor { query.append(URLQueryItem(name: "cursor", value: cursor)) }
        if let challengeID { query.append(URLQueryItem(name: "challengeId", value: challengeID.apiString)) }
        return try await send("GET", "api/v1/posts", query: query)
    }

    private struct PostEnvelope: Decodable { let post: PostDTO }
    private struct CommentsEnvelope: Decodable { let comments: [CommentDTO] }
    private struct ChallengesEnvelope: Decodable { let challenges: [ChallengeDTO] }
    private struct ChallengeEnvelope: Decodable { let challenge: ChallengeDTO }
    private struct BlocksEnvelope: Decodable { let blocks: [BlockedUser] }

    func createPost(_ post: NewPost) async throws -> PostDTO {
        let envelope: PostEnvelope = try await send("POST", "api/v1/posts", body: post)
        return envelope.post
    }

    func deletePost(id: UUID) async throws {
        try await sendRaw("DELETE", "api/v1/posts/\(id.apiString)")
    }

    func setLike(postID: UUID, liked: Bool) async throws -> LikeState {
        try await send(liked ? "PUT" : "DELETE", "api/v1/posts/\(postID.apiString)/like")
    }

    func comments(postID: UUID) async throws -> [CommentDTO] {
        let envelope: CommentsEnvelope = try await send("GET", "api/v1/posts/\(postID.apiString)/comments")
        return envelope.comments
    }

    func addComment(postID: UUID, id: UUID, text: String) async throws -> [CommentDTO] {
        struct Body: Encodable {
            let id: String
            let text: String
        }
        let envelope: CommentsEnvelope = try await send(
            "POST", "api/v1/posts/\(postID.apiString)/comments",
            body: Body(id: id.apiString, text: text)
        )
        return envelope.comments
    }

    func deleteComment(id: UUID) async throws {
        try await sendRaw("DELETE", "api/v1/comments/\(id.apiString)")
    }

    func challenges(today: Day) async throws -> [ChallengeDTO] {
        let envelope: ChallengesEnvelope = try await send(
            "GET", "api/v1/challenges",
            query: [URLQueryItem(name: "today", value: today.value)]
        )
        return envelope.challenges
    }

    func challenge(id: UUID) async throws -> ChallengeDTO {
        let envelope: ChallengeEnvelope = try await send("GET", "api/v1/challenges/\(id.apiString)")
        return envelope.challenge
    }

    func setParticipation(challengeID: UUID, joined: Bool) async throws -> ChallengeDTO {
        let envelope: ChallengeEnvelope = try await send(
            joined ? "PUT" : "DELETE", "api/v1/challenges/\(challengeID.apiString)/participation"
        )
        return envelope.challenge
    }

    func report(_ report: NewReport) async throws {
        try await sendRaw("POST", "api/v1/reports", body: report)
    }

    func blockedUsers() async throws -> [BlockedUser] {
        let envelope: BlocksEnvelope = try await send("GET", "api/v1/blocks")
        return envelope.blocks
    }

    func setBlocked(userID: UUID, blocked: Bool) async throws {
        try await sendRaw(blocked ? "PUT" : "DELETE", "api/v1/blocks/\(userID.apiString)")
    }
}
