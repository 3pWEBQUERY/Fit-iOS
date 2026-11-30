import Foundation

/// Kalendertag ohne Zeitzone im Format `JJJJ-MM-TT`, wie ihn die API überträgt.
struct Day: Hashable, Comparable, Codable, Sendable, CustomStringConvertible {
    let value: String

    init?(_ value: String) {
        guard Day.components(of: value) != nil else { return nil }
        self.value = value
    }

    init(year: Int, month: Int, day: Int) {
        self.value = String(format: "%04d-%02d-%02d", year, month, day)
    }

    /// Der Kalendertag, auf den `date` im angegebenen Kalender fällt.
    init(_ date: Date, calendar: Calendar = .current) {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        self.init(year: parts.year ?? 1970, month: parts.month ?? 1, day: parts.day ?? 1)
    }

    static func today(calendar: Calendar = .current, now: Date = Date()) -> Day {
        Day(now, calendar: calendar)
    }

    var description: String { value }

    static func < (lhs: Day, rhs: Day) -> Bool { lhs.value < rhs.value }

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        let raw = try container.decode(String.self)
        guard let day = Day(raw) else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Ungültiges Datum: \(raw)")
        }
        self = day
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(value)
    }

    private static func components(of value: String) -> (year: Int, month: Int, day: Int)? {
        let parts = value.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
              let year = Int(parts[0]), let month = Int(parts[1]), let day = Int(parts[2]),
              (1...12).contains(month), (1...31).contains(day)
        else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        guard let date = calendar.date(from: DateComponents(year: year, month: month, day: day)) else { return nil }
        let check = calendar.dateComponents([.year, .month, .day], from: date)
        guard check.year == year, check.month == month, check.day == day else { return nil }
        return (year, month, day)
    }

    /// Mittag dieses Tages im angegebenen Kalender (robust gegen Sommerzeit).
    func date(calendar: Calendar = .current) -> Date {
        let parts = Day.components(of: value) ?? (1970, 1, 1)
        let components = DateComponents(year: parts.year, month: parts.month, day: parts.day, hour: 12)
        return calendar.date(from: components) ?? Date(timeIntervalSince1970: 0)
    }

    func adding(days: Int) -> Day {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        let start = date(calendar: calendar)
        let shifted = calendar.date(byAdding: .day, value: days, to: start) ?? start
        return Day(shifted, calendar: calendar)
    }

    /// Anzahl Tage von `self` bis `other` (positiv, wenn `other` später liegt).
    func days(until other: Day) -> Int {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .gmt
        let from = date(calendar: calendar)
        let to = other.date(calendar: calendar)
        return calendar.dateComponents([.day], from: from, to: to).day ?? 0
    }

    /// Alle Tage von `self` bis einschliesslich `end`.
    func through(_ end: Day) -> [Day] {
        guard end >= self else { return [] }
        return (0...days(until: end)).map { adding(days: $0) }
    }
}
