import Foundation

/// Gleitendes Zeitfenster: höchstens `limit` Aktionen pro `window` Sekunden.
/// Schützt Open Food Facts vor zu vielen Suchanfragen.
struct SlidingWindowLimiter: Sendable {
    let limit: Int
    let window: TimeInterval
    private var timestamps: [Date] = []

    init(limit: Int, window: TimeInterval) {
        self.limit = limit
        self.window = window
    }

    /// Registriert eine Aktion, falls erlaubt. Sonst die Wartezeit in Sekunden.
    mutating func tryAcquire(now: Date = Date()) -> Result<Void, RateLimitExceeded> {
        timestamps.removeAll { now.timeIntervalSince($0) >= window }
        if timestamps.count >= limit, let oldest = timestamps.first {
            let wait = window - now.timeIntervalSince(oldest)
            return .failure(RateLimitExceeded(retryAfter: max(1, wait.rounded(.up))))
        }
        timestamps.append(now)
        return .success(())
    }
}

struct RateLimitExceeded: Error, Equatable, Sendable {
    /// Sekunden bis zur nächsten erlaubten Aktion.
    let retryAfter: TimeInterval
}
