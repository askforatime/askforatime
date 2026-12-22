import SwiftUI

/// Welcome: Tim, the wordmark, the tagline, and the ways in.
struct WelcomeView: View {
    @Environment(AppModel.self) private var model
    @State private var connecting = false

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                if connecting {
                    HStack {
                        WordButton(label: "‹ Back") { connecting = false; model.problem = nil }.offset(x: -8)
                        Spacer()
                    }
                    ConnectForm()
                } else {
                    greeting
                    Spacer().frame(height: model.problem == nil ? 56 : 20)
                    if let problem = model.problem {
                        Problem(text: problem)
                        Spacer().frame(height: 20)
                    }
                    MainButton(label: model.busy ? "Signing in…" : "Continue with Google", enabled: !model.busy) {
                        Task { await model.signInWithGoogle() }
                    }
                    Spacer().frame(height: 8)
                    WordButton(label: "I run my own Tim") { connecting = true; model.problem = nil }
                }
            }
            .padding(24)
            .frame(maxWidth: 480)
            .frame(maxWidth: .infinity, minHeight: UIScreen.main.bounds.height * 0.85)
        }
        .scrollBounceBehavior(.basedOnSize)
        .background(Brand.sky.ignoresSafeArea())
    }

    private var greeting: some View {
        VStack(spacing: 0) {
            Tim(mood: .asking, size: 168)
            Spacer().frame(height: 18)
            Text("ask for a time").font(Brand.heading(44)).foregroundStyle(Brand.navy)
            Spacer().frame(height: 14)
            Text("Need a time? Ask Tim.").font(Brand.heading(26)).foregroundStyle(Brand.navy)
                .accessibilityAddTraits(.isHeader)
            Spacer().frame(height: 10)
            Text("I find times that suit you and ask for you, right inside your chats. One tap, and it’s booked.")
                .font(Brand.body(17)).foregroundStyle(Brand.navy).lineSpacing(4)
                .frame(maxWidth: 300)
        }
        .multilineTextAlignment(.center)
    }
}

private struct ConnectForm: View {
    @Environment(AppModel.self) private var model
    @State private var link = ""
    @State private var key = ""

    var body: some View {
        VStack(spacing: 0) {
            Tim(mood: model.busy ? .checking : .found, size: 96)
            Spacer().frame(height: 8)
            Text("Connect your Tim").font(Brand.heading()).foregroundStyle(Brand.navy).accessibilityAddTraits(.isHeader)
            Spacer().frame(height: 16)
            field("Your link") {
                TextField("book.example.com", text: $link)
                    .textContentType(.URL).keyboardType(.URL)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            Spacer().frame(height: 12)
            field("Owner key") { SecureField("", text: $key).textContentType(.password) }
            Spacer().frame(height: 12)
            Text("Use the address you deployed to, and the OWNER_TOKEN you set there.")
                .font(Brand.small()).foregroundStyle(Brand.slate).frame(maxWidth: .infinity, alignment: .leading)
            if let problem = model.problem {
                Spacer().frame(height: 12)
                Problem(text: problem)
            }
            Spacer().frame(height: 20)
            MainButton(label: model.busy ? "Checking…" : "Connect", enabled: !model.busy) {
                Task { await model.connect(link: link, ownerKey: key) }
            }
        }
    }

    private func field(_ label: String, @ViewBuilder input: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(Brand.small()).foregroundStyle(Brand.slate)
            input()
                .font(Brand.strong())
                .foregroundStyle(Brand.navy)
                .padding(.horizontal, 14).frame(minHeight: 52)
                .background(RoundedRectangle(cornerRadius: 14).fill(.white))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Brand.navy, lineWidth: 1.5))
        }
    }
}
