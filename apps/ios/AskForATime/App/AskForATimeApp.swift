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
            .sheet(item: $model.outgoing) { ShareSheet(outgoing: $0).ignoresSafeArea() }
            .onChange(of: phase, initial: true) { _, now in
                if now == .active { Task { await model.refresh() } }
            }
        }
    }
}
