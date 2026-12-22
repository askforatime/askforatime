import SwiftUI

/// One booking: when, who, the meeting link, and the two things an owner does with it.
/// Moving it asks the guest again with their own manage link, so they pick the new time.
struct BookingView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    var booking: Booking
    @State private var confirmCancel = false

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(booking.start.formatted(in: model.zone, .dateTime.weekday(.wide).month(.wide).day()))
                        .font(Brand.title(24))
                    Text("\(booking.start.formatted(in: model.zone, .dateTime.hour().minute())) – \(booking.end.formatted(in: model.zone, .dateTime.hour().minute())), \(booking.minutes) min")
                        .font(Brand.body())
                    Text(booking.guestEmail).font(Brand.body()).foregroundStyle(.secondary)
                }
                .padding(.vertical, 6)
            }
            if booking.status == "awaiting_confirmation", let by = booking.confirmBy {
                Section {
                    Text("An assistant asked for this time. It’s held until they confirm by \(by.formatted(in: model.zone, .dateTime.hour().minute())).")
                        .font(Brand.body(15))
                }
            }
            if let meeting = booking.meetingUrl {
                Section { Link("Join the meeting", destination: meeting) }
            }
            Section {
                ShareLink(item: booking.manageUrl,
                          message: Text("Something came up. Could you pick another time that works for you?")) {
                    Label("Move it", systemImage: "arrow.triangle.2.circlepath")
                }
                Button(role: .destructive) { confirmCancel = true } label: {
                    Label("Cancel the meeting", systemImage: "xmark.circle")
                }
            } footer: {
                Text("Moving it sends them their own link to pick a new time.")
            }
            if let agent = booking.agent, !agent.isEmpty {
                Section("Booked by") { Text(agent) }
            }
        }
        .navigationTitle("Meeting")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("Cancel this meeting?", isPresented: $confirmCancel, titleVisibility: .visible) {
            Button("Cancel the meeting", role: .destructive) {
                Task { if await model.cancel(booking) { dismiss() } }
            }
            Button("Keep it", role: .cancel) {}
        } message: {
            Text("\(booking.guestEmail) will get a cancellation.")
        }
    }
}
