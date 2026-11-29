import SwiftUI

/// Profilbild einer Person; ohne Bild die Initialen auf einem Verlauf, der
/// sich aus dem Namen ergibt (immer derselbe für dieselbe Person).
struct AvatarView: View {
    let name: String
    let mediaID: UUID?
    var size: CGFloat = 44

    private static let palettes: [[Color]] = [
        [Color("PetalWater"), Color("PetalSleep")],
        [Color("PetalSteps"), Color("PetalProtein")],
        [Color("PetalTraining"), Color("PetalWater")],
        [Color("PetalSleep"), Color("PetalProtein")],
        [Color("PetalEnergy"), Color("PetalSteps")],
        [Color("PetalCalories"), Color("PetalTraining")],
    ]

    private var initials: String {
        let words = name.split(separator: " ").prefix(2)
        let letters = words.compactMap { $0.first }.map(String.init).joined()
        return letters.isEmpty ? "?" : letters.uppercased()
    }

    private var colors: [Color] {
        let sum = name.unicodeScalars.reduce(0) { ($0 + Int($1.value)) % 9973 }
        return Self.palettes[sum % Self.palettes.count]
    }

    var body: some View {
        ZStack {
            Circle().fill(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
            Text(initials)
                .font(.system(size: size * 0.38, weight: .bold, design: .rounded))
                .foregroundStyle(.white)
            if let mediaID {
                MediaImage(mediaID: mediaID, accessibilityText: "Profilbild von \(name)", showsPlaceholder: false)
                    .clipShape(Circle())
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(name)
    }
}

/// Story-Blase: ein Profilbild mit Ring, oder zwei nebeneinander für einen
/// Wettkampf. Der Ring ist farbig, solange es Ungesehenes gibt.
struct StoryBubble: View {
    let authors: [PostAuthor]
    let seen: Bool
    var size: CGFloat = 64

    private var ring: AnyShapeStyle {
        seen
            ? AnyShapeStyle(Color(.systemGray3))
            : AnyShapeStyle(LinearGradient(
                colors: [Theme.protein, Theme.fat, Theme.carbs], startPoint: .topLeading, endPoint: .bottomTrailing
            ))
    }

    var body: some View {
        let lineWidth = size * 0.055
        HStack(spacing: -size * 0.28) {
            ForEach(Array(authors.prefix(2).enumerated()), id: \.element.id) { index, author in
                AvatarView(name: author.displayName, mediaID: author.avatarId, size: size)
                    .overlay(Circle().strokeBorder(Color(.systemBackground), lineWidth: authors.count > 1 ? 2 : 0))
                    .zIndex(Double(2 - index))
            }
        }
        .padding(lineWidth * 1.8)
        .background(Capsule().strokeBorder(ring, lineWidth: lineWidth))
    }
}
