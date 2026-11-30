import SwiftUI

/// Farben und Formen der App. Flächen nutzen die Systemfarben, damit Dark und
/// Light Mode sowie erhöhter Kontrast automatisch stimmen.
enum Theme {
    /// Akzentfarbe aus dem Asset-Katalog (helle und dunkle Variante).
    static let accent = Color("AccentColor")
    static let protein = Color("MacroProtein")
    static let carbs = Color("MacroCarbs")
    static let fat = Color("MacroFat")
    static let water = Color("Water")

    static let cardBackground = Color(.secondarySystemGroupedBackground)
    static let screenBackground = Color(.systemGroupedBackground)
    static let cornerRadius: CGFloat = 22

    /// Verlauf für Ring, Timer und Share-Cards.
    static let ringGradient = AngularGradient(
        colors: [protein, fat, carbs, protein],
        center: .center,
        startAngle: .degrees(-90),
        endAngle: .degrees(270)
    )

    /// Hauptknopf auf Startseite und im Onboarding.
    static let ctaGradient = LinearGradient(
        colors: [Color(red: 0.39, green: 0.25, blue: 0.91), Color(red: 0.78, green: 0.2, blue: 0.56)],
        startPoint: .leading,
        endPoint: .trailing
    )

    static let heroGradient = LinearGradient(
        colors: [protein, fat, carbs],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
    )
}

extension View {
    /// Karte im Stil der App.
    func card(padding: CGFloat = 16) -> some View {
        self
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.cardBackground, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
    }
}

enum Format {
    static func kcal(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0)))
    }

    static func grams(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...1)).grouping(.never))
    }

    /// Zahl zum Vorbelegen eines Eingabefelds: ohne Tausendertrennzeichen und
    /// mit bis zu zwei Nachkommastellen, damit `parseNumber` denselben Wert
    /// wieder liest (z. B. 41,25 kg).
    static func input(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...2)).grouping(.never))
    }

    static func grams(_ value: Double?) -> String {
        value.map { (number: Double) in grams(number) } ?? "–"
    }

    static func liters(milliliters: Int) -> String {
        (Double(milliliters) / 1000).formatted(.number.precision(.fractionLength(0...2)))
    }

    static func weight(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(1)))
    }

    static func day(_ day: Day, style: Date.FormatStyle = .dateTime.weekday(.wide).day().month(.wide)) -> String {
        day.date().formatted(style)
    }

    static func hours(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...1)))
    }

    static func count(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0)))
    }

    static func percent(_ fraction: Double) -> String {
        "\(Int((fraction * 100).rounded())) %"
    }

    /// Liest eine Zahl aus einer Texteingabe (Komma oder Punkt).
    static func parseNumber(_ text: String) -> Double? {
        let cleaned = text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")
        guard let value = Double(cleaned), value.isFinite else { return nil }
        return value
    }
}
