import SwiftUI

/// Tim's moods, with the shapes and loops of `src/surfaces/tim.js` (and the Android app's Tim.kt).
enum Mood {
    case asking, checking, found, booked, gone

    var label: String {
        switch self {
        case .asking: "Tim waving hello"
        case .checking: "Tim looking side to side"
        case .found: "Tim pointing at the times"
        case .booked: "Tim jumping with both arms up"
        case .gone: "Tim shrugging"
        }
    }

    fileprivate var leftArm: String {
        switch self {
        case .asking, .found: "M30 70 L18 82"
        case .checking: "M30 72 L16 80"
        case .booked: "M30 52 L15 32"
        case .gone: "M30 66 L14 56"
        }
    }

    fileprivate var rightArm: String {
        switch self {
        case .asking, .booked: "M90 52 L105 32"
        case .checking: "M90 72 L104 80"
        case .found: "M94 66 L112 66"
        case .gone: "M90 66 L106 56"
        }
    }

    fileprivate var mouth: String {
        switch self {
        case .asking, .found: "M49 70 Q60 81 71 70"
        case .checking: "M52 72 H68"
        case .booked: "M47 68 Q60 86 73 68"
        case .gone: "M50 75 Q60 69 70 75"
        }
    }

    /// One beat of the loop, in seconds.
    fileprivate var beat: Double {
        switch self {
        case .asking: 0.45
        case .checking: 1.2
        case .found: 0.5
        case .booked: 0.42
        case .gone: 1.3
        }
    }
}

/// Tim in one mood. Each loop plays six beats and rests. With Reduce Motion on, he stands still.
struct Tim: View {
    var mood: Mood
    var size: CGFloat
    @State private var swing = 0.0
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        Canvas { context, canvas in
            let t = swing
            context.scaleBy(x: canvas.width / 120, y: canvas.width / 120)
            let lift: Double = mood == .found ? -6 * t : mood == .booked ? -10 * t : 0
            if mood == .gone { context.rotate(around: CGPoint(x: 60, y: 100), by: .degrees(-5 * t)) }
            context.translateBy(x: 0, y: lift)
            context.ink(SVGPath.parse("M50 96 L48 112 M70 96 L72 112"), 5)
            context.ink(SVGPath.parse(mood.leftArm), 5)
            var arm = context
            if mood == .asking { arm.rotate(around: CGPoint(x: 90, y: 52), by: .degrees(22 * t)) }
            arm.ink(SVGPath.parse(mood.rightArm), 5)
            if mood == .asking {
                let hand = Path(ellipseIn: CGRect(x: 100, y: 27, width: 10, height: 10))
                arm.fill(hand, with: .color(Brand.coral))
                arm.stroke(hand, with: .color(Brand.navy), lineWidth: 3)
            }
            let face = Path(ellipseIn: CGRect(x: 24, y: 26, width: 72, height: 72))
            context.fill(face, with: .color(Brand.yellow))
            context.stroke(face, with: .color(Brand.navy), lineWidth: 5)
            context.ink(SVGPath.parse("M60 31 V36 M60 88 V93 M29 62 H34 M86 62 H91"), 3)
            let dart = mood == .checking ? 5 * t : 0
            for x in [49.0, 71.0] {
                context.fill(Path(ellipseIn: CGRect(x: x + dart - 4.5, y: 52.5, width: 9, height: 9)), with: .color(Brand.navy))
            }
            context.ink(SVGPath.parse(mood.mouth), 4)
        }
        .frame(width: size, height: size)
        .accessibilityElement()
        .accessibilityLabel(mood.label)
        .accessibilityAddTraits(.isImage)
        .task(id: mood) {
            swing = 0
            guard !still else { return }
            withAnimation(.easeInOut(duration: mood.beat).repeatCount(6, autoreverses: true)) { swing = 1 }
            try? await Task.sleep(for: .seconds(mood.beat * 6))
            swing = 0
        }
    }
}

private extension GraphicsContext {
    mutating func rotate(around center: CGPoint, by angle: Angle) {
        translateBy(x: center.x, y: center.y)
        rotate(by: angle)
        translateBy(x: -center.x, y: -center.y)
    }

    func ink(_ path: Path, _ width: CGFloat) {
        stroke(path, with: .color(Brand.navy), style: StrokeStyle(lineWidth: width, lineCap: .round))
    }
}

/// The few SVG path commands Tim's shapes use: M, L, H, V and Q, absolute.
enum SVGPath {
    static func parse(_ data: String) -> Path {
        var path = Path()
        var tokens = tokenize(data)[...]
        var command: Character = "M"
        var at = CGPoint.zero
        func number() -> CGFloat { CGFloat(Double(tokens.popFirst() ?? "0") ?? 0) }
        while let token = tokens.first {
            if let c = token.first, c.isLetter { command = c; tokens.removeFirst() }
            switch command {
            case "M": at = CGPoint(x: number(), y: number()); path.move(to: at); command = "L"
            case "L": at = CGPoint(x: number(), y: number()); path.addLine(to: at)
            case "H": at.x = number(); path.addLine(to: at)
            case "V": at.y = number(); path.addLine(to: at)
            case "Q":
                let control = CGPoint(x: number(), y: number())
                at = CGPoint(x: number(), y: number())
                path.addQuadCurve(to: at, control: control)
            default: tokens.removeFirst()
            }
        }
        return path
    }

    private static func tokenize(_ data: String) -> [String] {
        var tokens: [String] = []
        var current = ""
        for c in data {
            if c.isLetter {
                if !current.isEmpty { tokens.append(current); current = "" }
                tokens.append(String(c))
            } else if c == " " || c == "," {
                if !current.isEmpty { tokens.append(current); current = "" }
            } else {
                current.append(c)
            }
        }
        if !current.isEmpty { tokens.append(current) }
        return tokens
    }
}
