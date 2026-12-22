import SwiftUI

/// Home: the times to offer, ready to send, and what's coming up.
struct HomeView: View {
    @Environment(AppModel.self) private var model
    @State private var showSettings = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    AskCard()
                }
                .listRowBackground(Brand.sky.opacity(0.6))
                Section("Coming up") {
                    if model.bookings.isEmpty {
                        Text(model.loading ? "Checking your calendar…" : "Nothing booked yet.")
                            .font(Brand.body()).foregroundStyle(.secondary)
                    }
                    ForEach(model.bookings) { booking in
                        NavigationLink(value: booking) { BookingRow(booking: booking, zone: model.zone) }
                    }
                }
                if let problem = model.problem {
                    Section { Text(problem).foregroundStyle(Brand.coral) }
                }
            }
            .navigationTitle(greeting)
            .navigationDestination(for: Booking.self) { BookingView(booking: $0) }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showSettings = true } label: { Image(systemName: "gearshape") }
                        .accessibilityLabel("Settings")
                }
            }
            .sheet(isPresented: $showSettings) { SettingsView() }
            .refreshable { await model.refresh() }
            .task { await model.refresh() }
        }
    }

    private var greeting: String {
        if let me = model.me { return "Hi, \(me.displayName)" }
        return "Ask for a time"
    }
}

extension Booking: Hashable {
    func hash(into hasher: inout Hasher) { hasher.combine(booking) }
}

struct BookingRow: View {
    var booking: Booking
    var zone: TimeZone

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(booking.start.formatted(in: zone, .dateTime.weekday(.wide).month().day().hour().minute()))
                .font(Brand.body().weight(.semibold))
            HStack(spacing: 6) {
                Text(booking.guestEmail)
                if booking.status == "awaiting_confirmation" {
                    Text("Waiting for them to confirm").foregroundStyle(Brand.coral)
                }
            }
            .font(Brand.body(14)).foregroundStyle(.secondary)
        }
        .padding(.vertical, 4)
    }
}

/// Three open times as chips, and one button that turns the chosen ones into a link to send.
struct AskCard: View {
    @Environment(AppModel.self) private var model
    @State private var type: EventType?
    @State private var ordered: [Slot] = []
    @State private var page = 0
    @State private var chosen: Set<Slot> = []
    @State private var invite: Invite?
    @State private var working = false
    @State private var problem: String?

    private var shown: [Slot] { Suggestions.page(ordered, page) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Tim(mood: model.me?.takingBookings == false ? .resting : .asking, size: 44)
                Text(model.me?.takingBookings == false ? "Your link is resting." : "Who are we asking?")
                    .font(Brand.title(20))
            }
            if model.eventTypes.count > 1 {
                Picker("Meeting", selection: $type) {
                    ForEach(model.eventTypes) { Text("\($0.minutes) min").tag(Optional($0)) }
                }
                .pickerStyle(.segmented)
            }
            if shown.isEmpty {
                Text(working ? "Finding open times…" : "No open times in the next three weeks.")
                    .font(Brand.body(15)).foregroundStyle(.secondary)
            } else {
                ViewThatFits {
                    HStack { chips }
                    VStack(alignment: .leading) { chips }
                }
                Button("Other times") {
                    page = Suggestions.page(ordered, page + 1).isEmpty ? 0 : page + 1
                    chosen = Set(shown)
                }
                .font(Brand.body(15))
            }
            if let invite {
                ShareLink(item: invite.url, message: Text("Do any of these work? Pick one and you’re booked.")) {
                    Label("Send these times", systemImage: "square.and.arrow.up")
                }
                .buttonStyle(PrimaryStyle())
            } else {
                Button("Make my link") { Task { await makeInvite() } }
                    .buttonStyle(PrimaryStyle()).disabled(chosen.isEmpty || working)
            }
            if let problem { Text(problem).font(Brand.body(14)).foregroundStyle(Brand.coral) }
        }
        .padding(.vertical, 8)
        .task(id: model.eventTypes) { if type == nil || !model.eventTypes.contains(type!) { type = model.eventTypes.first } }
        .task(id: type) { await load() }
        .onChange(of: chosen) { invite = nil }
    }

    @ViewBuilder private var chips: some View {
        ForEach(shown, id: \.self) { slot in
            Button(slot.start.formatted(in: model.zone, .dateTime.weekday(.abbreviated).hour().minute())) {
                if chosen.contains(slot) { chosen.remove(slot) } else { chosen.insert(slot) }
            }
            .buttonStyle(ChipStyle(selected: chosen.contains(slot)))
        }
    }

    /// Reads weeks 0 to 2 and orders them by the shared rule.
    private func load() async {
        guard let type, let link = model.link else { return }
        working = true
        defer { working = false }
        var slots: [Slot] = []
        for number in 0...2 {
            guard let week = try? await link.availability(type.name, week: number, zone: model.zone.identifier) else { break }
            slots += week.slots
            if week.week >= week.lastWeek { break }
        }
        ordered = Suggestions.order(slots, zone: model.zone)
        page = 0
        chosen = Set(Suggestions.page(ordered, 0))
        invite = nil
    }

    private func makeInvite() async {
        guard let type, let link = model.link else { return }
        working = true
        defer { working = false }
        do {
            invite = try await link.invite(type.name, starts: chosen.map(\.start).sorted(), guestEmail: nil)
            problem = nil
        } catch {
            problem = error.localizedDescription
            if (error as? ServiceError)?.status == 409 { await load() }
        }
    }
}
