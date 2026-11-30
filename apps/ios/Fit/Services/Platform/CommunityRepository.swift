import Foundation

/// Zugriff auf die Community. Die Views kennen nur dieses Protokoll.
protocol CommunityRepository: Sendable {
    func feed(cursor: String?) async throws -> FeedPage
    func createPost(_ post: NewPost) async throws -> PostDTO
    func deletePost(id: UUID) async throws
    func setLike(postID: UUID, liked: Bool) async throws -> LikeState
    func comments(postID: UUID) async throws -> [CommentDTO]
    func addComment(postID: UUID, text: String) async throws -> [CommentDTO]
    func deleteComment(id: UUID) async throws
    func challenges(today: Day) async throws -> [ChallengeDTO]
    func challenge(id: UUID) async throws -> ChallengeDTO
    func setParticipation(challengeID: UUID, joined: Bool) async throws -> ChallengeDTO
    func report(target: ReportTarget, id: UUID, reason: ReportReason, details: String?) async throws
    func blockedUsers() async throws -> [BlockedUser]
    func setBlocked(userID: UUID, blocked: Bool) async throws
}

/// Umsetzung gegen die eigene API.
struct APICommunityRepository: CommunityRepository {
    let api: APIClient

    func feed(cursor: String?) async throws -> FeedPage {
        try await api.feed(cursor: cursor)
    }

    func createPost(_ post: NewPost) async throws -> PostDTO {
        try await api.createPost(post)
    }

    func deletePost(id: UUID) async throws {
        try await api.deletePost(id: id)
    }

    func setLike(postID: UUID, liked: Bool) async throws -> LikeState {
        try await api.setLike(postID: postID, liked: liked)
    }

    func comments(postID: UUID) async throws -> [CommentDTO] {
        try await api.comments(postID: postID)
    }

    func addComment(postID: UUID, text: String) async throws -> [CommentDTO] {
        try await api.addComment(postID: postID, id: UUID(), text: text)
    }

    func deleteComment(id: UUID) async throws {
        try await api.deleteComment(id: id)
    }

    func challenges(today: Day) async throws -> [ChallengeDTO] {
        try await api.challenges(today: today)
    }

    func challenge(id: UUID) async throws -> ChallengeDTO {
        try await api.challenge(id: id)
    }

    func setParticipation(challengeID: UUID, joined: Bool) async throws -> ChallengeDTO {
        try await api.setParticipation(challengeID: challengeID, joined: joined)
    }

    func report(target: ReportTarget, id: UUID, reason: ReportReason, details: String?) async throws {
        try await api.report(NewReport(targetType: target, targetId: id, reason: reason, details: details))
    }

    func blockedUsers() async throws -> [BlockedUser] {
        try await api.blockedUsers()
    }

    func setBlocked(userID: UUID, blocked: Bool) async throws {
        try await api.setBlocked(userID: userID, blocked: blocked)
    }
}
