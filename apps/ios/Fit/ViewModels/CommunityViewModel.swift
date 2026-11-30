import Foundation
import Observation

/// Feed und Challenges der Community.
@MainActor
@Observable
final class CommunityViewModel {
    enum Phase: Equatable {
        case loading
        case loaded
        case failed(String)
    }

    private(set) var posts: [PostDTO] = []
    private(set) var feedPhase: Phase = .loading
    private(set) var nextCursor: String?
    private(set) var isLoadingMore = false

    private(set) var challenges: [ChallengeDTO] = []
    private(set) var challengePhase: Phase = .loading

    var actionError: String?

    private let repository: CommunityRepository

    init(repository: CommunityRepository) {
        self.repository = repository
    }

    static func message(for error: Error) -> String {
        if let api = error as? APIError {
            return api.isBlocked ? "Dein Konto wurde gesperrt. Die Community ist nicht verfügbar." : api.message
        }
        if error is URLError { return "Keine Verbindung. Die Community braucht Internet." }
        if case APIClientError.missingToken = error {
            return "Die App ist noch nicht mit dem Server verbunden. Versuche es gleich noch einmal."
        }
        return "Das hat nicht geklappt. Versuche es noch einmal."
    }

    // MARK: - Feed

    func loadFeed() async {
        if posts.isEmpty { feedPhase = .loading }
        do {
            let page = try await repository.feed(cursor: nil)
            posts = page.posts
            nextCursor = page.nextCursor
            feedPhase = .loaded
        } catch {
            if posts.isEmpty { feedPhase = .failed(Self.message(for: error)) } else { actionError = Self.message(for: error) }
        }
    }

    func loadMoreIfNeeded(current post: PostDTO) async {
        guard let cursor = nextCursor, !isLoadingMore, post.id == posts.last?.id else { return }
        isLoadingMore = true
        defer { isLoadingMore = false }
        do {
            let page = try await repository.feed(cursor: cursor)
            let known = Set(posts.map(\.id))
            posts += page.posts.filter { !known.contains($0.id) }
            nextCursor = page.nextCursor
        } catch {
            actionError = Self.message(for: error)
        }
    }

    func insert(_ post: PostDTO) {
        posts.removeAll { $0.id == post.id }
        posts.insert(post, at: 0)
        feedPhase = .loaded
    }

    /// «Gefällt mir» sofort anzeigen und bei einem Fehler zurücknehmen.
    func toggleLike(_ post: PostDTO) async {
        guard let index = posts.firstIndex(where: { $0.id == post.id }) else { return }
        let liked = !posts[index].likedByMe
        posts[index].likedByMe = liked
        posts[index].likeCount += liked ? 1 : -1
        Haptics.tap()
        do {
            let state = try await repository.setLike(postID: post.id, liked: liked)
            if let current = posts.firstIndex(where: { $0.id == post.id }) {
                posts[current].likedByMe = state.likedByMe
                posts[current].likeCount = state.likeCount
            }
        } catch {
            if let current = posts.firstIndex(where: { $0.id == post.id }) {
                posts[current].likedByMe = !liked
                posts[current].likeCount += liked ? -1 : 1
            }
            actionError = Self.message(for: error)
        }
    }

    func commentCountChanged(postID: UUID, count: Int) {
        if let index = posts.firstIndex(where: { $0.id == postID }) {
            posts[index].commentCount = count
        }
    }

    func delete(_ post: PostDTO) async {
        do {
            try await repository.deletePost(id: post.id)
            posts.removeAll { $0.id == post.id }
        } catch {
            actionError = Self.message(for: error)
        }
    }

    func report(target: ReportTarget, id: UUID, reason: ReportReason, details: String) async -> Bool {
        let trimmed = details.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try await repository.report(target: target, id: id, reason: reason, details: trimmed.isEmpty ? nil : trimmed)
            return true
        } catch {
            actionError = Self.message(for: error)
            return false
        }
    }

    /// Blockiert ein Konto; seine Beiträge verschwinden sofort aus dem Feed.
    func block(userID: UUID) async {
        do {
            try await repository.setBlocked(userID: userID, blocked: true)
            posts.removeAll { $0.author.id == userID }
        } catch {
            actionError = Self.message(for: error)
        }
    }

    // MARK: - Challenges

    func loadChallenges() async {
        if challenges.isEmpty { challengePhase = .loading }
        do {
            challenges = try await repository.challenges(today: Day.today())
            challengePhase = .loaded
        } catch {
            if challenges.isEmpty {
                challengePhase = .failed(Self.message(for: error))
            } else {
                actionError = Self.message(for: error)
            }
        }
    }

    func loadChallenge(id: UUID) async throws -> ChallengeDTO {
        try await repository.challenge(id: id)
    }

    func setParticipation(_ challenge: ChallengeDTO, joined: Bool) async -> ChallengeDTO? {
        do {
            let updated = try await repository.setParticipation(challengeID: challenge.id, joined: joined)
            if let index = challenges.firstIndex(where: { $0.id == challenge.id }) {
                challenges[index] = updated
            }
            if joined { Haptics.success() }
            return updated
        } catch {
            actionError = Self.message(for: error)
            return nil
        }
    }

    // MARK: - Kommentare

    func comments(postID: UUID) async throws -> [CommentDTO] {
        try await repository.comments(postID: postID)
    }

    func addComment(postID: UUID, text: String) async throws -> [CommentDTO] {
        try await repository.addComment(postID: postID, text: text)
    }

    func deleteComment(id: UUID) async throws {
        try await repository.deleteComment(id: id)
    }
}
