import SwiftUI

/// One booking: when, who, where, and what the owner can do with it.
struct BookingView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.dismiss) private var dismiss
    var token: String
    @State private var cancelling = false

    var body: some View {
        Group {
            if let booking = model.booking(token) { content(booking) } else { Color.clear.onAppear { dismiss() } }
        }
        .background(Brand.sky.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
    }

    private func content(_ booking: Booking) -> some View {
        let times = model.times
        return ScrollView {
            VStack(spacing: 16) {
                HStack(spacing: 12) {
                    Tim(mood: Words.mood(booking), size: 64)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(model.title(of: booking.eventType)).font(Brand.heading()).foregroundStyle(Brand.navy)
                            .accessibilityAddTraits(.isHeader)
                        Text(times.span(booking.start, booking.end)).font(Brand.strong()).foregroundStyle(Brand.navy)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                if let problem = model.problem { Problem(text: problem) }
                Card {
                    Line(title: booking.guestEmail, trailing: "Guest")
                    if let others = booking.additionalEmails, !others.isEmpty {
                        Rule()
                        Line(title: "Also invited", detail: others.joined(separator: ", "))
                    }
                    if let meeting = booking.meetingUrl {
                        Rule()
                        Line(title: "Where", detail: meeting.absoluteString.replacingOccurrences(of: "https://", with: ""),
                             trailing: "Join") { openURL(meeting) }
                    }
                    Rule()
                    Line(title: booking.isHeld ? "Held" : "Booked", detail: Words.how(booking))
                }
                VStack(spacing: 10) {
                    if booking.status == "confirmed" {
                        MainButton(label: "Move it") {
                            model.outgoing = Outgoing(text: Messages.move(booking, times),
                                                      title: ShareTitle.move(booking, times), url: booking.manageUrl)
                        }
                        Text("Your guest gets a link to pick another time.")
                            .font(Brand.small()).foregroundStyle(Brand.slate).multilineTextAlignment(.center)
                    }
                    QuietButton(label: "Email the guest") {
                        if let mail = URL(string: "mailto:" + booking.guestEmail) { openURL(mail) }
                    }
                    if booking.canCancel {
                        QuietButton(label: booking.isHeld ? "Let this time go" : "Cancel the meeting", color: Brand.red) {
                            cancelling = true
                        }
                    }
                }
                SectionLabel(text: "What happened")
                // The service keeps no history yet, so this is one sentence about where it stands.
                Text(Words.status(booking, times))
                    .font(Brand.body()).foregroundStyle(Brand.navy)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 20).padding(.vertical, 8)
        }
        .alert(booking.isHeld ? "Let it go?" : "Cancel it?", isPresented: $cancelling) {
            Button(booking.isHeld ? "Let it go" : "Cancel the meeting", role: .destructive) {
                Task { await model.cancel(booking) }
            }
            Button("Keep it", role: .cancel) {}
        } message: {
            Text(booking.isHeld
                ? "\(times.dayAndTime(booking.start)) opens up for someone else."
                : "I’ll take it off both calendars and tell \(booking.guestEmail).")
        }
    }
}
