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
    case avatar
}

struct MediaLink: Decodable, Sendable {
    let url: URL
    let expiresIn: Int
    let contentType: String
}

struct PostAuthor: Codable, Equatable, Hashable, Identifiable, Sendable {
    let id: UUID
    let displayName: String
    /// Profilbild (Medien-ID) oder `nil`.
    var avatarId: UUID? = nil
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
    /// Wettkampf, zu dem der Beitrag gehört.
    var duelId: UUID? = nil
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
    var duelId: UUID? = nil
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

// MARK: - Folgen, Stories, Wettkämpfe

/// Person in Listen (Suche, Gefolgte, Follower).
struct UserSummary: Decodable, Equatable, Identifiable, Hashable, Sendable {
    let id: UUID
    let displayName: String
    var avatarId: UUID? = nil
    var followedByMe: Bool

    var author: PostAuthor { PostAuthor(id: id, displayName: displayName, avatarId: avatarId) }
}

/// Öffentliches Profil einer Person.
struct UserProfileDTO: Decodable, Equatable, Identifiable, Sendable {
    struct Badge: Decodable, Equatable, Sendable {
        let key: String
        let unlockedAt: Date
    }

    let id: UUID
    let displayName: String
    var avatarId: UUID? = nil
    var followerCount: Int
    let followingCount: Int
    let postCount: Int
    var followedByMe: Bool
    let followsMe: Bool
    let blockedByMe: Bool
    let achievements: [Badge]
}

struct FollowState: Decodable, Equatable, Sendable {
    let followedByMe: Bool
    let followerCount: Int
}

/// Wessen Stories und Mitteilungen jemand sehen möchte.
enum StoryScope: String, Codable, CaseIterable, Identifiable, Sendable {
    case following = "FOLLOWING"
    case everyone = "EVERYONE"

    var id: String { rawValue }
    /// Schreibweise im Query-Parameter.
    var queryValue: String { rawValue.lowercased() }
    var title: String { self == .following ? "Nur Gefolgte" : "Alle" }
}

enum PushScope: String, Codable, CaseIterable, Identifiable, Sendable {
    case off = "OFF"
    case following = "FOLLOWING"
    case everyone = "EVERYONE"

    var id: String { rawValue }
    var title: String {
        switch self {
        case .off: return "Aus"
        case .following: return "Nur Gefolgte"
        case .everyone: return "Alle"
        }
    }
}

/// Eine Seite eines Wettkampfs zu zweit.
struct DuelSide: Decodable, Equatable, Hashable, Sendable {
    let user: PostAuthor
    let score: Double
}

struct DuelDTO: Decodable, Equatable, Identifiable, Hashable, Sendable {
    enum Status: String, Sendable {
        case pending = "PENDING"
        case active = "ACTIVE"
        case declined = "DECLINED"
        case cancelled = "CANCELLED"
        case finished = "FINISHED"
    }

    let id: UUID
    let createdAt: Date
    let metric: String
    let startDate: Day
    let endDate: Day
    /// Roh vom Server; unbekannte Werte gelten als beendet-ähnlich (siehe `state`).
    let status: String
    let creator: DuelSide
    let opponent: DuelSide
    let winnerId: UUID?
    let isTie: Bool
    /// `creator`, `opponent` oder `nil`, wenn man nicht teilnimmt.
    let mine: String?

    var state: Status? { Status(rawValue: status) }
    var challengeMetric: ChallengeMetric? { ChallengeMetric(rawValue: metric) }
    var isIncomingInvitation: Bool { state == .pending && mine == "opponent" }

    /// Eigene Seite und die der anderen Person; `nil` als Zuschauerin oder Zuschauer.
    var sides: (me: DuelSide, other: DuelSide)? {
        switch mine {
        case "creator": return (creator, opponent)
        case "opponent": return (opponent, creator)
        default: return nil
        }
    }

    /// Wer führt bzw. gewonnen hat; `nil` bei Gleichstand oder vor dem Start.
    var leader: DuelSide? {
        guard state == .active || state == .finished, creator.score != opponent.score else { return nil }
        return creator.score > opponent.score ? creator : opponent
    }
}

struct NewDuel: Encodable, Sendable {
    let id: UUID
    let opponentId: UUID
    let metric: ChallengeMetric
    let startDate: Day
    let endDate: Day
}

/// Stories einer Person oder eines Wettkampfs (zwei Personen) der letzten 24 Stunden.
struct StoryGroup: Decodable, Equatable, Identifiable, Hashable, Sendable {
    let id: String
    let authors: [PostAuthor]
    let duel: DuelDTO?
    var seen: Bool
    let latestAt: Date
    let items: [PostDTO]

    var title: String {
        authors.map(\.displayName).joined(separator: " & ")
    }
}

struct StoriesResponse: Decodable, Sendable {
    let scope: String
    let groups: [StoryGroup]
}

enum PushEnvironment: String, Encodable, Sendable {
    case sandbox
    case production
}
