import AuthenticationServices
import Foundation
import Observation

/// Everything the screens share: who is signed in, their account and their bookings.
@MainActor
@Observable
final class AppModel {
    var credentials: Credentials?
    var me: Me?
    var bookings: [Booking] = []
    var eventTypes: [EventType] = []
    var problem: String?
    var loading = false

    let account = AccountAPI()

    init() {
        credentials = Keychain.load()
    }

    var link: LinkAPI? { credentials.map { LinkAPI(link: $0.link, key: $0.key) } }
    var isHosted: Bool { credentials?.kind == .hosted }
    var zone: TimeZone { me.flatMap { TimeZone(identifier: $0.settings.zone) } ?? .current }

    func signInWithGoogle() async {
        do {
            let signedIn = try await GoogleSignIn().signIn(account: account)
            remember(Credentials(kind: .hosted, link: signedIn.link, key: signedIn.deviceKey))
            await refresh()
        } catch is CancellationError {
        } catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
        } catch {
            problem = error.localizedDescription
        }
    }

    /// A self-hoster connects with their own link and owner key, as an assistant would.
    func connect(link: String, ownerKey: String) async {
        var text = link.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.contains("://") { text = "https://" + text }
        guard let url = URL(string: text), url.scheme == "https", url.host != nil else {
            problem = "That link doesn’t look right. It starts with https://"
            return
        }
        let candidate = Credentials(kind: .selfHosted, link: url, key: ownerKey.trimmingCharacters(in: .whitespacesAndNewlines))
        do {
            _ = try await LinkAPI(link: candidate.link, key: candidate.key).bookings()
            remember(candidate)
            await refresh()
        } catch {
            problem = (error as? ServiceError)?.signedOut == true || (error as? ServiceError)?.status == 403
                ? "That owner key didn’t work for this link."
                : error.localizedDescription
        }
    }

    private func remember(_ credentials: Credentials) {
        Keychain.save(credentials)
        self.credentials = credentials
        problem = nil
    }

    func refresh() async {
        guard let credentials, let link else { return }
        loading = true
        defer { loading = false }
        do {
            if credentials.kind == .hosted { me = try await account.me(key: credentials.key) }
            async let types = link.eventTypes()
            async let upcoming = link.bookings()
            eventTypes = try await types
            let all = try await upcoming
            bookings = all.filter(\.isLive)
            problem = nil
        } catch let error as ServiceError where error.signedOut {
            forget()
        } catch {
            problem = error.localizedDescription
        }
    }

    func save(_ hours: Hours, displayName: String) async -> Bool {
        guard let key = credentials?.key else { return false }
        do {
            me = try await account.save(hours, displayName: displayName, key: key)
            eventTypes = (try? await link?.eventTypes()) ?? eventTypes
            return true
        } catch {
            problem = error.localizedDescription
            return false
        }
    }

    func setPaused(_ paused: Bool) async {
        guard let key = credentials?.key else { return }
        do { me = try await account.pause(paused, key: key) } catch { problem = error.localizedDescription }
    }

    func signOut(device: Device) async {
        guard let key = credentials?.key else { return }
        do {
            try await account.signOut(device: device.id, key: key)
            if device.thisDevice == true { forget() } else { me = try await account.me(key: key) }
        } catch {
            problem = error.localizedDescription
        }
    }

    func signOut() async {
        if let credentials, credentials.kind == .hosted {
            try? await account.signOut(key: credentials.key)
        }
        forget()
    }

    private func forget() {
        Keychain.clear()
        credentials = nil
        me = nil
        bookings = []
        eventTypes = []
    }

    func cancel(_ booking: Booking) async -> Bool {
        guard let link else { return false }
        do {
            _ = try await link.cancel(booking)
            await refresh()
            return true
        } catch {
            problem = error.localizedDescription
            return false
        }
    }
}
