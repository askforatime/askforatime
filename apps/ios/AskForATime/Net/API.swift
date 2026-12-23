import Foundation

/// A refusal from the service, carrying the message it is safe to show.
struct ServiceError: LocalizedError, Equatable {
    var status: Int
    var code: String
    var message: String
    var errorDescription: String? { message }
    var signedOut: Bool { status == 401 }
}

/// The one HTTP client: JSON in and out, the key as a bearer token, refusals as `ServiceError`.
struct Client {
    var session: URLSession = .shared

    func get<T: Decodable>(_ url: URL, key: String?) async throws -> T {
        try await send(URLRequest(url: url), key: key)
    }

    func post<T: Decodable, Body: Encodable>(_ url: URL, _ body: Body, key: String?) async throws -> T {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder.service.encode(body)
        return try await send(request, key: key)
    }

    private func send<T: Decodable>(_ request: URLRequest, key: String?) async throws -> T {
        var request = request
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let key { request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization") }
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            if let body = try? JSONDecoder.service.decode(APIErrorBody.self, from: data) {
                throw ServiceError(status: status, code: body.error.code, message: body.error.message)
            }
            throw ServiceError(status: status, code: "unavailable", message: "Tim can’t reach your calendar right now. Try again shortly.")
        }
        return try JSONDecoder.service.decode(T.self, from: data)
    }
}

/// The account host (my.askforatime.com): sign-in, the owner's hours, pause and devices.
/// Only hosted owners have one.
struct AccountAPI {
    static let origin = URL(string: "https://my.askforatime.com")!
    var client = Client()
    var origin = AccountAPI.origin

    private func url(_ path: String) -> URL { origin.appending(path: "app/\(path)") }

    func signInURL(device: String, challenge: String) -> URL {
        var parts = URLComponents(url: url("signin"), resolvingAgainstBaseURL: false)!
        parts.queryItems = [.init(name: "device", value: device), .init(name: "challenge", value: challenge)]
        return parts.url!
    }

    func token(code: String, verifier: String) async throws -> SignedIn {
        try await client.post(url("token"), ["code": code, "verifier": verifier], key: nil)
    }

    func me(key: String) async throws -> Me { try await client.get(url("me"), key: key) }

    func save(_ hours: Hours, displayName: String, key: String) async throws -> Me {
        struct Body: Encodable {
            var displayName: String
            var zone: String
            var days: [String]
            var start: String
            var end: String
            var lengths: [Int]
        }
        let body = Body(displayName: displayName, zone: hours.zone, days: hours.days,
                        start: hours.start, end: hours.end, lengths: hours.lengths)
        return try await client.post(url("settings"), body, key: key)
    }

    func pause(_ paused: Bool, key: String) async throws -> Me {
        try await client.post(url("pause"), ["paused": paused], key: key)
    }

    struct SignedOut: Decodable { var signedOut: String }

    func signOut(device: String? = nil, key: String) async throws {
        let body: [String: String] = device.map { ["device_id": $0] } ?? [:]
        let _: SignedOut = try await client.post(url("signout"), body, key: key)
    }
}

/// The owner's link: the same REST operations every surface runs, called as the owner.
/// Hosted owners send their device key; self-hosters send their owner key.
struct LinkAPI {
    var link: URL
    var key: String
    var client = Client()

    private func url(_ operation: String, _ query: [String: String] = [:]) -> URL {
        var parts = URLComponents(url: link.appending(path: "api/v1/\(operation)"), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { parts.queryItems = query.sorted { $0.key < $1.key }.map { .init(name: $0.key, value: $0.value) } }
        return parts.url!
    }

    func describe() async throws -> ServiceDescription {
        try await client.get(url("service.describe"), key: key)
    }

    func eventTypes() async throws -> [EventType] {
        let list: EventTypeList = try await client.get(url("event-types.list"), key: key)
        return list.eventTypes
    }

    func bookings() async throws -> [Booking] {
        let list: BookingList = try await client.get(url("bookings.list"), key: key)
        return list.bookings
    }

    func availability(_ type: String, week: Int, zone: String) async throws -> Availability {
        try await client.get(url("availability.list", ["event_type": type, "week": String(week), "time_zone": zone]), key: key)
    }

    func invite(_ type: String, starts: [Date], guestEmail: String?) async throws -> Invite {
        struct Body: Encodable {
            var eventType: String
            var starts: [Date]
            var guestEmail: String?
        }
        return try await client.post(url("invites.create"), Body(eventType: type, starts: starts, guestEmail: guestEmail), key: key)
    }

    func cancel(_ booking: Booking) async throws -> Booking {
        try await client.post(url("bookings.cancel"), ["booking": booking.booking], key: key)
    }
}
