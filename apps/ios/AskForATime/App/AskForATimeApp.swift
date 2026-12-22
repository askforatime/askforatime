import SwiftUI

@main
struct AskForATimeApp: App {
    @State private var model = AppModel()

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
            .tint(Brand.ink)
        }
    }
}
