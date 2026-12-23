import SwiftUI
import UIKit

@main
struct AskForATimeApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            Group {
                if model.credentials == nil {
                    WelcomeView()
                } else {
                    HomeView()
                }
            }
            .environment(model)
            .tint(Brand.navy)
            .preferredColorScheme(.light)
            .sheet(item: $model.outgoing) { ShareSheet(text: $0.text).ignoresSafeArea() }
            .onChange(of: phase, initial: true) { _, now in
                if now == .active { Task { await model.refresh() } }
            }
        }
    }
}

/// The system share sheet, so the owner sends from Messages, WhatsApp or mail in their own voice.
struct ShareSheet: UIViewControllerRepresentable {
    var text: String
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [text], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
