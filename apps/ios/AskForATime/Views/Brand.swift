import SwiftUI

/// Tim's colors (direction C): sunny yellow, navy ink, sky and coral.
enum Brand {
    static let sun = Color(red: 1.0, green: 0.784, blue: 0.239) // #FFC83D
    static let ink = Color(red: 0.122, green: 0.137, blue: 0.251) // #1F2340
    static let sky = Color(red: 0.875, green: 0.945, blue: 1.0) // #DFF1FF
    static let coral = Color(red: 1.0, green: 0.42, blue: 0.369) // #FF6B5E

    static func title(_ size: CGFloat = 28) -> Font { .system(size: size, weight: .heavy, design: .rounded) }
    static func body(_ size: CGFloat = 17) -> Font { .system(size: size, weight: .regular, design: .rounded) }
}

/// Tim, the yellow clock. His face says how he feels: a smile for asking, a tick for booked.
struct Tim: View {
    enum Mood { case asking, booked, resting }
    var mood: Mood = .asking
    var size: CGFloat = 96

    var body: some View {
        ZStack {
            Circle().fill(Brand.sun)
            Circle().strokeBorder(Brand.ink, lineWidth: size * 0.06)
            HStack(spacing: size * 0.18) {
                Capsule().fill(Brand.ink).frame(width: size * 0.07, height: size * 0.13)
                Capsule().fill(Brand.ink).frame(width: size * 0.07, height: size * 0.13)
            }
            .offset(y: -size * 0.1)
            hands
        }
        .frame(width: size, height: size)
        .accessibilityLabel("Tim")
    }

    @ViewBuilder private var hands: some View {
        let hand = Capsule().fill(Brand.ink)
        switch mood {
        case .asking:
            Smile().stroke(Brand.ink, style: StrokeStyle(lineWidth: size * 0.06, lineCap: .round))
                .frame(width: size * 0.34, height: size * 0.12).offset(y: size * 0.14)
        case .booked:
            Image(systemName: "checkmark").font(.system(size: size * 0.24, weight: .black))
                .foregroundStyle(Brand.ink).offset(y: size * 0.18)
        case .resting:
            hand.frame(width: size * 0.22, height: size * 0.05).offset(y: size * 0.2)
        }
    }
}

struct Smile: Shape {
    func path(in rect: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: rect.minX, y: rect.minY))
        p.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY), control: CGPoint(x: rect.midX, y: rect.maxY * 1.6))
        return p
    }
}

struct ChipStyle: ButtonStyle {
    var selected: Bool
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Brand.body(16).weight(.semibold))
            .padding(.horizontal, 14).padding(.vertical, 10)
            .background(selected ? Brand.sun : Brand.sky, in: Capsule())
            .foregroundStyle(Brand.ink)
            .overlay(Capsule().strokeBorder(Brand.ink.opacity(selected ? 1 : 0.15), lineWidth: 1.5))
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
    }
}

struct PrimaryStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Brand.body(17).weight(.bold))
            .frame(maxWidth: .infinity).padding(.vertical, 14)
            .background(Brand.ink, in: RoundedRectangle(cornerRadius: 16))
            .foregroundStyle(Brand.sun)
            .opacity(configuration.isPressed ? 0.85 : 1)
    }
}

extension Date {
    func formatted(in zone: TimeZone, _ style: Date.FormatStyle) -> String {
        var style = style
        style.timeZone = zone
        return formatted(style)
    }
}
