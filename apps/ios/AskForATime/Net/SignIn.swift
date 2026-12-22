import AuthenticationServices
import CryptoKit
import Foundation
import UIKit

/// Signs a hosted owner in: Google in a system browser sheet, a one-time code back at
/// `askforatime://signed-in`, and the code traded for this device's own key.
@MainActor
final class GoogleSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?

    func signIn(account: AccountAPI) async throws -> SignedIn {
        let verifier = PKCE.verifier()
        let start = account.signInURL(device: UIDevice.current.name, challenge: PKCE.challenge(verifier))
        let callback = try await withCheckedThrowingContinuation { (done: CheckedContinuation<URL, Error>) in
            let session = ASWebAuthenticationSession(url: start, callbackURLScheme: "askforatime") { url, error in
                if let url { done.resume(returning: url) } else { done.resume(throwing: error ?? CancellationError()) }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.session = session
            session.start()
        }
        guard callback.host == "signed-in",
              let code = URLComponents(url: callback, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "code" })?.value
        else { throw ServiceError(status: 400, code: "invalid", message: "Sign-in didn’t finish. Please try again.") }
        return try await account.token(code: code, verifier: verifier)
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes
            .compactMap { ($0 as? UIWindowScene)?.keyWindow }
            .first ?? ASPresentationAnchor()
    }
}

enum PKCE {
    static func verifier() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return Data(bytes).url64
    }

    static func challenge(_ verifier: String) -> String {
        Data(SHA256.hash(data: Data(verifier.utf8))).url64
    }
}

extension Data {
    var url64: String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
