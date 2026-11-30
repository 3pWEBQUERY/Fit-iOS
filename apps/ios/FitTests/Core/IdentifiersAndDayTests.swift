import XCTest
#if canImport(Fit)
@testable import Fit
#else
@testable import FitCore
#endif

final class IdentifiersAndDayTests: XCTestCase {
    func testSHA1KnownVectors() {
        func hex(_ text: String) -> String {
            SHA1.hash(Array(text.utf8)).map { String(format: "%02x", $0) }.joined()
        }
        XCTAssertEqual(hex(""), "da39a3ee5e6b4b0d3255bfef95601890afd80709")
        XCTAssertEqual(hex("abc"), "a9993e364706816aba3e25717850c26c9cd0d89d")
        XCTAssertEqual(
            hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            "84983e441c3bd26ebaae4aa1f95129e5e54670f1"
        )
    }

    func testUUIDv5MatchesSpecification() {
        let dns = UUID(uuidString: "6ba7b810-9dad-11d1-80b4-00c04fd430c8")!
        XCTAssertEqual(
            Identifiers.uuidV5(name: "www.example.com", namespace: dns).apiString,
            "2ed6657d-e927-568b-95e1-2665a8aea6a2"
        )
    }

    /// Die Werte stammen aus dem Backend (`offFoodId` in `src/lib/uuid.ts`).
    func testOffFoodIDMatchesBackend() {
        XCTAssertEqual(Identifiers.offFoodID(barcode: "7610200337450").apiString, "fbc4adb1-f1f7-5d68-9465-18c7b3c6ddff")
        XCTAssertEqual(Identifiers.offFoodID(barcode: "3017620422003").apiString, "c631cc7f-ff56-59e0-a728-db3fe0481950")
        XCTAssertEqual(Identifiers.uuidV5(name: "guide:genug-trinken").apiString, "851447eb-3922-57a0-acee-92ec563dadb0")
    }

    func testNormalizeBarcode() {
        XCTAssertEqual(Identifiers.normalizeBarcode("7610 2003-37450"), "7610200337450")
        XCTAssertEqual(Identifiers.normalizeBarcode("036000291452"), "0036000291452")
        XCTAssertEqual(Identifiers.normalizeBarcode("1234567"), "01234567")
        XCTAssertEqual(Identifiers.normalizeBarcode("12345678"), "12345678")
        XCTAssertNil(Identifiers.normalizeBarcode("abc"))
        XCTAssertNil(Identifiers.normalizeBarcode("12345"))
        XCTAssertNil(Identifiers.normalizeBarcode("123456789012345"))
    }

    func testDayParsingAndArithmetic() {
        XCTAssertNil(Day("2026-02-30"))
        XCTAssertNil(Day("29.11.2026"))
        XCTAssertNil(Day("2026-1-5"))
        let day = Day("2026-12-31")!
        XCTAssertEqual(day.adding(days: 1).value, "2027-01-01")
        XCTAssertEqual(Day("2028-02-28")!.adding(days: 1).value, "2028-02-29")
        XCTAssertEqual(Day("2026-11-23")!.days(until: Day("2026-11-29")!), 6)
        XCTAssertEqual(Day("2026-11-27")!.through(Day("2026-11-29")!).map(\.value), ["2026-11-27", "2026-11-28", "2026-11-29"])
        XCTAssertTrue(Day("2026-11-28")! < Day("2026-11-29")!)
    }

    func testDayUsesTheUsersCalendarDay() {
        var zurich = Calendar(identifier: .gregorian)
        zurich.timeZone = TimeZone(identifier: "Europe/Zurich")!
        // 23:30 UTC am 28.11. ist in Zürich bereits der 29.11.
        let lateEvening = ISO8601DateFormatter().date(from: "2026-11-28T23:30:00Z")!
        XCTAssertEqual(Day(lateEvening, calendar: zurich).value, "2026-11-29")
    }

    func testDayCodable() throws {
        struct Wrapper: Codable, Equatable { let date: Day }
        let data = try JSONEncoder().encode(Wrapper(date: Day("2026-11-29")!))
        XCTAssertEqual(String(decoding: data, as: UTF8.self), #"{"date":"2026-11-29"}"#)
        XCTAssertEqual(try JSONDecoder().decode(Wrapper.self, from: data), Wrapper(date: Day("2026-11-29")!))
        XCTAssertThrowsError(try JSONDecoder().decode(Wrapper.self, from: Data(#"{"date":"morgen"}"#.utf8)))
    }
}
