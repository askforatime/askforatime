import SwiftUI
import UIKit

/// The brand, as DESIGN.md and the approved Tim board give it. The same values as the Android
/// app's Theme.kt: Baloo 2 for headings, Nunito for words, Tim's yellow on sky, navy ink.
enum Brand {
    static let yellow = Color(hex: 0xFFC83D)
    static let navy = Color(hex: 0x1F2340)
    static let sky = Color(hex: 0xDFF1FF)
    static let coral = Color(hex: 0xFF6B5E)
    static let cream = Color(hex: 0xFFF8E1)
    static let slate = Color(hex: 0x4A5170)
    static let rule = Color(hex: 0xE3ECF5)
    static let red = Color(hex: 0xB3261E)

    /// PostScript names. iOS files this Nunito under the family "Nunito ExtraLight", so a lookup
    /// by family name misses it.
    static let headingFace = "Baloo2-Regular"
    static let bodyFace = "Nunito-Regular"
    static let googleFace = "GoogleSans-Medium"

    /// Baloo 2 at weight 800.
    static func heading(_ size: CGFloat = 28) -> Font { variable(headingFace, size, 800, .title1) }
    /// Nunito at weight 400.
    static func body(_ size: CGFloat = 16) -> Font { variable(bodyFace, size, 400, .body) }
    /// Nunito at weight 800, for names, times and chips.
    static func strong(_ size: CGFloat = 16) -> Font { variable(bodyFace, size, 800, .body) }
    static func small(_ size: CGFloat = 14) -> Font { body(size) }
    /// The Google button's label: Google Sans Medium, as Google's sign-in guidelines ask.
    static func google() -> Font { .custom(googleFace, size: 18, relativeTo: .body) }

    /// A weight of one of the bundled variable fonts, scaled with the reader's text size.
    /// Falls back to the system's rounded face if the font can't be found.
    private static func variable(_ face: String, _ size: CGFloat, _ weight: CGFloat, _ style: UIFont.TextStyle) -> Font {
        guard let font = bundled(face, size, weight) else {
            return .system(size: size, weight: weight >= 700 ? .heavy : .regular, design: .rounded)
        }
        return Font(UIFontMetrics(forTextStyle: style).scaledFont(for: font))
    }

    static func bundled(_ face: String, _ size: CGFloat, _ weight: CGFloat) -> UIFont? {
        guard let base = UIFont(name: face, size: size) else { return nil }
        let wght = 0x7767_6874 // 'wght'
        let descriptor = base.fontDescriptor.addingAttributes([
            UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [wght: weight],
        ])
        return UIFont(descriptor: descriptor, size: size)
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

/// Tim's yellow button with its navy ledge. One per screen: the thing to do next.
struct MainButton: View {
    var label: String
    var height: CGFloat = 52
    var enabled = true
    var action: () -> Void

    var body: some View {
        let ink = enabled ? Brand.navy : Brand.slate
        Button(action: action) {
            Text(label)
                .font(Brand.heading(height > 60 ? 22 : 18))
                .foregroundStyle(ink)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, minHeight: height)
                .padding(.horizontal, 22)
                .background(Capsule().fill(enabled ? Brand.yellow : .white))
                .overlay(Capsule().strokeBorder(ink, lineWidth: 2.5))
                .background(Capsule().fill(ink).offset(y: 4))
                .padding(.bottom, 4)
                .contentShape(Capsule())
        }
        .buttonStyle(Pressed())
        .disabled(!enabled)
    }
}

struct QuietButton: View {
    var label: String
    var color: Color = Brand.navy
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(label)
                .font(Brand.strong())
                .foregroundStyle(color)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, minHeight: 52)
                .padding(.horizontal, 22)
                .background(Capsule().fill(.white))
                .overlay(Capsule().strokeBorder(color, lineWidth: 2))
                .contentShape(Capsule())
        }
        .buttonStyle(Pressed())
    }
}

/// Google's own light sign-in button, as its branding guidelines lay it out: white, a thin grey
/// outline, and the official full-colour G, unchanged. Google doesn't allow the G on yellow.
struct GoogleButton: View {
    var label: String
    var enabled = true
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image("GoogleG").resizable().scaledToFit().frame(width: 26, height: 26)
                    .accessibilityHidden(true)
                Text(label).font(Brand.google()).foregroundStyle(Color(hex: 0x1F1F1F))
            }
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(Capsule().fill(.white))
            .overlay(Capsule().strokeBorder(Color(hex: 0x747775), lineWidth: 1))
            .contentShape(Capsule())
        }
        .buttonStyle(Pressed())
        .disabled(!enabled)
    }
}

/// Words that act like a link, with a full-size touch target.
struct WordButton: View {
    var label: String
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(label).font(Brand.strong(15)).foregroundStyle(Brand.navy).underline()
                .frame(minHeight: 44).padding(.horizontal, 8).contentShape(Rectangle())
        }
        .buttonStyle(Pressed())
    }
}

struct Pressed: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(configuration.isPressed ? 0.7 : 1)
    }
}

struct SectionLabel: View {
    var text: String
    var body: some View {
        Text(text.uppercased())
            .font(Brand.strong(13)).tracking(0.8).foregroundStyle(Brand.slate)
            .accessibilityAddTraits(.isHeader)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A white card with Tim's navy outline.
struct Card<Content: View>: View {
    var color: Color = .white
    @ViewBuilder var content: Content

    var body: some View {
        VStack(spacing: 0) { content }
            .frame(maxWidth: .infinity)
            .background(RoundedRectangle(cornerRadius: 20).fill(color))
            .overlay(RoundedRectangle(cornerRadius: 20).strokeBorder(Brand.navy, lineWidth: 2))
            .clipShape(RoundedRectangle(cornerRadius: 20))
    }
}

/// Things side by side, one above the other at the accessibility text sizes, where a shared
/// line would break words in the middle.
struct Row<Content: View>: View {
    var spacing: CGFloat = 12
    var stackedSpacing: CGFloat = 4
    @ViewBuilder var content: Content
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        let layout = textSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: stackedSpacing))
            : AnyLayout(HStackLayout(spacing: spacing))
        layout { content }
    }
}

/// Choices in equal columns, fewer at the accessibility text sizes.
struct Choices<Content: View>: View {
    var columns: Int
    var largeTextColumns: Int
    var spacing: CGFloat
    @ViewBuilder var content: Content
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        let count = textSize.isAccessibilitySize ? largeTextColumns : columns
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: spacing), count: count), spacing: spacing) {
            content
        }
    }
}

/// One line of a list or card: what it is, a detail, and what a tap does.
struct Line: View {
    var title: String
    var detail: String? = nil
    var trailing: String?
    var inset: CGFloat = 16
    var action: (() -> Void)?

    @ViewBuilder private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(Brand.strong()).foregroundStyle(Brand.navy)
            if let detail { Text(detail).font(Brand.small()).foregroundStyle(Brand.slate) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        if let trailing { Text(trailing).font(Brand.strong(14)).foregroundStyle(Brand.slate) }
    }

    private var row: some View {
        Group {
            // An arrow stays at the end of its line at any size.
            if trailing == "›" { HStack(spacing: 12) { words } } else { Row { words } }
        }
        .multilineTextAlignment(.leading)
        .padding(.horizontal, inset).padding(.vertical, 12)
        .frame(minHeight: 48)
        .contentShape(Rectangle())
    }

    var body: some View {
        if let action {
            Button(action: action) { row }.buttonStyle(Pressed())
        } else {
            row
        }
    }
}

/// Tim's switch, as a card's row: the whole row flips it.
struct BrandSwitch: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        let on = configuration.isOn
        Button { configuration.isOn.toggle() } label: {
            HStack(spacing: 12) {
                configuration.label.multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                Circle().fill(Brand.yellow)
                    .overlay(Circle().strokeBorder(Brand.navy, lineWidth: 2))
                    .padding(4)
                    .frame(width: 51, height: 31, alignment: on ? .trailing : .leading)
                    .background(Capsule().fill(on ? Brand.navy : .white))
                    .overlay(Capsule().strokeBorder(Brand.navy, lineWidth: 2))
                    .animation(.easeInOut(duration: 0.2), value: on)
            }
            .padding(.horizontal, 16).padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(Pressed())
        .accessibilityValue(on ? "On" : "Off")
        .accessibilityAddTraits(.isToggle)
    }
}

struct Rule: View {
    var inset: CGFloat = 16
    var body: some View { Brand.rule.frame(height: 1).padding(.horizontal, inset) }
}

/// Something went wrong, in Tim's words.
struct Problem: View {
    var text: String
    var body: some View {
        HStack(spacing: 10) {
            Tim(mood: .gone, size: 40)
            Text(text).font(Brand.body(15)).foregroundStyle(Brand.navy).frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(RoundedRectangle(cornerRadius: 20).fill(Brand.cream))
        .overlay(RoundedRectangle(cornerRadius: 20).strokeBorder(Brand.navy, lineWidth: 2))
    }
}

/// A round choice: a day, a length, a kind of meeting.
struct Choice: View {
    var label: String
    var spoken: String
    var picked: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(label).font(Brand.strong(14)).foregroundStyle(picked ? .white : Brand.navy)
                .frame(maxWidth: .infinity, minHeight: 48).padding(.horizontal, 6)
                .background(Capsule().fill(picked ? Brand.navy : .white))
                .overlay(Capsule().strokeBorder(Brand.navy, lineWidth: 2))
                .contentShape(Capsule())
        }
        .buttonStyle(Pressed())
        .accessibilityLabel(spoken)
        .accessibilityAddTraits(picked ? .isSelected : [])
    }
}
