import XCTest
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
#if canImport(Fit)
@testable import Fit
#else
@testable import FitCore
#endif

/// Decoding gegen aufgezeichnete Antworten von Open Food Facts.
final class OpenFoodFactsTests: XCTestCase {
    func testDecodesProductWithFullNutrients() throws {
        let data = try Fixtures.data("off-product-3017620422003")
        let product = try XCTUnwrap(OpenFoodFactsDecoder.decodeProduct(data, barcode: "3017620422003"))
        XCTAssertEqual(product.barcode, "3017620422003")
        XCTAssertEqual(product.name, "Nutella")
        XCTAssertEqual(product.brand, "Ferrero")
        XCTAssertEqual(product.quantity, "400 g e")
        XCTAssertEqual(product.per100g.kcal, 539)
        XCTAssertEqual(product.per100g.proteinG, 6.3)
        XCTAssertEqual(product.per100g.carbsG, 57.5)
        XCTAssertEqual(product.per100g.sugarG, 56.3)
        XCTAssertEqual(product.per100g.fatG, 30.9)
        XCTAssertEqual(product.per100g.saturatedFatG, 10.6)
        XCTAssertEqual(product.per100g.fiberG, 0)
        XCTAssertEqual(product.per100g.saltG, 0.107)
    }

    func testDecodesProductWithMissingNutrients() throws {
        // Mineralwasser: weder Brennwert noch Makros hinterlegt.
        let data = try Fixtures.data("off-product-7610200337450")
        let product = try XCTUnwrap(OpenFoodFactsDecoder.decodeProduct(data, barcode: "7610200337450"))
        // Der deutsche Produktname hat Vorrang vor dem allgemeinen.
        XCTAssertEqual(product.name, "Wasser")
        XCTAssertEqual(product.brand, "M-Budget")
        XCTAssertNil(product.per100g.kcal)
        XCTAssertNil(product.per100g.proteinG)
        XCTAssertNil(product.per100g.carbsG)
        XCTAssertNil(product.per100g.fatG)
        XCTAssertEqual(product.per100g.saltG, 0.00175)
        XCTAssertFalse(product.per100g.hasCoreValues)
        XCTAssertNil(product.servingSizeG)
    }

    func testDecodesServingQuantityGivenAsNumber() throws {
        let data = try Fixtures.data("off-product-7613035974685")
        let product = try XCTUnwrap(OpenFoodFactsDecoder.decodeProduct(data, barcode: "7613035974685"))
        XCTAssertEqual(product.servingSizeG, 1000)
        XCTAssertEqual(product.servingLabel, "1L")
        XCTAssertEqual(product.brand, "Nestlé")
    }

    func testUnknownProductIsNil() throws {
        let data = try Fixtures.data("off-product-not-found")
        XCTAssertNil(try OpenFoodFactsDecoder.decodeProduct(data, barcode: "0000000000000"))
    }

    func testToleratesStringsAndFallsBackToKilojoulesAndSodium() throws {
        let json = """
        {"status":1,"code":"12345678","product":{"product_name":"  Testriegel ","brands":"Marke A, Marke B",
        "serving_quantity":"35,5","nutriments":{"energy-kj_100g":"1674","proteins_100g":"7.5","fat_100g":null,
        "carbohydrates_100g":-3,"sodium_100g":0.4,"sugars_100g":"viel"}}}
        """
        let product = try XCTUnwrap(OpenFoodFactsDecoder.decodeProduct(Data(json.utf8), barcode: "12345678"))
        XCTAssertEqual(product.name, "Testriegel")
        XCTAssertEqual(product.brand, "Marke A")
        XCTAssertEqual(product.servingSizeG, 35.5)
        XCTAssertEqual(product.per100g.kcal, 400)
        XCTAssertEqual(product.per100g.proteinG, 7.5)
        XCTAssertNil(product.per100g.fatG)
        XCTAssertNil(product.per100g.carbsG, "Negative Werte gelten als unbekannt")
        XCTAssertNil(product.per100g.sugarG, "Nicht lesbare Werte gelten als unbekannt")
        XCTAssertEqual(product.per100g.saltG, 1.0)
    }

    func testProductWithoutNameIsRejected() throws {
        let json = #"{"status":1,"code":"12345678","product":{"product_name":"","nutriments":{}}}"#
        XCTAssertNil(try OpenFoodFactsDecoder.decodeProduct(Data(json.utf8), barcode: "12345678"))
    }

    func testInvalidJSONThrows() {
        XCTAssertThrowsError(try OpenFoodFactsDecoder.decodeProduct(Data("<html>".utf8), barcode: "12345678")) { error in
            XCTAssertEqual(error as? OpenFoodFactsError, .invalidResponse)
        }
    }

    func testDecodesSearchResultsAndSkipsHitsWithoutName() throws {
        let data = try Fixtures.data("off-search-ovomaltine")
        let products = try OpenFoodFactsDecoder.decodeSearch(data)
        // Die Aufzeichnung enthält fünf Treffer, einer davon ohne Produktnamen.
        XCTAssertEqual(products.count, 4)
        let first = try XCTUnwrap(products.first)
        XCTAssertEqual(first.barcode, "7612100803042")
        XCTAssertEqual(first.brand, "ovomaltine")
        XCTAssertEqual(first.per100g.kcal, 514)
        XCTAssertTrue(products.allSatisfy { !$0.name.isEmpty })
    }

    func testSnapshotUsesDeterministicIDAndOFFSource() throws {
        let data = try Fixtures.data("off-product-3017620422003")
        let product = try XCTUnwrap(OpenFoodFactsDecoder.decodeProduct(data, barcode: "3017620422003"))
        let food = product.makeFood()
        XCTAssertEqual(food.id.apiString, "c631cc7f-ff56-59e0-a728-db3fe0481950")
        XCTAssertEqual(food.source, "OFF")
        XCTAssertEqual(food.barcode, "3017620422003")
        XCTAssertEqual(food.kcal, 539)
    }

    func testRequestsCarryUserAgentAndFields() async throws {
        let transport = StubTransport()
        transport.enqueue(data: try Fixtures.data("off-product-3017620422003"))
        let service = OpenFoodFactsService(transport: transport, userAgent: "Fit/1.0 (kontakt@example.ch)")
        _ = try await service.product(barcode: "3017620422003")

        let request = try XCTUnwrap(transport.requests.first)
        XCTAssertEqual(request.value(forHTTPHeaderField: "User-Agent"), "Fit/1.0 (kontakt@example.ch)")
        let url = try XCTUnwrap(request.url)
        XCTAssertEqual(url.host, "world.openfoodfacts.org")
        XCTAssertEqual(url.path, "/api/v2/product/3017620422003.json")
        XCTAssertTrue(url.query?.contains("fields=") ?? false)
        XCTAssertTrue(url.query?.contains("nutriments") ?? false)
    }

    func testSearchIsLimitedToTenPerMinute() async throws {
        let transport = StubTransport()
        let searchData = try Fixtures.data("off-search-ovomaltine")
        for _ in 0..<10 { transport.enqueue(data: searchData) }
        let clock = TestClock()
        let service = OpenFoodFactsService(transport: transport, userAgent: "Fit/1.0 (test)", now: { clock.now })

        for _ in 0..<10 {
            _ = try await service.search("ovomaltine")
            clock.advance(by: 1)
        }
        do {
            _ = try await service.search("ovomaltine")
            XCTFail("Die elfte Suche innerhalb einer Minute muss abgelehnt werden")
        } catch let error as OpenFoodFactsError {
            guard case .rateLimited(let retryAfter) = error else { return XCTFail("Falscher Fehler: \(error)") }
            XCTAssertEqual(retryAfter, 50)
        }
        XCTAssertEqual(transport.requests.count, 10, "Die abgelehnte Suche darf das Netz nicht erreichen")
        XCTAssertEqual(transport.requests.first?.url?.host, "search.openfoodfacts.org")

        // Nach Ablauf des Fensters ist wieder eine Suche möglich.
        clock.advance(by: 51)
        transport.enqueue(data: searchData)
        _ = try await service.search("ovomaltine")
        XCTAssertEqual(transport.requests.count, 11)
    }

    func testShortQueriesAndInvalidBarcodesNeverHitTheNetwork() async throws {
        let transport = StubTransport()
        let service = OpenFoodFactsService(transport: transport, userAgent: "Fit/1.0 (test)")
        let results = try await service.search(" a ")
        XCTAssertTrue(results.isEmpty)
        do {
            _ = try await service.product(barcode: "abc")
            XCTFail("Ungültiger Barcode muss abgelehnt werden")
        } catch {
            XCTAssertEqual(error as? OpenFoodFactsError, .invalidBarcode)
        }
        XCTAssertTrue(transport.requests.isEmpty)
    }
}

final class TestClock: @unchecked Sendable {
    private let lock = NSLock()
    private var current = Date(timeIntervalSince1970: 1_800_000_000)

    var now: Date { lock.withLock { current } }

    func advance(by seconds: TimeInterval) {
        lock.withLock { current = current.addingTimeInterval(seconds) }
    }
}
