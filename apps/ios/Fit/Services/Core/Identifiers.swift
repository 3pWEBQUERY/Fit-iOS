import Foundation

/// SHA-1 nach FIPS 180-4. Nur für UUID Version 5 (keine Sicherheitsfunktion).
/// Eigene Implementierung, damit die Logik ohne CryptoKit testbar bleibt.
enum SHA1 {
    static func hash(_ message: [UInt8]) -> [UInt8] {
        var h0: UInt32 = 0x6745_2301
        var h1: UInt32 = 0xEFCD_AB89
        var h2: UInt32 = 0x98BA_DCFE
        var h3: UInt32 = 0x1032_5476
        var h4: UInt32 = 0xC3D2_E1F0

        var data = message
        let bitLength = UInt64(message.count) * 8
        data.append(0x80)
        while data.count % 64 != 56 { data.append(0) }
        for shift in stride(from: 56, through: 0, by: -8) {
            data.append(UInt8((bitLength >> UInt64(shift)) & 0xFF))
        }

        for chunkStart in stride(from: 0, to: data.count, by: 64) {
            var words = [UInt32](repeating: 0, count: 80)
            for index in 0..<16 {
                let offset = chunkStart + index * 4
                let b0 = UInt32(data[offset]) << 24
                let b1 = UInt32(data[offset + 1]) << 16
                let b2 = UInt32(data[offset + 2]) << 8
                let b3 = UInt32(data[offset + 3])
                words[index] = b0 | b1 | b2 | b3
            }
            for index in 16..<80 {
                let value = words[index - 3] ^ words[index - 8] ^ words[index - 14] ^ words[index - 16]
                words[index] = (value << 1) | (value >> 31)
            }

            var a = h0, b = h1, c = h2, d = h3, e = h4
            for index in 0..<80 {
                let f: UInt32
                let k: UInt32
                switch index {
                case 0..<20:
                    f = (b & c) | (~b & d)
                    k = 0x5A82_7999
                case 20..<40:
                    f = b ^ c ^ d
                    k = 0x6ED9_EBA1
                case 40..<60:
                    f = (b & c) | (b & d) | (c & d)
                    k = 0x8F1B_BCDC
                default:
                    f = b ^ c ^ d
                    k = 0xCA62_C1D6
                }
                let rotated: UInt32 = (a << 5) | (a >> 27)
                let temp: UInt32 = rotated &+ f &+ e &+ k &+ words[index]
                e = d
                d = c
                c = (b << 30) | (b >> 2)
                b = a
                a = temp
            }
            h0 = h0 &+ a
            h1 = h1 &+ b
            h2 = h2 &+ c
            h3 = h3 &+ d
            h4 = h4 &+ e
        }

        var digest: [UInt8] = []
        digest.reserveCapacity(20)
        let state: [UInt32] = [h0, h1, h2, h3, h4]
        for word in state {
            digest.append(UInt8(truncatingIfNeeded: word >> 24))
            digest.append(UInt8(truncatingIfNeeded: word >> 16))
            digest.append(UInt8(truncatingIfNeeded: word >> 8))
            digest.append(UInt8(truncatingIfNeeded: word))
        }
        return digest
    }
}

enum Identifiers {
    /// Namespace für alle aus Namen abgeleiteten IDs (identisch im Backend).
    static let fitNamespace = UUID(uuidString: "6F1D2C1E-8A4B-4C3E-9F60-1B2A3C4D5E6F")!

    /// UUID Version 5 (SHA-1, RFC 9562).
    static func uuidV5(name: String, namespace: UUID = fitNamespace) -> UUID {
        let ns = namespace.uuid
        let namespaceBytes: [UInt8] = [
            ns.0, ns.1, ns.2, ns.3, ns.4, ns.5, ns.6, ns.7,
            ns.8, ns.9, ns.10, ns.11, ns.12, ns.13, ns.14, ns.15,
        ]
        var bytes = Array(SHA1.hash(namespaceBytes + Array(name.utf8)).prefix(16))
        bytes[6] = (bytes[6] & 0x0F) | 0x50
        bytes[8] = (bytes[8] & 0x3F) | 0x80
        return UUID(uuid: (
            bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
            bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
        ))
    }

    /// Vereinheitlicht einen Barcode wie Open Food Facts: nur Ziffern, kurze
    /// Codes auf 8 Stellen, 9- bis 12-stellige Codes auf 13 Stellen auffüllen.
    static func normalizeBarcode(_ input: String) -> String? {
        let digits = input.filter { $0.isASCII && $0.isNumber }
        guard digits.count >= 6, digits.count <= 14 else { return nil }
        if digits.count < 8 { return String(repeating: "0", count: 8 - digits.count) + digits }
        if digits.count > 8, digits.count < 13 { return String(repeating: "0", count: 13 - digits.count) + digits }
        return digits
    }

    /// Deterministische ID eines Open-Food-Facts-Snapshots. App und Server
    /// leiten sie gleich ab, darum entsteht pro Barcode nur eine Zeile.
    static func offFoodID(barcode: String) -> UUID {
        uuidV5(name: "off:\(barcode)")
    }
}

extension UUID {
    /// Kleinschreibung, wie der Server UUIDs überträgt.
    var apiString: String { uuidString.lowercased() }
}
