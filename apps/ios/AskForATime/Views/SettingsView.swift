import SwiftUI

/// Settings: the same hours the account page edits, the pause switch, and signed-in devices.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var hours = Hours(zone: TimeZone.current.identifier, days: [], start: "09:00", end: "17:00", lengths: [30])
    @State private var displayName = ""
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Form {
                if let me = model.me {
                    hosted(me)
                } else {
                    Section {
                        Text("Your hours live in your own copy’s settings. Change them there and they show up here.")
                    }
                    Section { Button("Sign out", role: .destructive) { Task { await model.signOut() } } }
                }
            }
            .navigationTitle("Settings")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
                if model.me != nil {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            Task {
                                saving = true
                                if await model.save(hours, displayName: displayName) { dismiss() }
                                saving = false
                            }
                        }
                        .disabled(saving || !valid)
                    }
                }
            }
            .onAppear {
                if let me = model.me {
                    hours = me.settings
                    displayName = me.displayName
                }
            }
        }
    }

    private var valid: Bool {
        !hours.days.isEmpty && !hours.lengths.isEmpty && hours.start < hours.end
            && !displayName.trimmingCharacters(in: .whitespaces).isEmpty
    }

    @ViewBuilder private func hosted(_ me: Me) -> some View {
        Section {
            Toggle("Taking bookings", isOn: Binding(get: { !me.paused }, set: { on in Task { await model.setPaused(!on) } }))
            Link(me.link.host() ?? me.link.absoluteString, destination: me.link)
        } footer: {
            if !["trialing", "active", "past_due"].contains(me.plan.status) {
                Text("Your link opens once your plan starts at my.askforatime.com.")
            }
        }
        Section("Your name, as guests see it") {
            TextField("Name", text: $displayName)
        }
        Section("Your hours") {
            Picker("Time zone", selection: $hours.zone) {
                ForEach(TimeZone.knownTimeZoneIdentifiers, id: \.self) { Text($0.replacingOccurrences(of: "_", with: " ")).tag($0) }
            }
            HStack {
                ForEach(Hours.allDays, id: \.self) { day in
                    Button(String(day.prefix(2)).capitalized) { toggle(&hours.days, day, order: Hours.allDays) }
                        .buttonStyle(ChipStyle(selected: hours.days.contains(day)))
                }
            }
            .buttonStyle(.plain)
            DatePicker("From", selection: time(\.start), displayedComponents: .hourAndMinute)
            DatePicker("To", selection: time(\.end), displayedComponents: .hourAndMinute)
        }
        Section("Meeting lengths") {
            HStack {
                ForEach(Hours.allLengths, id: \.self) { minutes in
                    Button("\(minutes) min") { toggle(&hours.lengths, minutes, order: Hours.allLengths) }
                        .buttonStyle(ChipStyle(selected: hours.lengths.contains(minutes)))
                }
            }
            .buttonStyle(.plain)
        }
        Section("Signed in") {
            ForEach(me.devices) { device in
                HStack {
                    Text(device.name)
                    Spacer()
                    if device.thisDevice == true { Text("This phone").foregroundStyle(.secondary) }
                }
                .swipeActions {
                    Button("Sign out", role: .destructive) { Task { await model.signOut(device: device) } }
                }
            }
        }
        Section {
            Button("Sign out", role: .destructive) { Task { await model.signOut() } }
        } footer: {
            Text("Plans and deleting your account are at my.askforatime.com.")
        }
    }

    private func toggle<T: Equatable>(_ list: inout [T], _ value: T, order: [T]) {
        if list.contains(value) { list.removeAll { $0 == value } } else { list.append(value) }
        list = order.filter { list.contains($0) }
    }

    /// An "HH:mm" field as a time of day for the picker.
    private func time(_ field: WritableKeyPath<Hours, String>) -> Binding<Date> {
        let calendar = Calendar.current
        return Binding(
            get: {
                let parts = hours[keyPath: field].split(separator: ":").compactMap { Int($0) }
                return calendar.date(from: DateComponents(hour: parts.first ?? 9, minute: parts.last ?? 0)) ?? .now
            },
            set: { date in
                let c = calendar.dateComponents([.hour, .minute], from: date)
                hours[keyPath: field] = String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
            }
        )
    }
}
