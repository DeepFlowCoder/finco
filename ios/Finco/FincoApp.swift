import FincoCore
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
                        // The model decides first whether the page may show again; the cover lifts once the window
                        // under it holds that decision.
                        model.didBecomeActive()
                        shield.lower(over: model)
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
            .safeAreaInset(edge: .top, spacing: 0) {
                if !model.notices.shown.isEmpty { NoticeBanner(model: model) }
            }
            .overlay(alignment: .topLeading) {
                if TestMode.on {
                    VStack {
                        Text("\(model.unlockAsks)").accessibilityIdentifier("unlock-asks")
                        Text("\(model.coverLiftsOverPage)").accessibilityIdentifier("cover-lifts-over-page")
                    }
                    .font(.system(size: 1)).opacity(0.01).allowsHitTesting(false)
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        switch model.phase {
        case .pairing(let again, let message):
            PairView(model: model, again: again, message: message)
        case .entering(let target, let attempt):
            EntryView(model: model, target: target, attempt: attempt)
                .id(attempt)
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

/// A session the door may have opened for this iPhone that it neither keeps nor saw closed: which row of «Aparatos» it
/// is, above whatever the person is doing, until they read it.
struct NoticeBanner: View {
    let model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 6) {
                Text(Copy.openSessionTitle).font(.subheadline.weight(.semibold))
                ForEach(model.notices.shown, id: \.id) { notice in
                    Text(Copy.openSessionRow(host: notice.host, pairedAt: AparatosTime.label(notice.sentAt)))
                }
                Text(Copy.openSessionHelp).foregroundStyle(.secondary)
            }
            .font(.footnote)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("open-session-notice")
            Button(Copy.understood) { model.dismissNotices() }
                .font(.footnote.weight(.semibold))
                .accessibilityIdentifier("notice-dismiss")
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.yellow.opacity(0.18))
    }
}

/// iOS keeps a picture of the screen for the app switcher once the app leaves the front, and anyone near the iPhone
/// sees the screen while Control Center or a call is over it: neither may show a page of the household, however
/// recently Face ID passed. A blank window above every other covers the app's own screens and everything presented over
/// them, the scanner, the file picker and a page's dialog included.
@MainActor
final class PrivacyShield {
    private var window: UIWindow?
    /// Every raise takes the next number: a lift still waiting for an earlier activation never uncovers a later one.
    private var raised = 0

    func raise() {
        raised += 1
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

    /// Lifts the cover for this activation once the screen under it may be seen. A lock takes the page out of the
    /// window on a later SwiftUI pass than the one that decided it, so the cover checks again every frame until then;
    /// Core Animation commits the lift together with the window as it is at that moment, so no frame shows the page.
    func lower(over model: AppModel) {
        guard let window, !window.isHidden else { return }
        let mine = raised
        Task { [weak self] in
            while let self, self.raised == mine {
                if model.screenIsSafe {
                    model.coverLifted()
                    window.isHidden = true
                    return
                }
                try? await Task.sleep(for: .milliseconds(16))
            }
        }
    }
}
