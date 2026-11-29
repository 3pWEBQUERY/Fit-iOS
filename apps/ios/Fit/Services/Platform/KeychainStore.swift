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

    var token: String? {
        lock.lock()
        defer { lock.unlock() }
        if loaded { return cached }
        var query = baseQuery
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecSuccess, let data = item as? Data {
            cached = String(data: data, encoding: .utf8)
        } else {
            cached = nil
        }
        loaded = true
        return cached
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
