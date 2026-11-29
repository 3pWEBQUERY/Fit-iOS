import Foundation
import Security

/// Legt das Zugangstoken des Gerätekontos im Schlüsselbund ab. Es bleibt auf
/// diesem Gerät (kein iCloud-Schlüsselbund) und ist nach dem ersten Entsperren
/// verfügbar, damit der Sync auch im Hintergrund funktioniert.
final class KeychainStore: @unchecked Sendable {
    private let service: String
    private let account = "device-token"
    private let lock = NSLock()
    private var cached: String?
    private var loaded = false

    init(service: String = Bundle.main.bundleIdentifier ?? "ch.3pwebquery.fit") {
        self.service = service
    }

    private var baseQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    enum Lookup: Equatable {
        case token(String)
        /// Es ist sicher kein Token abgelegt.
        case missing
        /// Der Schlüsselbund ist gerade nicht lesbar (z. B. Gerät noch gesperrt).
        case unavailable
    }

    /// Liest das Token. Nur eindeutige Ergebnisse werden zwischengespeichert,
    /// damit ein vorübergehend gesperrter Schlüsselbund nicht wie «kein Konto» aussieht.
    func lookup() -> Lookup {
        lock.lock()
        defer { lock.unlock() }
        if loaded { return cached.map(Lookup.token) ?? .missing }
        var query = baseQuery
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecSuccess, let data = item as? Data, let value = String(data: data, encoding: .utf8), !value.isEmpty {
            cached = value
            loaded = true
            return .token(value)
        }
        if status == errSecItemNotFound {
            cached = nil
            loaded = true
            return .missing
        }
        return .unavailable
    }

    var token: String? {
        if case .token(let value) = lookup() { return value }
        return nil
    }

    @discardableResult
    func setToken(_ token: String?) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        SecItemDelete(baseQuery as CFDictionary)
        cached = token
        loaded = true
        guard let token else { return true }
        var attributes = baseQuery
        attributes[kSecValueData as String] = Data(token.utf8)
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(attributes as CFDictionary, nil) == errSecSuccess
    }
}
