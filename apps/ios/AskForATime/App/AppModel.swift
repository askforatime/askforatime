import AuthenticationServices
import Foundation
import Observation

/// The ask sheet: up to three times, and which of them to send.
struct Ask: Equatable {
    var eventType: EventType
    /// Nil while Tim is still looking.
    var times: [Date]?
    var leftOut: Set<Date> = []
    var hasOthers = false
    var sending = false
    var problem: String?

    var chosen: [Date] { (times ?? []).filter { !leftOut.contains($0) } }
}

/// Text handed to the share sheet, with what the sheet's header says about it.
struct Outgoing: Identifiable {
    let id = UUID()
    var text: String
    var title: String
    var url: URL
}

/// Everything the screens share: who is signed in, their account, their bookings and the ask.
@MainActor
@Observable
final class AppModel {
    var credentials: Credentials?
    var me: Me?
    var service: ServiceDescription?
    var bookings: [Booking] = []
    /// Nil while Tim is still looking.
    var nextFree: [Date]?
    var ask: Ask?
    var outgoing: Outgoing?
    var problem: String?
    var busy = false

    let account = AccountAPI()
    let times = Times()
    private var found: [Slot] = []
    private var page = 0
    private static let weeks = 3

    init() {
        credentials = Keychain.load()
    }

    var link: LinkAPI? { credentials.map { LinkAPI(link: $0.link, key: $0.key) } }
    /// A paused or unpaid link answers nothing, so there is nothing to ask it.
    var isResting: Bool { me?.takingBookings == false }
    var canAsk: Bool { service != nil && !isResting }
    var held: [Booking] { bookings.filter(\.isHeld) }
    var upcoming: [Booking] { bookings.filter(\.isUpcoming) }

    func booking(_ token: String) -> Booking? { bookings.first { $0.booking == token } }

    /// The name of a kind of meeting, or its slug when the owner has since removed it.
    func title(of eventType: String) -> String {
        service?.eventTypes.first { $0.name == eventType }?.title ?? eventType
    }

    // MARK: Signing in

    func signInWithGoogle() async {
        busy = true
        defer { busy = false }
        do {
            let signedIn = try await GoogleSignIn().signIn(account: account)
            remember(Credentials(kind: .hosted, link: signedIn.link, key: signedIn.deviceKey))
        } catch is CancellationError {
            return
        } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
            return
        } catch {
            problem = error.localizedDescription
            return
        }
        busy = false
        await refresh()
    }

    /// A self-hoster connects with their own link and owner key, as an assistant would.
    func connect(link text: String, ownerKey: String) async {
        var text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.isEmpty, !text.contains("://") { text = "https://" + text }
        let key = ownerKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: text), url.scheme == "https", let host = url.host(), host.contains(".") else {
            problem = "That doesn’t look like a link."
            return
        }
        guard !key.isEmpty else {
            problem = "I need your owner key, too."
            return
        }
        let candidate = Credentials(kind: .selfHosted, link: URL(string: "https://\(host)")!, key: key)
        busy = true
        do {
            let api = LinkAPI(link: candidate.link, key: candidate.key)
            _ = try await api.describe()
            // Only the owner may list bookings, so this proves the key.
            do {
                _ = try await api.bookings()
            } catch let error as ServiceError where error.status == 401 || error.status == 403 {
                throw ServiceError(status: 403, code: "forbidden", message: Words.wrongKey)
            }
            remember(candidate)
        } catch {
            busy = false
            problem = error.localizedDescription
            return
        }
        busy = false
        await refresh()
    }

    private func remember(_ credentials: Credentials) {
        Keychain.save(credentials)
        self.credentials = credentials
        problem = nil
    }

    func disconnect() async {
        if let credentials, credentials.kind == .hosted { try? await account.signOut(key: credentials.key) }
        forget()
    }

    private func forget(_ problem: String? = nil) {
        Keychain.clear()
        credentials = nil
        me = nil
        service = nil
        bookings = []
        nextFree = nil
        ask = nil
        self.problem = problem
    }

    /// A 401 means this phone's key was signed out somewhere else.
    private func show(_ error: Error) {
        if let error = error as? ServiceError, error.signedOut { forget(Words.signedOut) } else { problem = error.localizedDescription }
    }

    // MARK: Reading

    func refresh() async {
        guard let credentials, let link, !busy else { return }
        busy = true
        problem = nil
        defer { busy = false }
        do {
            if credentials.kind == .hosted {
                me = try await account.me(key: credentials.key)
                if isResting {
                    nextFree = []
                    return
                }
            }
            async let listed = link.bookings()
            service = try await link.describe()
            if let first = service?.eventTypes.first {
                found = try await look(first)
                nextFree = Suggestions.page(found, 0).map(\.start)
            } else {
                nextFree = []
            }
            bookings = try await listed
        } catch {
            show(error)
        }
    }

    /// Weeks 0 to 2, ordered by the shared rule.
    private func look(_ type: EventType) async throws -> [Slot] {
        guard let link else { return [] }
        var open: [Slot] = []
        var week = 0
        while week < Self.weeks {
            let listed = try await link.availability(type.name, week: week, zone: times.zone.identifier)
            open += listed.slots
            if week >= listed.lastWeek { break }
            week += 1
        }
        return Suggestions.order(open, zone: times.zone)
    }

    // MARK: Asking

    func startAsk() {
        guard let first = service?.eventTypes.first else { return }
        pick(first)
    }

    func pick(_ type: EventType) {
        ask = Ask(eventType: type)
        Task { await lookForAsk(type) }
    }

    private func lookForAsk(_ type: EventType, problem: String? = nil) async {
        do {
            found = try await look(type)
            page = 0
            let shown = Suggestions.page(found, 0).map(\.start)
            update { $0 = Ask(eventType: type, times: shown, hasOthers: found.count > shown.count, problem: problem) }
        } catch {
            update { $0.times = []; $0.problem = error.localizedDescription }
        }
    }

    func otherTimes() {
        page = Suggestions.page(found, page + 1).isEmpty ? 0 : page + 1
        update { $0.times = Suggestions.page(found, page).map(\.start); $0.leftOut = []; $0.problem = nil }
    }

    func toggle(_ time: Date) {
        update { ask in
            var leftOut = ask.leftOut
            if leftOut.contains(time) { leftOut.remove(time) } else { leftOut.insert(time) }
            // At least one time stays in.
            if !(ask.times ?? []).allSatisfy(leftOut.contains) { ask.leftOut = leftOut }
        }
    }

    func send() async {
        guard let ask, let link, !ask.chosen.isEmpty else { return }
        update { $0.sending = true; $0.problem = nil }
        do {
            let invite = try await link.invite(ask.eventType.name, starts: ask.chosen, guestEmail: nil)
            self.ask = nil
            outgoing = Outgoing(text: Messages.invite(invite.url, count: ask.chosen.count),
                                title: ShareTitle.invite(ask.chosen, times), url: invite.url)
        } catch let error as ServiceError where error.status == 409 {
            update { $0.times = nil; $0.leftOut = []; $0.sending = false }
            await lookForAsk(ask.eventType, problem: Words.taken)
        } catch {
            update { $0.sending = false; $0.problem = error.localizedDescription }
        }
    }

    /// Tapping one free time on Home sends just that one.
    func sendOnly(_ time: Date) async {
        guard let link, let type = service?.eventTypes.first else { return }
        do {
            let invite = try await link.invite(type.name, starts: [time], guestEmail: nil)
            outgoing = Outgoing(text: Messages.invite(invite.url, count: 1), title: ShareTitle.invite([time], times), url: invite.url)
        } catch {
            show(error)
        }
    }

    func shareLink() {
        guard let credentials else { return }
        let url = me?.link ?? credentials.link
        outgoing = Outgoing(text: Messages.link(url), title: ShareTitle.link, url: url)
    }

    private func update(_ change: (inout Ask) -> Void) {
        guard var current = ask else { return }
        change(&current)
        ask = current
    }

    // MARK: Changing

    func cancel(_ booking: Booking) async {
        guard let link else { return }
        do {
            let cancelled = try await link.cancel(booking)
            // Only the list says how a booking came in, so that part is kept.
            bookings = bookings.map {
                guard $0.booking == booking.booking else { return $0 }
                var kept = cancelled
                kept.channel = $0.channel
                kept.agent = $0.agent
                return kept
            }
        } catch {
            show(error)
        }
    }

    /// Saves hours from the Hours or Kinds of meeting sheet. True when the account took them.
    func save(_ hours: Hours) async -> Bool {
        guard let me, let key = credentials?.key else { return false }
        await act { self.me = try await self.account.save(hours, displayName: me.displayName, key: key) }
        guard problem == nil else { return false }
        await refresh()
        return true
    }

    func pause(_ paused: Bool) async {
        guard let key = credentials?.key else { return }
        await act { self.me = try await self.account.pause(paused, key: key) }
        await refresh()
    }

    func signOut(device: Device) async {
        guard let key = credentials?.key else { return }
        await act {
            try await self.account.signOut(device: device.id, key: key)
            self.me = try await self.account.me(key: key)
        }
    }

    private func act(_ work: () async throws -> Void) async {
        busy = true
        problem = nil
        defer { busy = false }
        do { try await work() } catch { show(error) }
    }
}
