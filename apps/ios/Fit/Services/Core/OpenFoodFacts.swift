import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Ein Produkt aus Open Food Facts, reduziert auf das, was die App braucht.
/// Alle Nährwerte sind optional: Die Datenbank wird von Freiwilligen gepflegt
/// und ist oft unvollständig.
struct OpenFoodFactsProduct: Equatable, Sendable, Identifiable {
    let barcode: String
    let name: String
    let brand: String?
    let quantity: String?
    let servingSizeG: Double?
    let servingLabel: String?
    let per100g: NutrientsPer100g

    var id: String { barcode }

    /// Snapshot für die eigene Datenbank (Quelle OFF, ID aus dem Barcode).
    func makeFood() -> FoodDTO {
        FoodDTO(
            id: Identifiers.offFoodID(barcode: barcode),
            deletedAt: nil,
            rev: nil,
            owned: false,
            source: FoodSource.openFoodFacts.rawValue,
            barcode: barcode,
            name: name,
            brand: brand,
            servingSizeG: servingSizeG,
            servingLabel: servingLabel,
            kcal: per100g.kcal,
            proteinG: per100g.proteinG,
            carbsG: per100g.carbsG,
            sugarG: per100g.sugarG,
            fatG: per100g.fatG,
            saturatedFatG: per100g.saturatedFatG,
            fiberG: per100g.fiberG,
            saltG: per100g.saltG,
            imageId: nil,
            verified: false
        )
    }
}

/// Zahl, die Open Food Facts mal als Zahl, mal als String liefert.
private struct LenientDouble: Decodable {
    let value: Double?

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            value = nil
        } else if let number = try? container.decode(Double.self) {
            value = number.isFinite ? number : nil
        } else if let text = try? container.decode(String.self) {
            let parsed = Double(text.replacingOccurrences(of: ",", with: ".").trimmingCharacters(in: .whitespaces))
            value = (parsed?.isFinite ?? false) ? parsed : nil
        } else {
            value = nil
        }
    }
}

/// Text oder Liste von Texten. Die Produkt-API liefert Marken als Text
/// («K-Classic, Kaufland»), die Volltextsuche als Liste von Schlagwörtern
/// («xx:k-classic»).
private struct LenientStringList: Decodable {
    let values: [String]

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let list = try? container.decode([String].self) {
            values = list.map(Self.readableTag)
        } else if let text = try? container.decode(String.self) {
            values = text.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        } else {
            values = []
        }
    }

    /// Macht aus einem Schlagwort wie «xx:k-classic» einen lesbaren Namen
    /// («K Classic»). Normal geschriebene Namen bleiben unverändert.
    static func readableTag(_ raw: String) -> String {
        var text = raw.trimmingCharacters(in: .whitespaces)
        // Sprachpräfix der Taxonomie («xx:», «en:», «de:») entfernen.
        let parts = text.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
        if parts.count == 2, parts[0].count == 2, parts[0].allSatisfy({ $0.isLetter && $0.isLowercase }) {
            text = String(parts[1])
        }
        // Nur reine Schlagwörter (klein geschrieben) umformen.
        guard text == text.lowercased() else { return text }
        return text
            .split(separator: "-")
            .map { $0.prefix(1).uppercased() + $0.dropFirst() }
            .joined(separator: " ")
    }
}

private struct RawProduct: Decodable {
    struct Nutriments: Decodable {
        let kcal: LenientDouble?
        let energyKJ: LenientDouble?
        let proteins: LenientDouble?
        let carbohydrates: LenientDouble?
        let sugars: LenientDouble?
        let fat: LenientDouble?
        let saturatedFat: LenientDouble?
        let fiber: LenientDouble?
        let salt: LenientDouble?
        let sodium: LenientDouble?

        enum CodingKeys: String, CodingKey {
            case kcal = "energy-kcal_100g"
            case energyKJ = "energy-kj_100g"
            case proteins = "proteins_100g"
            case carbohydrates = "carbohydrates_100g"
            case sugars = "sugars_100g"
            case fat = "fat_100g"
            case saturatedFat = "saturated-fat_100g"
            case fiber = "fiber_100g"
            case salt = "salt_100g"
            case sodium = "sodium_100g"
        }
    }

    let code: String?
    let productName: String?
    let productNameDE: String?
    let genericNameDE: String?
    let brands: LenientStringList?
    let quantity: String?
    let servingSize: String?
    let servingQuantity: LenientDouble?
    let nutriments: Nutriments?

    enum CodingKeys: String, CodingKey {
        case code
        case productName = "product_name"
        case productNameDE = "product_name_de"
        case genericNameDE = "generic_name_de"
        case brands
        case quantity
        case servingSize = "serving_size"
        case servingQuantity = "serving_quantity"
        case nutriments
    }

    func makeProduct(fallbackBarcode: String?) -> OpenFoodFactsProduct? {
        let rawCode = code ?? fallbackBarcode ?? ""
        guard let barcode = Identifiers.normalizeBarcode(rawCode) else { return nil }
        let candidates = [productNameDE, productName, genericNameDE]
        guard let name = candidates
            .compactMap({ $0?.trimmingCharacters(in: .whitespacesAndNewlines) })
            .first(where: { !$0.isEmpty })
        else { return nil }

        let brandList = brands?.values.filter { !$0.isEmpty } ?? []
        let positive: (Double?) -> Double? = { value in
            guard let value, value >= 0 else { return nil }
            return value
        }
        var kcal = positive(nutriments?.kcal?.value)
        if kcal == nil, let kilojoules = positive(nutriments?.energyKJ?.value) {
            kcal = (kilojoules / 4.184).rounded()
        }
        var salt = positive(nutriments?.salt?.value)
        if salt == nil, let sodium = positive(nutriments?.sodium?.value) {
            salt = sodium * 2.5
        }
        let serving = positive(servingQuantity?.value)

        return OpenFoodFactsProduct(
            barcode: barcode,
            name: String(name.prefix(200)),
            brand: brandList.first.map { String($0.prefix(200)) },
            quantity: quantity?.trimmingCharacters(in: .whitespaces).nilIfEmpty,
            servingSizeG: (serving ?? 0) > 0 ? serving : nil,
            servingLabel: servingSize?.trimmingCharacters(in: .whitespaces).nilIfEmpty.map { String($0.prefix(80)) },
            per100g: NutrientsPer100g(
                kcal: kcal,
                proteinG: positive(nutriments?.proteins?.value),
                carbsG: positive(nutriments?.carbohydrates?.value),
                sugarG: positive(nutriments?.sugars?.value),
                fatG: positive(nutriments?.fat?.value),
                saturatedFatG: positive(nutriments?.saturatedFat?.value),
                fiberG: positive(nutriments?.fiber?.value),
                saltG: salt
            )
        )
    }
}

private extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}

enum OpenFoodFactsError: Error, Equatable {
    case invalidBarcode
    case rateLimited(retryAfter: TimeInterval)
    case unavailable(status: Int)
    case invalidResponse
}

/// Decoding der Antworten von Open Food Facts (ohne Netzwerk testbar).
enum OpenFoodFactsDecoder {
    /// `true` für ein Schlagwort der Taxonomie wie «xx:k-classic», wie es der
    /// Suchindex statt eines Markennamens liefert.
    static func isBrandTag(_ brand: String?) -> Bool {
        guard let brand else { return false }
        let parts = brand.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
        return parts.count == 2 && parts[0].count == 2 && parts[0].allSatisfy { $0.isLetter && $0.isLowercase }
    }

    /// Marke zur Anzeige: Schlagwörter werden lesbar («K Classic»), echte
    /// Namen bleiben unverändert.
    static func readableBrand(_ brand: String?) -> String? {
        guard let brand, !brand.isEmpty else { return nil }
        return isBrandTag(brand) ? LenientStringList.readableTag(brand) : brand
    }

    private struct ProductEnvelope: Decodable {
        let status: Int?
        let code: String?
        let product: RawProduct?
    }

    private struct SearchEnvelope: Decodable {
        let hits: [RawProduct]
    }

    /// Antwort von `/api/v2/product/{barcode}.json`. `nil` = Produkt unbekannt.
    static func decodeProduct(_ data: Data, barcode: String) throws -> OpenFoodFactsProduct? {
        guard let envelope = try? JSONDecoder().decode(ProductEnvelope.self, from: data) else {
            throw OpenFoodFactsError.invalidResponse
        }
        guard envelope.status == 1, let raw = envelope.product else { return nil }
        return raw.makeProduct(fallbackBarcode: envelope.code ?? barcode)
    }

    /// Antwort der Volltextsuche (Search-a-licious). Treffer ohne Namen oder
    /// ohne gültigen Barcode werden ausgelassen. Der Suchindex enthält oft
    /// keine Nährwerte und Marken nur als Schlagwort; die vollständigen Daten
    /// holt `OpenFoodFactsService.search` danach über die Produkt-API.
    static func decodeSearch(_ data: Data) throws -> [OpenFoodFactsProduct] {
        guard let envelope = try? JSONDecoder().decode(SearchEnvelope.self, from: data) else {
            throw OpenFoodFactsError.invalidResponse
        }
        var seen = Set<String>()
        return envelope.hits.compactMap { $0.makeProduct(fallbackBarcode: nil) }.filter { seen.insert($0.barcode).inserted }
    }
}

/// Zugriff auf Open Food Facts. Wird nur nach ausdrücklicher Aktion der
/// Nutzerin oder des Nutzers aufgerufen (Barcode-Scan, «In Open Food Facts
/// suchen»), nie beim Tippen.
actor OpenFoodFactsService {
    static let productFields = [
        "code", "product_name", "product_name_de", "generic_name_de", "brands",
        "quantity", "serving_size", "serving_quantity", "nutriments",
    ]

    private let transport: HTTPTransport
    private let userAgent: String
    private var searchLimiter = SlidingWindowLimiter(limit: 10, window: 60)
    /// Open Food Facts erlaubt 100 Produktabfragen pro Minute; die App bleibt darunter.
    private var productLimiter = SlidingWindowLimiter(limit: 90, window: 60)
    /// Treffer pro Suche. Jeder Treffer kostet danach eine Produktabfrage.
    static let searchPageSize = 10
    private let now: @Sendable () -> Date

    /// - Parameter userAgent: z. B. `Fit/1.0 (kontakt@example.ch)`, wie von
    ///   Open Food Facts verlangt.
    init(transport: HTTPTransport, userAgent: String, now: @escaping @Sendable () -> Date = { Date() }) {
        self.transport = transport
        self.userAgent = userAgent
        self.now = now
    }

    static func productURL(barcode: String) -> URL {
        var components = URLComponents(string: "https://world.openfoodfacts.org/api/v2/product/\(barcode).json")!
        components.queryItems = [URLQueryItem(name: "fields", value: productFields.joined(separator: ","))]
        return components.url!
    }

    static func searchURL(query: String, pageSize: Int = searchPageSize) -> URL {
        var components = URLComponents(string: "https://search.openfoodfacts.org/search")!
        components.queryItems = [
            URLQueryItem(name: "q", value: query),
            URLQueryItem(name: "langs", value: "de"),
            URLQueryItem(name: "page_size", value: String(pageSize)),
            URLQueryItem(name: "fields", value: productFields.joined(separator: ",")),
        ]
        return components.url!
    }

    private func request(_ url: URL) -> URLRequest {
        var request = URLRequest(url: url)
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.timeoutInterval = 15
        return request
    }

    /// Produkt zu einem Barcode oder `nil`, wenn Open Food Facts es nicht kennt.
    func product(barcode rawBarcode: String) async throws -> OpenFoodFactsProduct? {
        guard let barcode = Identifiers.normalizeBarcode(rawBarcode) else {
            throw OpenFoodFactsError.invalidBarcode
        }
        let (data, response) = try await transport.send(request(Self.productURL(barcode: barcode)))
        if response.statusCode == 404 { return nil }
        guard (200..<300).contains(response.statusCode) else {
            throw OpenFoodFactsError.unavailable(status: response.statusCode)
        }
        return try OpenFoodFactsDecoder.decodeProduct(data, barcode: barcode)
    }

    /// Volltextsuche. Höchstens 10 Anfragen pro Minute.
    func search(_ query: String) async throws -> [OpenFoodFactsProduct] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard term.count >= 2 else { return [] }
        if case .failure(let exceeded) = searchLimiter.tryAcquire(now: now()) {
            throw OpenFoodFactsError.rateLimited(retryAfter: exceeded.retryAfter)
        }
        let (data, response) = try await transport.send(request(Self.searchURL(query: term)))
        guard (200..<300).contains(response.statusCode) else {
            throw OpenFoodFactsError.unavailable(status: response.statusCode)
        }
        let hits = try OpenFoodFactsDecoder.decodeSearch(data)
        return await withDetails(hits)
    }

    /// Ergänzt die Treffer der Volltextsuche um Nährwerte und Markennamen aus
    /// der Produkt-API (eine Abfrage pro Treffer, gleichzeitig). Treffer, deren
    /// Abfrage scheitert oder das Kontingent überschreitet, bleiben unverändert.
    private func withDetails(_ hits: [OpenFoodFactsProduct]) async -> [OpenFoodFactsProduct] {
        var requests: [(barcode: String, request: URLRequest)] = []
        for hit in hits {
            guard case .success = productLimiter.tryAcquire(now: now()) else { break }
            requests.append((hit.barcode, request(Self.productURL(barcode: hit.barcode))))
        }
        guard !requests.isEmpty else { return hits }

        let transport = self.transport
        let details = await withTaskGroup(of: (String, OpenFoodFactsProduct?).self) { group in
            for item in requests {
                group.addTask {
                    guard let (data, response) = try? await transport.send(item.request),
                          (200..<300).contains(response.statusCode),
                          let decoded = try? OpenFoodFactsDecoder.decodeProduct(data, barcode: item.barcode)
                    else { return (item.barcode, nil) }
                    return (item.barcode, decoded)
                }
            }
            var found: [String: OpenFoodFactsProduct] = [:]
            for await (barcode, product) in group {
                if let product { found[barcode] = product }
            }
            return found
        }
        return hits.map { details[$0.barcode] ?? $0 }
    }
}
