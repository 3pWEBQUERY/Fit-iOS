import SwiftUI
import UIKit

/// Leerzustand mit optionaler Aktion.
struct EmptyStateView: View {
    let systemImage: String
    let title: String
    let message: String
    var actionTitle: String?
    var action: (() -> Void)?

    var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: systemImage)
        } description: {
            Text(message)
        } actions: {
            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .buttonStyle(.borderedProminent)
            }
        }
    }
}

/// Fehlerzustand mit «Erneut versuchen».
struct ErrorStateView: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("Das hat nicht geklappt", systemImage: "wifi.exclamationmark")
        } description: {
            Text(message)
        } actions: {
            Button("Erneut versuchen", action: retry)
                .buttonStyle(.borderedProminent)
        }
    }
}

/// Hinweis zum Stand der Synchronisation (offline, Fehler, Sperre).
struct SyncStatusBanner: View {
    @Environment(AppEnvironment.self) private var environment

    var body: some View {
        let sync = environment.sync
        if sync.accountBlocked {
            banner(
                "Dein Konto wurde gesperrt. Du kannst weiter lokal erfassen und deine Daten im Profil exportieren.",
                systemImage: "exclamationmark.octagon"
            )
        } else if case .offline = sync.status, sync.pendingChanges > 0 {
            banner(
                "Offline. \(sync.pendingChanges) Änderungen werden gesendet, sobald du wieder verbunden bist.",
                systemImage: "icloud.slash"
            )
        } else if case .failed(let message) = sync.status {
            banner(message, systemImage: "exclamationmark.triangle")
        }
    }

    private func banner(_ text: String, systemImage: String) -> some View {
        Label(text, systemImage: systemImage)
            .font(.footnote)
            .foregroundStyle(.secondary)
            .card(padding: 12)
            .accessibilityElement(children: .combine)
    }
}

/// Bild vom Server oder ein noch nicht hochgeladenes lokales Foto.
struct MediaImage: View {
    @Environment(AppEnvironment.self) private var environment
    let mediaID: UUID?
    var pendingFile: String?
    var accessibilityText: String = "Foto"
    /// `.fit` zeigt das ganze Bild (Story-Ansicht), `.fill` füllt die Fläche.
    var contentMode: ContentMode = .fill
    /// Ohne Platzhalter: Bis das Bild da ist (oder wenn es fehlt), bleibt die
    /// Fläche leer und zeigt, was darunter liegt (Profilbilder: die Initialen).
    var showsPlaceholder = true

    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        ZStack {
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .aspectRatio(contentMode: contentMode)
                    .accessibilityLabel(accessibilityText)
            } else if !showsPlaceholder {
                Color.clear.accessibilityHidden(true)
            } else if failed {
                Image(systemName: "photo")
                    .foregroundStyle(.secondary)
                    .accessibilityLabel("Foto nicht verfügbar")
            } else {
                ProgressView()
                    .accessibilityLabel("Foto wird geladen")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(contentMode == .fill && showsPlaceholder ? Color(.tertiarySystemFill) : .clear)
        .task(id: taskID) {
            await load()
        }
    }

    private var taskID: String {
        "\(mediaID?.uuidString ?? "")|\(pendingFile ?? "")"
    }

    private func load() async {
        failed = false
        if let pendingFile, let local = environment.images.pendingImage(named: pendingFile) {
            image = local
            return
        }
        guard let mediaID else {
            image = nil
            failed = true
            return
        }
        let loaded = await environment.images.image(mediaID: mediaID, api: environment.api)
        image = loaded
        failed = loaded == nil
    }
}

/// Zahleneingabe mit Einheit, die Komma und Punkt versteht.
struct NumberField: View {
    let title: String
    @Binding var text: String
    var unit: String?
    var keyboard: UIKeyboardType = .decimalPad

    var body: some View {
        LabeledContent(title) {
            HStack(spacing: 6) {
                TextField(title, text: $text)
                    .keyboardType(keyboard)
                    .multilineTextAlignment(.trailing)
                    .labelsHidden()
                if let unit {
                    Text(unit).foregroundStyle(.secondary)
                }
            }
        }
    }
}

/// Quellenhinweis für Daten aus Open Food Facts (ODbL).
struct OpenFoodFactsAttribution: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Quelle: Open Food Facts")
                .font(.footnote.weight(.medium))
            Text("Daten unter der Open Database License (ODbL). Die Angaben werden von Freiwilligen gepflegt und können unvollständig sein. Massgebend ist die Verpackung.")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Link("openfoodfacts.org", destination: URL(string: "https://world.openfoodfacts.org")!)
                .font(.footnote)
        }
        .accessibilityElement(children: .combine)
    }
}
