import Foundation
import Observation
import SwiftData

/// Suche nach Lebensmitteln. Beim Tippen wird nur die eigene API (und der
/// lokale Speicher) befragt. Open Food Facts erst nach ausdrücklichem Tipp
/// auf «In Open Food Facts suchen» oder nach einem Barcode-Scan.
@MainActor
@Observable
final class FoodSearchViewModel {
    enum BarcodeOutcome: Equatable {
        case found(UUID)
        case notFound(String)
        case failed(String)
    }

    var query = "" {
        didSet { if query != oldValue { scheduleSearch() } }
    }

    private(set) var results: [FoodDTO] = []
    private(set) var isSearching = false
    /// `true`, wenn die Treffer nur aus dem lokalen Speicher stammen.
    private(set) var isOfflineResult = false

    private(set) var offResults: [OpenFoodFactsProduct] = []
    private(set) var isSearchingOFF = false
    private(set) var offMessage: String?
    /// Suchbegriff, für den `offResults` gilt.
    private(set) var offQuery: String?

    private(set) var isResolvingBarcode = false

    private var searchTask: Task<Void, Never>?
    private let environment: AppEnvironment

    init(environment: AppEnvironment) {
        self.environment = environment
    }

    var trimmedQuery: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }
    var canSearchOFF: Bool { trimmedQuery.count >= 2 && !isSearchingOFF }

    // MARK: - Live-Suche (eigene Datenbank)

    private func scheduleSearch() {
        searchTask?.cancel()
        offResults = []
        offMessage = nil
        offQuery = nil
        let term = trimmedQuery
        guard term.count >= 2 else {
            results = []
            isSearching = false
            return
        }
        isSearching = true
        searchTask = Task { [weak self] in
            // Entprellen: erst suchen, wenn kurz nicht getippt wurde.
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            await self?.runSearch(term)
        }
    }

    private func runSearch(_ term: String) async {
        let local = localMatches(term)
        do {
            let remote = try await environment.api.searchFoods(term)
            guard !Task.isCancelled, term == trimmedQuery else { return }
            // Eigene, noch nicht synchronisierte Lebensmittel ergänzen.
            let remoteIDs = Set(remote.map(\.id))
            results = local.filter { !remoteIDs.contains($0.id) && $0.owned == true } + remote
            isOfflineResult = false
        } catch {
            guard !Task.isCancelled, term == trimmedQuery else { return }
            results = local
            isOfflineResult = true
        }
        isSearching = false
    }

    private func localMatches(_ term: String) -> [FoodDTO] {
        environment.store.searchFoods(term).map(\.dto)
    }

    // MARK: - Open Food Facts (nur auf ausdrücklichen Wunsch)

    func searchOpenFoodFacts() async {
        let term = trimmedQuery
        guard term.count >= 2 else { return }
        isSearchingOFF = true
        offMessage = nil
        defer { isSearchingOFF = false }
        do {
            let products = try await environment.openFoodFacts.search(term)
            offResults = products
            offQuery = term
            if products.isEmpty {
                offMessage = "Open Food Facts kennt dazu kein Produkt."
            }
        } catch let error as OpenFoodFactsError {
            switch error {
            case .rateLimited(let retryAfter):
                offMessage = "Zu viele Suchanfragen. Bitte warte \(Int(retryAfter)) Sekunden."
            default:
                offMessage = "Open Food Facts ist gerade nicht erreichbar. Versuche es später noch einmal."
            }
        } catch {
            offMessage = "Keine Verbindung. Open Food Facts braucht Internet."
        }
    }

    /// Speichert ein gewähltes OFF-Produkt als Lebensmittel mit Quelle OFF.
    func adopt(_ product: OpenFoodFactsProduct) -> FoodRecord {
        let record = environment.store.cacheFood(product.makeFood())
        environment.store.markChanged(.food, id: record.id)
        environment.sync.localDataChanged()
        return record
    }

    /// Wie `adopt`, lädt aber zuerst die Nährwerte nach, falls die Suche sie
    /// nicht mitgeliefert hat.
    func adoptWithDetails(_ product: OpenFoodFactsProduct) async -> FoodRecord {
        var chosen = product
        if product.per100g.kcal == nil,
           let complete = try? await environment.openFoodFacts.product(barcode: product.barcode) {
            chosen = complete
        }
        return adopt(chosen)
    }

    /// Übernimmt einen Treffer der eigenen Suche. Ist es ein unvollständiger
    /// OFF-Snapshot (keine Nährwerte oder Marke nur als Schlagwort), wird er
    /// vorher aus Open Food Facts aufgefrischt und der bessere Stand gespeichert.
    func adoptRefreshing(_ food: FoodDTO) async -> FoodRecord {
        if let product = await refreshedProduct(for: food) { return adopt(product) }
        return adopt(food)
    }

    /// Wie `adoptRefreshing`, für ein Lebensmittel aus dem lokalen Speicher.
    func refreshed(_ record: FoodRecord) async -> FoodRecord {
        if let product = await refreshedProduct(for: record.dto) { return adopt(product) }
        return record
    }

    private func refreshedProduct(for food: FoodDTO) async -> OpenFoodFactsProduct? {
        guard food.source == FoodSource.openFoodFacts.rawValue, food.verified != true,
              let barcode = food.barcode,
              food.kcal == nil || OpenFoodFactsDecoder.isBrandTag(food.brand)
        else { return nil }
        guard let product = try? await environment.openFoodFacts.product(barcode: barcode) else { return nil }
        return product
    }

    /// Übernimmt einen Treffer der eigenen Suche in den lokalen Speicher.
    func adopt(_ food: FoodDTO) -> FoodRecord {
        let record = environment.store.cacheFood(food)
        environment.store.save()
        return record
    }

    // MARK: - Barcode: zuerst eigene API, dann Open Food Facts

    func resolveBarcode(_ raw: String) async -> BarcodeOutcome {
        guard let barcode = Identifiers.normalizeBarcode(raw) else {
            return .failed("Das ist kein gültiger Barcode.")
        }
        isResolvingBarcode = true
        defer { isResolvingBarcode = false }

        // Lokal bekannt (auch offline nutzbar)?
        if let local = environment.store.food(barcode: barcode) {
            return .found(local.id)
        }
        do {
            if let known = try await environment.api.food(barcode: barcode) {
                return .found(adopt(known).id)
            }
            if let product = try await environment.openFoodFacts.product(barcode: barcode) {
                return .found(adopt(product).id)
            }
            return .notFound(barcode)
        } catch is URLError {
            return .failed("Keine Verbindung. Die Barcode-Suche braucht Internet.")
        } catch {
            return .failed("Die Barcode-Suche ist fehlgeschlagen. Versuche es noch einmal.")
        }
    }
}
