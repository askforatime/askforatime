import SwiftUI
import UIKit

/// Settings, as the approved board lays it out: your link and hours, assistants, your plan,
/// then this app's own signed-in phones.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var editing: Editing?

    enum Editing: String, Identifiable {
        case hours, lengths
        var id: String { rawValue }
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                Text("Settings").font(Brand.heading()).foregroundStyle(Brand.navy)
                    .frame(maxWidth: .infinity, alignment: .leading).accessibilityAddTraits(.isHeader)
                if let problem = model.problem { Problem(text: problem) }
                if let me = model.me { hosted(me) } else { selfHosted }
            }
            .padding(.horizontal, 20).padding(.vertical, 8)
        }
        .background(Brand.sky.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $editing) { which in
            if let hours = model.me?.settings {
                switch which {
                case .hours: HoursSheet(hours: hours)
                case .lengths: LengthsSheet(hours: hours)
                }
            }
        }
    }

    private var linkLine: some View {
        let link = model.me?.link ?? model.credentials?.link
        return Line(title: "Your link", detail: link?.host() ?? "", trailing: "Copy") {
            UIPasteboard.general.url = link
        }
    }

    @ViewBuilder private func hosted(_ me: Me) -> some View {
        Card {
            linkLine
            Rule()
            Line(title: "Hours", detail: Words.hours(me.settings, model.times), trailing: "›") { editing = .hours }
            Rule()
            Line(title: "Kinds of meeting", detail: Words.lengths(me.settings.lengths), trailing: "›") { editing = .lengths }
            Rule()
            Line(title: "Calendar", detail: "Google · " + me.email)
        }
        if let service = model.service {
            let rule = Words.assistants(service.bookings.fromAgents)
            SectionLabel(text: "Assistants and agents")
            Card { Line(title: rule.0, detail: rule.1) }
        }
        SectionLabel(text: "Plan")
        Card {
            Line(title: Words.plan(me.plan), detail: Words.planDates(me.plan, model.times), trailing: "›") {
                openURL(AccountAPI.origin)
            }
            Rule()
            Toggle(isOn: Binding(get: { me.paused }, set: { paused in Task { await model.pause(paused) } })) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Pause my link").font(Brand.strong()).foregroundStyle(Brand.navy)
                    Text("Nobody can book until you turn it back on").font(Brand.small()).foregroundStyle(Brand.slate)
                }
            }
            .toggleStyle(BrandSwitch())
            .disabled(model.busy)
        }
        SectionLabel(text: "Signed-in phones")
        Card {
            ForEach(Array(me.devices.enumerated()), id: \.element.id) { index, device in
                if index > 0 { Rule() }
                if device.thisDevice == true {
                    Line(title: device.name, detail: "This phone · Since " + model.times.day(device.created))
                } else {
                    Line(title: device.name, detail: "Since " + model.times.day(device.created), trailing: "Sign out") {
                        Task { await model.signOut(device: device) }
                    }
                }
            }
        }
        WordButton(label: "More on my.askforatime.com") { openURL(AccountAPI.origin) }
        WordButton(label: "Sign out") { Task { await model.disconnect() } }
    }

    /// A self-hoster's settings live in their deployment, so the app only shows them.
    @ViewBuilder private var selfHosted: some View {
        Card { linkLine }
        if let service = model.service {
            SectionLabel(text: "Kinds of meeting")
            Card {
                ForEach(Array(service.eventTypes.enumerated()), id: \.element.id) { index, type in
                    if index > 0 { Rule() }
                    if let page = type.bookingPage {
                        Line(title: type.title, detail: "\(type.minutes) min", trailing: "Open") { openURL(page) }
                    } else {
                        Line(title: type.title, detail: "\(type.minutes) min")
                    }
                }
            }
            let rule = Words.assistants(service.bookings.fromAgents)
            SectionLabel(text: "Assistants and agents")
            Card { Line(title: rule.0, detail: rule.1) }
            Card { Line(title: "Time zone", detail: service.timeZone.replacingOccurrences(of: "_", with: " ")) }
            Text("These come from the settings you deployed Tim with.")
                .font(Brand.small()).foregroundStyle(Brand.slate).frame(maxWidth: .infinity, alignment: .leading)
        }
        WordButton(label: "Disconnect this phone") { Task { await model.disconnect() } }
    }
}

/// The top of a settings sheet: what it changes, Cancel and Save.
private struct SheetFrame<Content: View>: View {
    var title: String
    var canSave: Bool
    var save: () async -> Void
    @ViewBuilder var content: Content
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    if let problem = model.problem { Problem(text: problem) }
                    content
                }
                .padding(20)
            }
            .background(Brand.sky.ignoresSafeArea())
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(model.busy ? "Saving…" : "Save") { Task { await save() } }
                        .disabled(!canSave || model.busy)
                }
            }
        }
    }
}

private struct HoursSheet: View {
    @State var hours: Hours
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var from = Date()
    @State private var until = Date()

    var body: some View {
        SheetFrame(title: "Hours", canSave: !hours.days.isEmpty && clock(from) < clock(until)) {
            hours.start = clock(from)
            hours.end = clock(until)
            if await model.save(hours) { dismiss() }
        } content: {
            let calendar = Calendar(identifier: .gregorian)
            SectionLabel(text: "When you meet")
            Choices(columns: 7, largeTextColumns: 4, spacing: 6) {
                ForEach(Array(Hours.allDays.enumerated()), id: \.element) { index, day in
                    // Mon is index 0; the calendar's symbols start on Sunday.
                    let weekday = (index + 1) % 7
                    Choice(label: calendar.veryShortStandaloneWeekdaySymbols[weekday],
                           spoken: calendar.standaloneWeekdaySymbols[weekday],
                           picked: hours.days.contains(day)) {
                        let on = !hours.days.contains(day)
                        hours.days = Hours.allDays.filter { $0 == day ? on : hours.days.contains($0) }
                    }
                }
            }
            Card {
                ClockLine(label: "From", time: $from)
                Rule()
                ClockLine(label: "Until", time: $until)
                Rule()
                let here = TimeZone.current.identifier
                if hours.zone == here {
                    Line(title: "Time zone", detail: hours.zone.replacingOccurrences(of: "_", with: " "))
                } else {
                    Line(title: "Time zone", detail: hours.zone.replacingOccurrences(of: "_", with: " "), trailing: "Use this phone’s") {
                        hours.zone = here
                    }
                }
            }
        }
        .onAppear {
            from = date(hours.start)
            until = date(hours.end)
        }
    }

    private func date(_ text: String) -> Date {
        let parts = text.split(separator: ":").compactMap { Int($0) }
        return Calendar.current.date(from: DateComponents(hour: parts.first ?? 9, minute: parts.last ?? 0)) ?? .now
    }

    private func clock(_ date: Date) -> String {
        let c = Calendar.current.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
    }
}

private struct ClockLine: View {
    var label: String
    @Binding var time: Date

    var body: some View {
        Row {
            Text(label).font(Brand.strong()).foregroundStyle(Brand.navy)
                .frame(maxWidth: .infinity, alignment: .leading).accessibilityHidden(true)
            DatePicker(label, selection: $time, displayedComponents: .hourAndMinute).labelsHidden()
        }
        .padding(.horizontal, 16).padding(.vertical, 8)
    }
}

private struct LengthsSheet: View {
    @State var hours: Hours
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetFrame(title: "Kinds of meeting", canSave: !hours.lengths.isEmpty) {
            if await model.save(hours) { dismiss() }
        } content: {
            Text("How long can people book you for?")
                .font(Brand.small()).foregroundStyle(Brand.slate).frame(maxWidth: .infinity, alignment: .leading)
            Choices(columns: 4, largeTextColumns: 2, spacing: 8) {
                ForEach(Hours.allLengths, id: \.self) { length in
                    Choice(label: "\(length) min", spoken: "\(length) minutes", picked: hours.lengths.contains(length)) {
                        let on = !hours.lengths.contains(length)
                        hours.lengths = Hours.allLengths.filter { $0 == length ? on : hours.lengths.contains($0) }
                    }
                }
            }
        }
    }
}
