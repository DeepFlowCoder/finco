import SwiftUI
import UIKit

@main
struct FincoApp: App {
    @State private var model = AppModel()
    @State private var shield = PrivacyShield()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView(model: model)
                .task { model.didBecomeActive() }
                .onChange(of: scenePhase) { _, phase in
                    switch phase {
                    case .active:
                        // The model decides first whether the page may show again; the cover lifts on the next turn
                        // of the main loop, after SwiftUI has drawn that decision.
                        model.didBecomeActive()
                        DispatchQueue.main.async { shield.lower() }
                    case .background:
                        shield.raise()
                        model.didEnterBackground()
                    default:
                        shield.raise()
                    }
                }
        }
    }
}

struct RootView: View {
    let model: AppModel

    var body: some View {
        content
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

/// iOS keeps a picture of the screen for the app switcher once the app leaves the front, and anyone near the iPhone
/// sees the screen while Control Center or a call is over it: neither may show a page of the household, however
/// recently Face ID passed. A blank window above every other covers the app's own screens and everything presented over
/// them, the scanner, the file picker and a page's dialog included.
@MainActor
final class PrivacyShield {
    private var window: UIWindow?

    func raise() {
        if window == nil {
            guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else { return }
            let cover = UIViewController()
            cover.view.backgroundColor = .systemBackground
            cover.view.accessibilityIdentifier = "privacy-cover"
            let window = UIWindow(windowScene: scene)
            window.windowLevel = .alert + 1
            window.rootViewController = cover
            self.window = window
        }
        window?.isHidden = false
    }

    func lower() {
        window?.isHidden = true
    }
}
