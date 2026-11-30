import PhotosUI
import SwiftUI
import UIKit

/// Profil-Abschnitt «Community»: Profilbild, wessen Stories erscheinen und
/// für wessen Beiträge eine Mitteilung kommt. Änderungen gelten sofort.
struct CommunitySettingsSection: View {
    @Environment(AppEnvironment.self) private var environment
    let profile: ProfileRecord

    @State private var pickerItem: PhotosPickerItem?
    @State private var isUploading = false
    @State private var errorMessage: String?
    @State private var storyScope: StoryScope = .following
    @State private var pushScope: PushScope = .following
    @State private var pushDenied = false

    var body: some View {
        Section {
            HStack(spacing: 14) {
                AvatarView(name: profile.displayName ?? "", mediaID: profile.avatarID, size: 56)
                    .overlay { if isUploading { ProgressView() } }
                VStack(alignment: .leading, spacing: 6) {
                    PhotosPicker(selection: $pickerItem, matching: .images) {
                        Text(profile.avatarID == nil ? "Profilbild wählen" : "Profilbild ändern")
                    }
                    .disabled(isUploading)
                    if profile.avatarID != nil {
                        Button("Entfernen", role: .destructive) { setAvatar(nil) }
                            .font(.footnote)
                            .disabled(isUploading)
                    }
                }
                .buttonStyle(.borderless)
            }
            if let errorMessage {
                Label(errorMessage, systemImage: "exclamationmark.triangle")
                    .font(.footnote)
                    .foregroundStyle(.red)
            }
            Picker("Stories anzeigen von", selection: $storyScope) {
                ForEach(StoryScope.allCases) { scope in
                    Text(scope.title).tag(scope)
                }
            }
            Picker("Mitteilungen bei neuen Stories", selection: $pushScope) {
                ForEach(PushScope.allCases) { scope in
                    Text(scope.title).tag(scope)
                }
            }
            if pushDenied {
                Button("Mitteilungen in den Einstellungen erlauben") {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                }
                .font(.footnote)
            }
        } header: {
            Text("Community")
        } footer: {
            Text("Dein Profilbild und dein Anzeigename sind für andere Mitglieder sichtbar. Mitteilungen zu Wettkämpfen und neuen Followern kommen, solange Mitteilungen nicht auf «Aus» stehen.")
        }
        .onAppear {
            storyScope = profile.storyScope
            pushScope = profile.pushScope
        }
        .onChange(of: storyScope) { _, scope in
            guard scope != profile.storyScope else { return }
            profile.storyScope = scope
            commit()
        }
        .onChange(of: pushScope) { _, scope in
            guard scope != profile.pushScope else { return }
            profile.pushScope = scope
            commit()
            Task { await applyPush(scope) }
        }
        .onChange(of: pickerItem) { _, item in
            guard let item else { return }
            Task {
                await upload(item)
                pickerItem = nil
            }
        }
    }

    private func commit() {
        environment.store.markChanged(.profile, id: profile.id)
        environment.sync.localDataChanged()
    }

    private func setAvatar(_ mediaID: UUID?) {
        profile.avatarID = mediaID
        commit()
    }

    private func applyPush(_ scope: PushScope) async {
        if scope == .off {
            await environment.push.deactivate()
            pushDenied = false
        } else {
            await environment.push.activate(prompt: true)
            pushDenied = !environment.push.isAuthorized
        }
    }

    private func upload(_ item: PhotosPickerItem) async {
        errorMessage = nil
        isUploading = true
        defer { isUploading = false }
        do {
            guard let data = try await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else {
                errorMessage = "Das Bild konnte nicht gelesen werden."
                return
            }
            let prepared = try ImageStore.prepare(Self.squared(image))
            let mediaID = try await environment.images.upload(prepared, purpose: .avatar, api: environment.api)
            setAvatar(mediaID)
            Haptics.success()
        } catch {
            errorMessage = SocialError.message(for: error)
        }
    }

    /// Mittiger quadratischer Ausschnitt mit 512 px Kantenlänge.
    static func squared(_ image: UIImage, side: CGFloat = 512) -> UIImage {
        let shortest = min(image.size.width, image.size.height)
        guard shortest > 0 else { return image }
        let scale = side / shortest
        let drawn = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { _ in
            image.draw(in: CGRect(
                x: (side - drawn.width) / 2, y: (side - drawn.height) / 2, width: drawn.width, height: drawn.height
            ))
        }
    }
}
