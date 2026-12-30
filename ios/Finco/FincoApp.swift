import SwiftUI

@main
struct FincoApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView(model: model)
                .task { await model.didBecomeActive() }
                .onChange(of: scenePhase) { _, phase in
                    switch phase {
                    case .background: model.didEnterBackground()
                    case .active: Task { await model.didBecomeActive() }
                    default: break
                    }
                }
        }
    }
}

struct RootView: View {
    let model: AppModel
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        // iOS keeps a picture of the screen for the app switcher once the app leaves the front: it must not show a
        // page of the household, however recently Face ID passed.
        ZStack {
            content
            if scenePhase != .active { PrivacyCover() }
        }
        .overlay(alignment: .topLeading) {
            if TestMode.on {
                Text("\(model.unlockAsks)").font(.system(size: 1)).opacity(0.01).allowsHitTesting(false)
                    .accessibilityIdentifier("unlock-asks")
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch model.phase {
        case .pairing(let again, let message):
            PairView(model: model, again: again, message: message)
        case .entering(let target):
            EntryView(model: model, target: target)
        case .locked(let message):
            LockView(model: model, message: message)
        case .connecting:
            ConnectingView()
        case .web:
            if let door = model.door, let cookie = model.cookie {
                DoorWebView(model: model, door: door, cookie: cookie)
                    .id(model.webEpoch)
            }
        case .outage:
            OutageView(model: model)
        }
    }
}

/// Blank: nothing of the page or the app's own screens.
struct PrivacyCover: View {
    var body: some View {
        Color(.systemBackground).ignoresSafeArea()
            .accessibilityIdentifier("privacy-cover")
    }
}
