import SwiftUI

/// Darstellung einer Tageskennzahl: Name, Symbol, Farbe und Werte als Text.
extension DailyMetric {
    var title: String {
        switch kind {
        case .calories: return "Kalorien"
        case .protein: return "Protein"
        case .water: return "Wasser"
        case .steps: return "Schritte"
        case .training: return "Training"
        case .activeEnergy: return "Aktivkalorien"
        case .sleep: return "Schlaf"
        }
    }

    var systemImage: String {
        switch kind {
        case .calories: return "fork.knife"
        case .protein: return "bolt.fill"
        case .water: return "drop.fill"
        case .steps: return "figure.walk"
        case .training: return "dumbbell.fill"
        case .activeEnergy: return "flame.fill"
        case .sleep: return "bed.double.fill"
        }
    }

    var color: Color {
        switch kind {
        case .calories: return Color("PetalCalories")
        case .protein: return Color("PetalProtein")
        case .water: return Color("PetalWater")
        case .steps: return Color("PetalSteps")
        case .training: return Color("PetalTraining")
        case .activeEnergy: return Color("PetalEnergy")
        case .sleep: return Color("PetalSleep")
        }
    }

    private static let healthOffText = "Apple Health nicht verbunden"

    /// «1340 von 2680 kcal» bzw. ein Hinweis, warum es keinen Wert gibt.
    var valueText: String {
        switch kind {
        case .calories:
            guard let value else { return "–" }
            return goal.map { "\(Format.kcal(value)) von \(Format.kcal($0)) kcal" } ?? "\(Format.kcal(value)) kcal, kein Ziel"
        case .protein:
            guard let value else { return "–" }
            return goal.map { "\(Format.count(value)) von \(Format.count($0)) g" } ?? "\(Format.count(value)) g, kein Ziel"
        case .water:
            guard let value, let goal else { return "–" }
            return "\(Format.liters(milliliters: Int(value))) von \(Format.liters(milliliters: Int(goal))) l"
        case .steps:
            guard let value, let goal else { return note == .healthOff ? Self.healthOffText : "Noch keine Daten heute" }
            return "\(Format.count(value)) von \(Format.count(goal))"
        case .training:
            guard let value, let goal else { return "–" }
            if value >= goal, value > 0 { return "Heute erledigt" }
            return goal > 1 || value > 0 ? "\(Format.count(value)) von \(Format.count(goal)) Sätzen" : "Noch kein Training"
        case .activeEnergy:
            guard let value, let goal else { return note == .healthOff ? Self.healthOffText : "Keine Daten in Health" }
            if note == .estimated {
                return "ca. \(Format.kcal(value)) von \(Format.kcal(goal)) kcal (aus Schritten geschätzt)"
            }
            return "\(Format.kcal(value)) von \(Format.kcal(goal)) kcal"
        case .sleep:
            guard let value, let goal else { return note == .healthOff ? Self.healthOffText : "Keine Schlafdaten" }
            return "\(Format.hours(value)) von \(Format.hours(goal)) h"
        }
    }

    var accessibilityText: String {
        isAvailable ? "\(title): \(valueText), \(Format.percent(progress))" : "\(title): \(valueText)"
    }
}

/// Blütenblatt: breites, rundes Ende aussen (oben), schmales rundes Ende zur
/// Mitte (unten). Die Seiten laufen auf die Mitte der Grafik zu, damit
/// benachbarte Blätter überall denselben Abstand haben.
struct PetalShape: Shape {
    /// Breite des inneren Endes als Anteil der Gesamtbreite.
    var innerWidthRatio: CGFloat = 0.27

    func path(in rect: CGRect) -> Path {
        let innerHalf = rect.width * innerWidthRatio / 2
        let outerLeft = CGPoint(x: rect.minX, y: rect.minY)
        let outerRight = CGPoint(x: rect.maxX, y: rect.minY)
        let innerRight = CGPoint(x: rect.midX + innerHalf, y: rect.maxY)
        let innerLeft = CGPoint(x: rect.midX - innerHalf, y: rect.maxY)
        let outerRadius = rect.width * 0.26
        let innerRadius = innerHalf * 0.92
        var path = Path()
        path.move(to: CGPoint(x: rect.midX, y: rect.minY))
        path.addArc(tangent1End: outerRight, tangent2End: innerRight, radius: outerRadius)
        path.addArc(tangent1End: innerRight, tangent2End: innerLeft, radius: innerRadius)
        path.addArc(tangent1End: innerLeft, tangent2End: outerLeft, radius: innerRadius)
        path.addArc(tangent1End: outerLeft, tangent2End: outerRight, radius: outerRadius)
        path.closeSubpath()
        return path
    }
}

/// Tagesgrafik: sieben Blütenblätter, jedes füllt sich von der Mitte her mit
/// dem Anteil am Tagesziel. Die Fläche der Füllung entspricht dem Anteil.
struct DailyFlowerView: View {
    let metrics: [DailyMetric]
    @Binding var selection: DailyMetric.Kind?

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// Kleinste Füllung, in die das Symbol noch passt.
    private static let minimumScale = 0.38

    var body: some View {
        GeometryReader { proxy in
            let side = min(proxy.size.width, proxy.size.height)
            // Jedes Blatt füllt seinen Sektor bis auf einen schmalen Spalt.
            let gap = side * 0.13
            let petalHeight = side * 0.345
            let halfAngle = Double.pi / Double(max(metrics.count, 1)) - 0.028
            let petalWidth = 2 * (gap + petalHeight) * tan(halfAngle)
            let innerRatio = gap / (gap + petalHeight)
            ZStack {
                ForEach(Array(metrics.enumerated()), id: \.element.id) { index, metric in
                    let angle = Angle.degrees(Double(index) * 360 / Double(max(metrics.count, 1)))
                    petal(metric, angle: angle, width: petalWidth, height: petalHeight, innerRatio: innerRatio)
                        .frame(width: petalWidth, height: petalHeight)
                        .offset(y: -(gap + petalHeight / 2))
                        .rotationEffect(angle)
                        .onTapGesture { selection = selection == metric.kind ? nil : metric.kind }
                }
                center(side: side)
            }
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .aspectRatio(1, contentMode: .fit)
        // Dieselben Angaben stehen in der Liste darunter.
        .accessibilityHidden(true)
    }

    private func petal(
        _ metric: DailyMetric, angle: Angle, width: CGFloat, height: CGFloat, innerRatio: CGFloat
    ) -> some View {
        let shape = PetalShape(innerWidthRatio: innerRatio)
        let isDimmed = selection != nil && selection != metric.kind
        let filled = metric.isAvailable && metric.progress > 0
        // Fläche ∝ Anteil: Seitenlänge mit der Wurzel skalieren.
        let scale = filled ? max(Self.minimumScale, metric.progress.squareRoot()) : Self.minimumScale
        return ZStack {
            shape
                .stroke(metric.color.opacity(metric.isAvailable ? 0.9 : 0.4), lineWidth: 1.5)
            if filled {
                shape
                    .fill(metric.color)
                    .scaleEffect(scale, anchor: .bottom)
                    .animation(reduceMotion ? nil : .spring(duration: 0.6), value: scale)
            }
            Image(systemName: metric.systemImage)
                .font(.system(size: height * 0.115, weight: .semibold))
                .foregroundStyle(iconColor(for: metric, filled: filled))
                .rotationEffect(-angle)
                .position(x: width / 2, y: height * (1 - Self.minimumScale * 0.56))
        }
        .opacity(isDimmed ? 0.35 : 1)
        .contentShape(shape)
    }

    private func iconColor(for metric: DailyMetric, filled: Bool) -> Color {
        guard filled else { return metric.color.opacity(metric.isAvailable ? 1 : 0.5) }
        // Auf Gelb ist dunkle Schrift besser lesbar als weisse.
        return metric.kind == .activeEnergy && colorScheme == .light ? Color(white: 0.04) : .white
    }

    @ViewBuilder
    private func center(side: CGFloat) -> some View {
        let selected = metrics.first { $0.kind == selection }
        VStack(spacing: 0) {
            if let selected {
                Text(selected.isAvailable ? Format.percent(selected.progress) : "–")
                    .font(.system(size: side * 0.075, weight: .bold, design: .rounded))
                Text(selected.title)
                    .font(.system(size: side * 0.036, weight: .medium))
                    .foregroundStyle(.secondary)
            } else if let overall = DailyMetrics.overallProgress(metrics) {
                Text(Format.percent(overall))
                    .font(.system(size: side * 0.075, weight: .bold, design: .rounded))
                Text("Heute")
                    .font(.system(size: side * 0.036, weight: .medium))
                    .foregroundStyle(.secondary)
            }
        }
        .frame(width: side * 0.22)
        .minimumScaleFactor(0.6)
        .lineLimit(1)
    }
}

/// Karte mit Tagesgrafik und Legende. Die Legende nennt jede Kennzahl mit
/// Wert; Antippen hebt das zugehörige Blatt hervor.
struct DailyFlowerCard: View {
    let metrics: [DailyMetric]
    /// Gesetzt, solange Apple Health verfügbar, aber nicht eingeschaltet ist.
    var onConnectHealth: (() -> Void)?
    @State private var selection: DailyMetric.Kind?

    private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    var body: some View {
        VStack(spacing: 16) {
            DailyFlowerView(metrics: metrics, selection: $selection)
                .frame(maxWidth: 340)
                .padding(.top, 4)

            LazyVGrid(columns: columns, alignment: .leading, spacing: 10) {
                ForEach(metrics) { metric in
                    Button {
                        selection = selection == metric.kind ? nil : metric.kind
                    } label: {
                        HStack(alignment: .top, spacing: 8) {
                            Image(systemName: metric.systemImage)
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(metric.color)
                                .frame(width: 20)
                                .accessibilityHidden(true)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(metric.title)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(.primary)
                                Text(metric.valueText)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.vertical, 4)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(metric.accessibilityText)
                    .accessibilityAddTraits(selection == metric.kind ? .isSelected : [])
                }
            }

            if let onConnectHealth {
                Button(action: onConnectHealth) {
                    Label("Apple Health verbinden", systemImage: "heart.fill")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
                .accessibilityHint("Zeigt Schritte, Aktivkalorien und Schlaf in der Grafik")
            }
        }
        .card()
    }
}
