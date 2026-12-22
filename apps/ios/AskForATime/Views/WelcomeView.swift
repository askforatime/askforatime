import SwiftUI

/// The first screen: sign in with Google for a hosted link, or connect your own copy.
struct WelcomeView: View {
    @Environment(AppModel.self) private var model
    @State private var selfHosted = false
    @State private var link = ""
    @State private var ownerKey = ""
    @State private var working = false

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                Tim(mood: .asking, size: 128).padding(.top, 48)
                Text("Hi, I’m Tim.").font(Brand.title(34)).foregroundStyle(Brand.ink)
                Text("Ask anyone for a time in one tap. I find the times you’re free and they pick one.")
                    .font(Brand.body()).multilineTextAlignment(.center).foregroundStyle(Brand.ink.opacity(0.8))
                Button {
                    Task { working = true; await model.signInWithGoogle(); working = false }
                } label: {
                    Label("Sign in with Google", systemImage: "person.crop.circle")
                }
                .buttonStyle(PrimaryStyle()).disabled(working)
                Text("New here? Get your link at my.askforatime.com first.")
                    .font(Brand.body(14)).foregroundStyle(Brand.ink.opacity(0.6))
                DisclosureGroup("I run my own copy", isExpanded: $selfHosted) {
                    VStack(spacing: 12) {
                        TextField("https://book.example.com", text: $link)
                            .textContentType(.URL).keyboardType(.URL).textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        SecureField("Owner key", text: $ownerKey)
                        Button("Connect") {
                            Task { working = true; await model.connect(link: link, ownerKey: ownerKey); working = false }
                        }
                        .buttonStyle(PrimaryStyle()).disabled(working || link.isEmpty || ownerKey.isEmpty)
                    }
                    .textFieldStyle(.roundedBorder).padding(.top, 8)
                }
                .font(Brand.body(15)).foregroundStyle(Brand.ink)
                if let problem = model.problem {
                    Text(problem).font(Brand.body(15)).foregroundStyle(Brand.coral).multilineTextAlignment(.center)
                }
            }
            .padding(24)
        }
        .background(Brand.sky.opacity(0.5).ignoresSafeArea())
    }
}
