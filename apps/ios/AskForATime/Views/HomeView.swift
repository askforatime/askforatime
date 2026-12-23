import SwiftUI

enum Route: Hashable {
    case settings
    case booking(String)
}

/// Home, with what you pick beside it: one screen at a time on a phone, two halves where the space
/// is wide, as on iPhone Duo opened (boards 17 and 18). The halves are laid out here because a
/// split view may float Home over the other one.
struct HomeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var selected: Route?
    @State private var twoPanes = false

    var body: some View {
        GeometryReader { screen in
            let edges = screen.safeAreaInsets
            let across = screen.size.width + edges.leading + edges.trailing
            let wide = width == .regular && across > screen.size.height + edges.top + edges.bottom
            HStack(spacing: 0) {
                if wide {
                    // Half the whole screen, not of the safe area, so the halves meet at the fold.
                    NavigationStack { home }.frame(width: across / 2 - edges.leading)
                }
                // The same stack either way, so what's open stays open when the phone folds or turns.
                NavigationStack(path: path) {
                    Group {
                        if wide { nothingPicked } else { home }
                    }
                    .navigationDestination(for: Route.self) { route in
                        picked(route).navigationBarBackButtonHidden(wide)
                    }
                }
            }
            .onChange(of: wide, initial: true) { twoPanes = wide }
        }
        .ignoresSafeArea(.keyboard)
        .background(Brand.sky.ignoresSafeArea())
        .sheet(isPresented: Binding(get: { model.ask != nil }, set: { if !$0 { model.ask = nil } })) {
            AskSheet()
        }
    }

    /// What's picked, as the stack's path: going back to Home picks nothing.
    private var path: Binding<[Route]> {
        Binding(get: { selected.map { [$0] } ?? [] }, set: { selected = $0.last })
    }

    private func picked(_ route: Route) -> some View {
        Group {
            switch route {
            case .settings: SettingsView()
            case .booking(let token): BookingView(token: token)
            }
        }
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity)
        .background(Brand.sky.ignoresSafeArea())
    }

    private func open(_ route: Route) { selected = route }

    /// Picked, and showing beside Home.
    private func isOpen(_ route: Route) -> Bool { twoPanes && selected == route }

    private var home: some View {
        ScrollView {
            VStack(spacing: 18) {
                HStack(spacing: 12) {
                    Tim(mood: .asking, size: 48)
                    Text(Words.greeting(model.me?.displayName ?? model.service?.owner))
                        .font(Brand.heading(26)).foregroundStyle(Brand.navy).lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityAddTraits(.isHeader)
                }
                if let problem = model.problem { Problem(text: problem) }
                MainButton(label: "Ask for a time", height: 64, enabled: model.canAsk) { model.startAsk() }
                if model.isResting { resting } else { nextFree }
                if !model.held.isEmpty { waiting }
                if !model.isResting { comingUp }
            }
            .padding(.horizontal, 20).padding(.bottom, 12)
            .frame(maxWidth: 600)
            .frame(maxWidth: .infinity)
        }
        .background(Brand.sky.ignoresSafeArea())
        .refreshable { await model.refresh() }
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(Brand.sky, for: .navigationBar)
        .toolbar {
            // A standard toolbar item, with a title and a symbol, so iPhone Duo can place it
            // along the side when closed.
            ToolbarItem(placement: .topBarTrailing) {
                Button { open(.settings) } label: { Label("Settings", systemImage: "gearshape") }
                    .tint(Brand.navy)
            }
        }
    }

    /// The right pane before anything is picked.
    private var nothingPicked: some View {
        VStack(spacing: 14) {
            Tim(mood: .asking, size: 120)
            Text("Pick a meeting to see it here.").font(Brand.heading(24)).foregroundStyle(Brand.navy)
            Text("Or tap Ask for a time, and I’ll find times that suit you.")
                .font(Brand.body(15)).foregroundStyle(Brand.slate)
        }
        .multilineTextAlignment(.center)
        .padding(40)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // Centred in the half itself, not in what the status icons at the side leave of it.
        .ignoresSafeArea(.container, edges: .horizontal)
        .background(Brand.sky.ignoresSafeArea())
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
                Row(spacing: 8, stackedSpacing: 8) {
                    ForEach(free, id: \.self) { time in
                        Button { Task { await model.sendOnly(time) } } label: {
                            Text(model.times.shortDay(time) + (textSize.isAccessibilitySize ? " " : "\n") + model.times.time(time))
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
                Card(color: isOpen(.booking(booking.booking)) ? .white : Brand.cream) {
                    Line(title: Words.holder(booking) + " held " + model.times.chip(booking.start),
                         detail: Words.waiting(booking, model.times)) { open(.booking(booking.booking)) }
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
                     trailing: "›", inset: 10) { open(.booking(booking.booking)) }
                    .background(RoundedRectangle(cornerRadius: 14).fill(isOpen(.booking(booking.booking)) ? Color.white : .clear))
                    .padding(.horizontal, -10)
            }
        }
    }
}
