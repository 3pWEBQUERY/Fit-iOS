import CryptoKit
import Foundation

/// Einmalwert für «Mit Apple anmelden»: Apple erhält den SHA-256, der Server
/// den Rohwert und vergleicht beide.
struct AppleSignInNonce {
    let raw: String
    let hashed: String

    init() {
        let bytes = (0..<32).map { _ in UInt8.random(in: UInt8.min...UInt8.max) }
        raw = bytes.map { String(format: "%02x", $0) }.joined()
        hashed = SHA256.hash(data: Data(raw.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
