import SwiftUI

enum Route: Hashable {
    case settings
    case booking(String)
}

/// Home: Ask for a time, your next free times, what's waiting and what's coming up.
struct HomeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var path: [Route] = []

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(spacing: 18) {
                    HStack(spacing: 12) {
                        Tim(mood: .asking, size: 48)
                        Text(Words.greeting(model.me?.displayName ?? model.service?.owner))
                            .font(Brand.heading(26)).foregroundStyle(Brand.navy).lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityAddTraits(.isHeader)
                        WordButton(label: "Settings") { path.append(.settings) }
                    }
                    if let problem = model.problem { Problem(text: problem) }
                    MainButton(label: "Ask for a time", height: 64, enabled: model.canAsk) { model.startAsk() }
                    if model.isResting { resting } else { nextFree }
                    if !model.held.isEmpty { waiting }
                    if !model.isResting { comingUp }
                }
                .padding(.horizontal, 20).padding(.vertical, 12)
            }
            .background(Brand.sky.ignoresSafeArea())
            .refreshable { await model.refresh() }
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: Route.self) { route in
                switch route {
                case .settings: SettingsView()
                case .booking(let token): BookingView(token: token)
                }
            }
        }
        .sheet(isPresented: Binding(get: { model.ask != nil }, set: { if !$0 { model.ask = nil } })) {
            AskSheet().presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
        }
    }

    /// The link takes no bookings, and what turns it back on.
    @ViewBuilder private var resting: some View {
        Card(color: Brand.cream) {
            if model.me?.paused == true {
                Line(title: "Your link is paused", detail: "Nobody can book until you turn it back on.", trailing: "Turn on") {
                    Task { await model.pause(false) }
                }
            } else {
                Line(title: "Your link needs a plan", detail: "Start one on my.askforatime.com, and I’ll take it from there.", trailing: "Open") {
                    openURL(AccountAPI.origin)
                }
            }
        }
    }

    private var nextFree: some View {
        VStack(spacing: 8) {
            SectionLabel(text: "Your next free times")
            if let free = model.nextFree, !free.isEmpty {
                HStack(spacing: 8) {
                    ForEach(free, id: \.self) { time in
                        Button { Task { await model.sendOnly(time) } } label: {
                            Text(model.times.shortDay(time) + "\n" + model.times.time(time))
                                .font(Brand.strong(14)).foregroundStyle(Brand.navy).multilineTextAlignment(.center)
                                .frame(maxWidth: .infinity, minHeight: 48).padding(10)
                                .background(RoundedRectangle(cornerRadius: 20).fill(.white))
                                .overlay(RoundedRectangle(cornerRadius: 20).strokeBorder(Brand.navy, lineWidth: 2))
                        }
                        .buttonStyle(Pressed())
                        .accessibilityHint("Sends just this time")
                    }
                }
            } else {
                Text(model.nextFree == nil ? "Let me check your calendar…" : "Nothing is open in the next three weeks.")
                    .font(Brand.small()).foregroundStyle(Brand.slate).frame(maxWidth: .infinity, alignment: .leading)
            }
            // "share your link" is the tap target, as on the board.
            Text("Tap one to send just that time, or [share your link](askforatime-share:link).")
                .font(Brand.small()).foregroundStyle(Brand.slate).tint(Brand.navy)
                .frame(maxWidth: .infinity, alignment: .leading)
                .environment(\.openURL, OpenURLAction { _ in model.shareLink(); return .handled })
                .accessibilityAction(named: "Share your link") { model.shareLink() }
        }
    }

    private var waiting: some View {
        VStack(spacing: 8) {
            SectionLabel(text: "Waiting on")
            ForEach(model.held) { booking in
                Card(color: Brand.cream) {
                    Line(title: Words.holder(booking) + " held " + model.times.chip(booking.start),
                         detail: Words.waiting(booking, model.times), trailing: "›") { path.append(.booking(booking.booking)) }
                }
            }
        }
    }

    private var comingUp: some View {
        VStack(spacing: 0) {
            SectionLabel(text: "Coming up")
            if model.upcoming.isEmpty {
                Text(model.nextFree == nil ? "One moment…" : "Nothing yet. Ask someone for a time!")
                    .font(Brand.small()).foregroundStyle(Brand.slate)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.top, 8)
            }
            ForEach(Array(model.upcoming.enumerated()), id: \.element.id) { index, booking in
                if index > 0 { Rule(inset: 0) }
                Line(title: model.title(of: booking.eventType) + " with " + booking.guestEmail,
                     detail: model.times.dayAndTime(booking.start) + " · " + Words.booked(booking),
                     trailing: "›", inset: 0) { path.append(.booking(booking.booking)) }
            }
        }
    }
}
