import Foundation
import UIKit
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

enum ImageStoreError: Error {
    case encodingFailed
    case uploadRejected(status: Int)
}

/// Fotos: verkleinern, lokal vorhalten, hochladen und vom Server laden.
/// Hochgeladene Bilder liegen im Cache-Verzeichnis und werden bei Bedarf
/// über `/api/media/{id}` neu geholt.
final class ImageStore: @unchecked Sendable {
    static let maxPixelSize: CGFloat = 2048
    static let maxUploadBytes = 10 * 1024 * 1024

    private let session: URLSession
    private let pendingDirectory: URL
    private let cacheDirectory: URL
    private let memory = NSCache<NSString, UIImage>()

    init(session: URLSession = .shared) {
        self.session = session
        let fileManager = FileManager.default
        let support = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let caches = fileManager.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        pendingDirectory = support.appendingPathComponent("PendingImages", isDirectory: true)
        cacheDirectory = caches.appendingPathComponent("Media", isDirectory: true)
        try? fileManager.createDirectory(at: pendingDirectory, withIntermediateDirectories: true)
        try? fileManager.createDirectory(at: cacheDirectory, withIntermediateDirectories: true)
    }

    // MARK: - Aufbereiten

    /// Verkleinert auf höchstens 2048 px Kantenlänge und kodiert als JPEG.
    static func prepare(_ image: UIImage) throws -> Data {
        let largest = max(image.size.width, image.size.height) * image.scale
        let ratio = largest > maxPixelSize ? maxPixelSize / largest : 1
        let target = CGSize(
            width: (image.size.width * image.scale * ratio).rounded(),
            height: (image.size.height * image.scale * ratio).rounded()
        )
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let resized = UIGraphicsImageRenderer(size: target, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: target))
        }
        for quality in [0.85, 0.7, 0.5] {
            if let data = resized.jpegData(compressionQuality: quality), data.count <= maxUploadBytes {
                return data
            }
        }
        throw ImageStoreError.encodingFailed
    }

    // MARK: - Ausstehende Fotos

    /// Legt ein aufbereitetes Foto ab, bis es hochgeladen ist.
    func storePending(_ data: Data) throws -> String {
        let name = "\(UUID().uuidString).jpg"
        try data.write(to: pendingDirectory.appendingPathComponent(name), options: .atomic)
        return name
    }

    func pendingData(named name: String) -> Data? {
        try? Data(contentsOf: pendingDirectory.appendingPathComponent(name))
    }

    func pendingImage(named name: String) -> UIImage? {
        pendingData(named: name).flatMap(UIImage.init(data:))
    }

    func removePending(named name: String) {
        try? FileManager.default.removeItem(at: pendingDirectory.appendingPathComponent(name))
    }

    /// Verschiebt ein hochgeladenes Foto in den Cache, damit es nicht erneut
    /// geladen werden muss.
    func promotePending(named name: String, to mediaID: UUID) {
        let source = pendingDirectory.appendingPathComponent(name)
        let target = cacheDirectory.appendingPathComponent("\(mediaID.apiString).img")
        try? FileManager.default.removeItem(at: target)
        try? FileManager.default.moveItem(at: source, to: target)
    }

    // MARK: - Hochladen

    /// presign → direkter PUT in den Bucket → confirm, mit Wiederholung.
    func upload(_ data: Data, purpose: UploadPurpose, api: APIClient, attempts: Int = 3) async throws -> UUID {
        let mediaID = UUID()
        var lastError: Error = ImageStoreError.uploadRejected(status: 0)
        for attempt in 0..<attempts {
            do {
                let ticket = try await api.presignUpload(
                    contentType: "image/jpeg", sizeBytes: data.count, purpose: purpose, mediaID: mediaID
                )
                var request = URLRequest(url: ticket.uploadUrl)
                request.httpMethod = "PUT"
                request.timeoutInterval = 120
                for (name, value) in ticket.headers {
                    request.setValue(value, forHTTPHeaderField: name)
                }
                let (_, response) = try await session.upload(for: request, from: data)
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                guard (200..<300).contains(status) else {
                    throw ImageStoreError.uploadRejected(status: status)
                }
                try await api.confirmUpload(mediaID: mediaID)
                return mediaID
            } catch let error as APIError where (400..<500).contains(error.status) && error.status != 429 {
                // Vom Server abgelehnt (Format, Grösse): Wiederholen hilft nicht.
                throw error
            } catch {
                lastError = error
                if attempt < attempts - 1 {
                    try await Task.sleep(for: .seconds(Double(1 << attempt)))
                }
            }
        }
        throw lastError
    }

    // MARK: - Laden

    /// Bild vom Server (mit Speicher- und Datei-Cache).
    func image(mediaID: UUID, api: APIClient) async -> UIImage? {
        let key = mediaID.apiString as NSString
        if let cached = memory.object(forKey: key) { return cached }
        let file = cacheDirectory.appendingPathComponent("\(mediaID.apiString).img")
        if let data = try? Data(contentsOf: file), let image = UIImage(data: data) {
            memory.setObject(image, forKey: key)
            return image
        }
        do {
            let link = try await api.mediaLink(id: mediaID)
            let (data, response) = try await session.data(from: link.url)
            guard (response as? HTTPURLResponse)?.statusCode == 200, let image = UIImage(data: data) else { return nil }
            try? data.write(to: file, options: .atomic)
            memory.setObject(image, forKey: key)
            return image
        } catch {
            return nil
        }
    }

    /// Entfernt alle lokal gespeicherten Bilder (Kontolöschung).
    func removeEverything() {
        memory.removeAllObjects()
        let fileManager = FileManager.default
        for directory in [pendingDirectory, cacheDirectory] {
            try? fileManager.removeItem(at: directory)
            try? fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
        }
    }
}
