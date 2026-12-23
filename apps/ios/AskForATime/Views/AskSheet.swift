import SwiftUI

/// Three suggested times, how long, and Send. The sheet is as tall as what it holds, and the same
/// height while Tim looks, so nothing jumps when the times arrive.
struct AskSheet: View {
    @Environment(AppModel.self) private var model
    @State private var timesHeight: CGFloat = 310
    @State private var footerHeight: CGFloat = 72
    /// What the system already keeps clear under the sheet: the home indicator, where there is one.
    @State private var bottomInset: CGFloat = 34
    /// Where the sheet starts on the screen.
    @State private var top: CGFloat = .infinity

    /// iPhone Duo closed keeps its side clear for the clock and signal, which end about 150 points
    /// down. A sheet that starts below them can use its whole width.
    private var clearOfStatus: Bool { top > 170 }

    var body: some View {
        if let ask = model.ask {
            // Only the times scroll, when text is large or the screen is short.
            ScrollView {
                times(ask)
                    .padding(.horizontal, 18).padding(.top, 26)
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { timesHeight = $0 }
            }
            .scrollBounceBehavior(.basedOnSize)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                footer(ask)
                    .padding(.horizontal, 18).padding(.top, 12).padding(.bottom, max(18 - bottomInset, 0))
                    .background(Color.white)
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { footerHeight = $0 }
            }
            .onGeometryChange(for: CGFloat.self) { $0.safeAreaInsets.bottom } action: { bottomInset = $0 }
            .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: { top = $0 }
            .ignoresSafeArea(.container, edges: clearOfStatus ? .horizontal : [])
            .background(Color.white.ignoresSafeArea())
            .presentationDetents([.height(timesHeight + footerHeight)])
            .presentationDragIndicator(.visible)
        }
    }

    private func times(_ ask: Ask) -> some View {
        VStack(spacing: 12) {
            header(ask)
            if let problem = ask.problem { Problem(text: problem) }
            if let times = ask.times {
                ForEach(times, id: \.self) { time in
                    TimeChoice(label: model.times.day(time) + " · " + model.times.time(time),
                               included: !ask.leftOut.contains(time)) { model.toggle(time) }
                }
            } else {
                ForEach(0..<3, id: \.self) { _ in
                    TimeChoice(label: " ", included: true) {}.hidden()
                        .overlay(RoundedRectangle(cornerRadius: 14).fill(Brand.sky))
                }
            }
            if ask.times == nil || ask.hasOthers {
                HStack { WordButton(label: "Other times") { model.otherTimes() }; Spacer() }
                    .opacity(ask.times == nil ? 0 : 1)
                    .accessibilityHidden(ask.times == nil)
                    .disabled(ask.times == nil)
            }
        }
    }

    /// How long and Send share one row, as on the board.
    private func footer(_ ask: Ask) -> some View {
        let types = model.service?.eventTypes ?? []
        return HStack(spacing: 10) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    if types.count > 1 {
                        ForEach(types) { type in
                            Choice(label: label(type, types), spoken: type.title, picked: type == ask.eventType) {
                                model.pick(type)
                            }
                            .fixedSize()
                        }
                    }
                }
            }
            .disabled(ask.times == nil)
            if ask.times == nil {
                MainButton(label: "Send", enabled: false) {}.fixedSize()
            } else if !ask.chosen.isEmpty {
                MainButton(label: ask.sending ? "Sending…" : "Send \(ask.chosen.count)", enabled: !ask.sending) { Task { await model.send() } }
                    .fixedSize()
                    .accessibilityLabel(ask.chosen.count == 1 ? "Send 1 time" : "Send \(ask.chosen.count) times")
            }
        }
    }

    private func header(_ ask: Ask) -> some View {
        let mood: Mood = ask.times == nil ? .checking : ask.times!.isEmpty ? .gone : .found
        return Row {
            Tim(mood: mood, size: 56)
            VStack(alignment: .leading, spacing: 2) {
                Text(mood == .checking ? "Let me look…" : mood == .gone ? "I found nothing open" : Words.suits(model.me?.displayName ?? model.service?.owner))
                    .font(Brand.heading(20)).foregroundStyle(Brand.navy).accessibilityAddTraits(.isHeader)
                Text(mood == .gone ? "Try another kind of meeting." : "From your calendars. Tap to leave one out.")
                    .font(Brand.small()).foregroundStyle(Brand.slate)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    /// A length says enough unless two kinds of meeting share it.
    private func label(_ type: EventType, _ all: [EventType]) -> String {
        all.filter { $0.minutes == type.minutes }.count == 1 ? "\(type.minutes) min" : type.title
    }
}

private struct TimeChoice: View {
    var label: String
    var included: Bool
    var action: () -> Void

    var body: some View {
        let ink = included ? Brand.navy : Brand.slate
        Button(action: action) {
            Row(stackedSpacing: 2) {
                Text(label).font(Brand.strong()).frame(maxWidth: .infinity, alignment: .leading)
                Text(included ? "Included" : "Left out").font(Brand.strong(14))
            }
            .multilineTextAlignment(.leading)
            .foregroundStyle(ink)
            .padding(.horizontal, 14).padding(.vertical, 8).frame(minHeight: 48)
            .background(RoundedRectangle(cornerRadius: 14).fill(included ? Brand.sky : .white))
            .overlay(RoundedRectangle(cornerRadius: 14)
                .strokeBorder(ink, style: StrokeStyle(lineWidth: included ? 2 : 1.5, dash: included ? [] : [5, 4])))
            .contentShape(Rectangle())
        }
        .buttonStyle(Pressed())
        .accessibilityAddTraits(included ? .isSelected : [])
    }
}
