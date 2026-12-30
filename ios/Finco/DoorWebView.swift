import FincoCore
import SwiftUI
import WebKit

/// The door's pages, over http on the Mac's tailnet name. The store is non-persistent and new for every view: the
/// session cookie is put in it after Face ID, and nothing a page keeps outlives the view.
struct DoorWebView: UIViewRepresentable {
    let model: AppModel
    let door: Door
    let cookie: String

    func makeCoordinator() -> Coordinator { Coordinator(model: model, door: door, cookie: cookie) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.allowsBackForwardNavigationGestures = true
        view.accessibilityIdentifier = "door-web"
        model.bridge.webView = view
        guard let session = HTTPCookie(properties: door.sessionCookieProperties(value: cookie)) else {
            Task { model.sessionUnusable() }
            return view
        }
        let home = door.home
        let store = view.configuration.websiteDataStore.httpCookieStore
        let coordinator = context.coordinator
        store.setCookie(session) {
            // Watched only from here: setting the session is the one change the app itself makes.
            store.add(coordinator)
            view.load(URLRequest(url: home, timeoutInterval: 15))
        }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.websiteDataStore.httpCookieStore.remove(coordinator)
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKHTTPCookieStoreObserver {
        let model: AppModel
        let door: Door
        let cookie: String

        init(model: AppModel, door: Door, cookie: String) {
            self.model = model
            self.door = door
            self.cookie = cookie
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            // The door's entry page never shows inside the paired app: pairing is the app's own screen. Going there ends
            // nothing by itself; «Salir» ends the pairing when its answer takes the session cookie out of the store.
            if action.targetFrame?.isMainFrame != false, door.isEntry(url) { return decisionHandler(.cancel) }
            Navigation.decide(action, url: url, door: door, in: webView, decisionHandler: decisionHandler)
        }

        /// The session cookie left this view's store, or another took its place: the door's answer to «Salir» does that
        /// once it closed the session, and the pairing the Keychain keeps ends with it.
        nonisolated func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
            Task { @MainActor in
                let host = self.door.host
                let cookies = await cookieStore.allCookies()
                let kept = cookies.contains {
                    $0.name == DoorContract.cookie && $0.value == self.cookie
                        && $0.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased() == host
                }
                if !kept { self.model.signedOut() }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            if response.isForMainFrame, let http = response.response as? HTTPURLResponse {
                if MacOutage.isOutage(status: http.statusCode) {
                    model.doorStoppedAnswering()
                    return decisionHandler(.cancel)
                }
                // The door's denial page shows; the app asks the door itself whether it is the session that died.
                if http.statusCode == DoorContract.deniedStatus { model.pageRefused() }
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            if MacOutage.failsTheLoad(error) { model.doorStoppedAnswering() }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            if MacOutage.failsTheLoad(error) { model.doorStoppedAnswering() }
        }

        /// The page's process ended. Its address comes back as a fresh read: the page may be the answer to a form, such
        /// as «Mandar a la Mac», and reloading it would send that form again without a tap.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            let shown = webView.url.flatMap { door.contains($0) ? $0 : nil } ?? door.home
            webView.load(URLRequest(url: shown, timeoutInterval: 15))
        }

        // A page may ask with confirm() before a step; without these WebKit answers "no" silently.
        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            present(message, actions: [(Copy.ok, .default, { completionHandler() })], onClose: completionHandler)
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            present(message, actions: [(Copy.cancel, .cancel, { completionHandler(false) }),
                                       (Copy.ok, .default, { completionHandler(true) })],
                    onClose: { completionHandler(false) })
        }

        private func present(_ message: String, actions: [(String, UIAlertAction.Style, () -> Void)],
                             onClose: @escaping () -> Void) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            let bridge = model.bridge
            bridge.cancelDialog = onClose
            for (title, style, handler) in actions {
                alert.addAction(UIAlertAction(title: title, style: style) { _ in
                    bridge.cancelDialog = nil
                    handler()
                })
            }
            bridge.present(alert)
        }
    }
}

/// Where each link goes, for both web views: the paired door inside, another https link the person tapped to iOS,
/// everything else nowhere.
@MainActor
enum Navigation {
    static func decide(_ action: WKNavigationAction, url: URL, door: Door, in webView: WKWebView,
                       decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // No target frame is a new window, which the app shows in place of the page.
        let topLevel = action.targetFrame?.isMainFrame ?? true
        switch LinkPolicy.destination(for: url, door: door, tapped: action.navigationType == .linkActivated, topLevel: topLevel) {
        case .inside:
            // A new window of the door opens in this same view: the app has no tabs.
            if action.targetFrame == nil {
                webView.load(action.request)
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        case .outside:
            // iOS chooses: the person's default browser, or the app that claims the link.
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        case .ignore:
            decisionHandler(.cancel)
        }
    }
}
