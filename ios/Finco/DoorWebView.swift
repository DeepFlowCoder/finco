import FincoCore
import SwiftUI
import WebKit

/// The door's pages, over http on the Mac's tailnet name. The store is non-persistent and new for every view: the
/// session cookie is put in it after Face ID, and nothing a page keeps outlives the view.
struct DoorWebView: UIViewRepresentable {
    let model: AppModel
    let door: Door
    let cookie: String

    func makeCoordinator() -> Coordinator { Coordinator(model: model, door: door) }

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
        view.configuration.websiteDataStore.httpCookieStore.setCookie(session) {
            view.load(URLRequest(url: home, timeoutInterval: 15))
        }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let model: AppModel
        let door: Door

        init(model: AppModel, door: Door) {
            self.model = model
            self.door = door
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            Navigation.decide(action, url: url, door: door, in: webView, decisionHandler: decisionHandler)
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
            if MacOutage.isOutage(error) { model.doorStoppedAnswering() }
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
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

/// Where each link goes, for both web views: the paired door inside, other https in Safari, everything else nowhere.
@MainActor
enum Navigation {
    static func decide(_ action: WKNavigationAction, url: URL, door: Door, in webView: WKWebView,
                       decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        switch LinkPolicy.destination(for: url, door: door) {
        case .inside:
            // A new window of the door opens in this same view: the app has no tabs.
            if action.targetFrame == nil {
                webView.load(action.request)
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        case .safari:
            // A subframe's own load is no link the person tapped.
            if action.targetFrame?.isMainFrame == false { return decisionHandler(.cancel) }
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        case .ignore:
            decisionHandler(.cancel)
        }
    }
}
