import Foundation

/// Antwort- und Anfrageformate der API ausserhalb der Synchronisation.

struct DeviceRegistration: Decodable, Sendable {
    let token: String
    let profile: ProfileDTO
    let privacyVersion: String
}

struct MeResponse: Decodable, Sendable {
    let profile: ProfileDTO
    let privacyVersion: String
}

struct AppleSignInResponse: Decodable, Sendable {
    enum Status: String, Decodable, Sendable {
        /// Apple-ID mit diesem Konto verknüpft.
        case linked
        /// In ein bereits gesichertes Konto gewechselt; `token` ist neu.
        case restored
        /// Neues Konto mit dieser Apple-ID angelegt (Anmeldung ohne Konto).
        case created
    }

    let status: Status
    let token: String?
    let profile: ProfileDTO
}

enum AppleSignInMode: String, Encodable, Sendable {
    case link
    case restore
}

struct UploadTicket: Decodable, Sendable {
    let mediaId: UUID
    let uploadUrl: URL
    let method: String
    let headers: [String: String]
    let expiresIn: Int
}

enum UploadPurpose: String, Encodable, Sendable {
    case foodEntry
    case food
    case recipe
    case post
}

struct MediaLink: Decodable, Sendable {
    let url: URL
    let expiresIn: Int
    let contentType: String
}

struct PostAuthor: Codable, Equatable, Hashable, Sendable {
    let id: UUID
    let displayName: String
}

/// Kennzahl auf einer Share-Card (Zahl, Text oder Wahrheitswert).
enum PayloadValue: Codable, Equatable, Hashable, Sendable {
    case number(Double)
    case text(String)
    case flag(Bool)

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let flag = try? container.decode(Bool.self) {
            self = .flag(flag)
        } else if let number = try? container.decode(Double.self) {
            self = .number(number)
        } else {
            self = .text(try container.decode(String.self))
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .number(let value): try container.encode(value)
        case .text(let value): try container.encode(value)
        case .flag(let value): try container.encode(value)
        }
    }
}

struct PostDTO: Decodable, Equatable, Identifiable, Hashable, Sendable {
    let id: UUID
    let createdAt: Date
    let kind: String
    let text: String?
    let imageId: UUID?
    let payload: [String: PayloadValue]?
    let challengeId: UUID?
    let author: PostAuthor
    let mine: Bool
    var likeCount: Int
    var commentCount: Int
    var likedByMe: Bool
}

struct FeedPage: Decodable, Sendable {
    let posts: [PostDTO]
    let nextCursor: String?
}

struct NewPost: Encodable, Sendable {
    let id: UUID
    let kind: PostKind
    let text: String?
    let imageId: UUID?
    let payload: [String: PayloadValue]?
    let challengeId: UUID?
}

struct LikeState: Decodable, Equatable, Sendable {
    let likedByMe: Bool
    let likeCount: Int
}

struct CommentDTO: Decodable, Equatable, Identifiable, Hashable, Sendable {
    let id: UUID
    let createdAt: Date
    let text: String
    let author: PostAuthor
    let mine: Bool
}

struct LeaderboardEntry: Decodable, Equatable, Identifiable, Hashable, Sendable {
    let userId: UUID
    let displayName: String
    let progress: Int
    let me: Bool

    var id: UUID { userId }
}

struct ChallengeDTO: Decodable, Equatable, Identifiable, Hashable, Sendable {
    let id: UUID
    let title: String
    let description: String
    let metric: String
    let target: Int
    let startDate: Day
    let endDate: Day
    let imageId: UUID?
    let participantCount: Int
    let joined: Bool
    let progress: Int
    let completed: Bool
    let leaderboard: [LeaderboardEntry]?
}

struct BlockedUser: Decodable, Equatable, Identifiable, Hashable, Sendable {
    let userId: UUID
    let displayName: String
    let createdAt: Date

    var id: UUID { userId }
}

struct NewReport: Encodable, Sendable {
    let targetType: ReportTarget
    let targetId: UUID
    let reason: ReportReason
    let details: String?
}
