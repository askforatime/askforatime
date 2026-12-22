import SwiftUI

/// Three suggested times, how long, and Send.
struct AskSheet: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let ask = model.ask {
            ScrollView {
                VStack(spacing: 12) {
                    header(ask)
                    if let problem = ask.problem { Problem(text: problem) }
                    ForEach(ask.times ?? [], id: \.self) { time in
                        TimeChoice(label: model.times.day(time) + " · " + model.times.time(time),
                                   included: !ask.leftOut.contains(time)) { model.toggle(time) }
                    }
                    if ask.hasOthers {
                        HStack { WordButton(label: "Other times") { model.otherTimes() }; Spacer() }
                    }
                    if !(ask.times ?? []).isEmpty {
                        // How long and Send share one row, as on the board.
                        let types = model.service?.eventTypes ?? []
                        HStack(spacing: 10) {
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
                            MainButton(label: ask.sending ? "Sending…" : "Send \(ask.chosen.count)", enabled: !ask.sending) { Task { await model.send() } }
                                .fixedSize()
                                .accessibilityLabel(ask.chosen.count == 1 ? "Send 1 time" : "Send \(ask.chosen.count) times")
                        }
                    }
                }
                .padding(18).padding(.top, 8)
            }
            .background(Color.white.ignoresSafeArea())
        }
    }

    private func header(_ ask: Ask) -> some View {
        let mood: Mood = ask.times == nil ? .checking : ask.times!.isEmpty ? .gone : .found
        return HStack(spacing: 12) {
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
            HStack {
                Text(label).font(Brand.strong())
                Spacer()
                Text(included ? "Included" : "Left out").font(Brand.strong(14))
            }
            .foregroundStyle(ink)
            .padding(.horizontal, 14).frame(minHeight: 48)
            .background(RoundedRectangle(cornerRadius: 14).fill(included ? Brand.sky : .white))
            .overlay(RoundedRectangle(cornerRadius: 14)
                .strokeBorder(ink, style: StrokeStyle(lineWidth: included ? 2 : 1.5, dash: included ? [] : [5, 4])))
            .contentShape(Rectangle())
        }
        .buttonStyle(Pressed())
        .accessibilityAddTraits(included ? .isSelected : [])
    }
}
