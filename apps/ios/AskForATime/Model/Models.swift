import Foundation

/// The owner's account, as `GET /app/me` answers on the account host.
struct Me: Codable, Equatable {
    var name: String
    var link: URL
    var displayName: String
    var email: String
    var settings: Hours
    var paused: Bool
    var takingBookings: Bool
    var plan: Plan
    var devices: [Device]
}

/// `POST /app/token`'s answer: the device key, and the account it signs in to.
struct SignedIn: Codable {
    var deviceKey: String
    var deviceId: String
    var name: String
    var link: URL
    var displayName: String
}

/// The owner's hours. The same record the account page at my.askforatime.com edits.
struct Hours: Codable, Equatable {
    var zone: String
    var days: [String]
    var start: String
    var end: String
    var lengths: [Int]

    static let allDays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
    static let allLengths = [15, 30, 45, 60]
}

struct Plan: Codable, Equatable {
    var status: String
    var renews: Date?
    var ends: Date?
}

struct Device: Codable, Equatable, Identifiable {
    var id: String
    var name: String
    var created: Date
    var thisDevice: Bool?
}

/// One booking, in the one shape every surface returns.
struct Booking: Codable, Equatable, Identifiable {
    var booking: String
    var status: String
    var eventType: String
    var minutes: Int
    var start: Date
    var end: Date
    var timeZone: String
    var guestEmail: String
    var additionalEmails: [String]?
    var meetingUrl: URL?
    var confirmBy: Date?
    var manageUrl: URL
    var channel: String?
    var agent: String?

    var id: String { booking }
    var isHeld: Bool { status == "awaiting_confirmation" }
    var isUpcoming: Bool { ["confirmed", "pending", "rescheduling"].contains(status) }
    var canCancel: Bool { isHeld || isUpcoming }
}

struct BookingList: Codable { var bookings: [Booking] }

struct EventType: Codable, Equatable, Identifiable, Hashable {
    var name: String
    var title: String
    var minutes: Int
    var bookingPage: URL?
    var id: String { name }
}

/// `service.describe`: whose calendar this is, what it offers and how assistants book it.
struct ServiceDescription: Codable, Equatable {
    struct Rules: Codable, Equatable {
        var fromAgents: String
    }
    var owner: String
    var timeZone: String
    var eventTypes: [EventType]
    var bookings: Rules
}

struct EventTypeList: Codable { var eventTypes: [EventType] }

struct Slot: Codable, Equatable, Hashable {
    var start: Date
    var end: Date
}

struct Availability: Codable {
    var eventType: String
    var minutes: Int
    var timeZone: String
    var week: Int
    var lastWeek: Int
    var slots: [Slot]
}

/// `invites.create`'s answer: one link that offers the guest only the times the owner picked.
struct Invite: Codable {
    var invite: String
    var url: URL
    var starts: [Date]
    var expires: Date
}

/// Every refusal, on the account host and on the link: `{"error": {"code", "message"}}`.
struct APIErrorBody: Codable {
    struct Detail: Codable {
        var code: String
        var message: String
    }
    var error: Detail
}

extension JSONDecoder {
    /// Snake case keys and ISO 8601 dates, with or without fractional seconds.
    static let service: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            if let date = ISO8601.fractional.date(from: text) ?? ISO8601.plain.date(from: text) {
                return date
            }
            throw DecodingError.dataCorrupted(
                .init(codingPath: decoder.codingPath, debugDescription: "Not an ISO 8601 time: \(text)"))
        }
        return decoder
    }()
}

extension JSONEncoder {
    static let service: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.keyEncodingStrategy = .convertToSnakeCase
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(ISO8601.plain.string(from: date))
        }
        return encoder
    }()
}

enum ISO8601 {
    static let fractional: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    static let plain: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()
}
