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
        let coordinator = context.coordinator
        guard let session = HTTPCookie(properties: door.sessionCookieProperties(value: cookie)) else {
            Task { if !coordinator.retired { model.sessionUnusable() } }
            return view
        }
        let home = door.home
        let store = view.configuration.websiteDataStore.httpCookieStore
        store.setCookie(session) {
            // A view already gone loads nothing: its page would act for a state the app has left.
            guard !coordinator.retired else { return }
            // Watched only from here: setting the session is the one change the app itself makes.
            store.add(coordinator)
            view.load(URLRequest(url: home, timeoutInterval: 15))
        }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        coordinator.retired = true
        coordinator.model.bridge.retire(coordinator)
        view.configuration.websiteDataStore.httpCookieStore.remove(coordinator)
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKHTTPCookieStoreObserver {
        let model: AppModel
        let door: Door
        let cookie: String
        /// Set once SwiftUI takes the view away. Whatever it still reports afterwards (a cookie change, a load, a
        /// dialog) belongs to a page the app left, and must not end or replace the pairing a newer view shows.
        var retired = false
        /// The last page of the door this view read with a plain GET, and the one now loading, if it is one: the page
        /// comes back from there after its process ends, never from a form's answer, which only its POST could ask
        /// for again.
        private var lastRead: URL?
        private var loadingRead: URL?

        init(model: AppModel, door: Door, cookie: String) {
            self.model = model
            self.door = door
            self.cookie = cookie
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard !retired, let url = action.request.url else { return decisionHandler(.cancel) }
            // The door's entry page never shows inside the paired app: pairing is the app's own screen. Going there ends
            // the pairing only when the door says the session is closed, as «Salir» leaves it before sending the page.
            if action.targetFrame?.isMainFrame != false, door.isEntry(url) {
                decisionHandler(.cancel)
                // Asked here too, not only on the store's notice below: once, with the session already closed at the
                // door, that notice had not come 30 s after «Salir».
                model.entryPageAsked()
                return
            }
            // The phone page's «Conectar el atajo «Gasto»» link goes to Shortcuts; the app takes it and pairs the key itself.
            if action.navigationType == .linkActivated, let target = GastoPairing.target(ofTapped: url, pairedDoor: door) {
                decisionHandler(.cancel)
                model.gastoLinkTapped(target)
                return
            }
            if action.targetFrame?.isMainFrame != false, action.request.httpMethod == "GET", door.isHouseholds(url), !model.takesPeoplePass() {
                decisionHandler(.cancel)
                model.householdsAsked()
                return
            }
            if action.targetFrame?.isMainFrame == true {
                loadingRead = action.request.httpMethod == "GET" && door.contains(url) ? url : nil
            }
            Navigation.decide(action, url: url, door: door, in: webView, decisionHandler: decisionHandler)
        }

        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            if let url = webView.url, loadingRead != nil, door.contains(url) { lastRead = url }
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            if !retired { model.pageLoadStarted() }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            if !retired { model.pageLoaded(process: TestMode.pageProcess(of: webView)) }
        }

        /// The session cookie left this view's store, or another took its place: the door's answer to «Salir» does that
        /// once it closed the session, and the pairing the Keychain keeps ends with it.
        nonisolated func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
            if TestMode.dropsCookieNotices { return }
            Task { @MainActor in
                guard !self.retired else { return }
                let host = self.door.host
                let cookies = await cookieStore.allCookies()
                guard !self.retired else { return }
                let kept = cookies.contains {
                    $0.name == self.door.cookieName && $0.value == self.cookie
                        && $0.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased() == host
                }
                if !kept { self.model.signedOut() }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            guard !retired else { return decisionHandler(.cancel) }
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
            if !retired && MacOutage.failsTheLoad(error) { model.doorStoppedAnswering() }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            if !retired && MacOutage.failsTheLoad(error) { model.doorStoppedAnswering() }
        }

        /// The page's process ended. The last page read comes back, or «Tus tarjetas»: the page shown may be the answer to
        /// a form, such as «Mandar a la Mac», whose address only answers that form's POST.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            guard !retired else { return }
            webView.load(URLRequest(url: lastRead ?? door.home, timeoutInterval: 15))
        }

        // A page may ask with confirm() before a step; without these WebKit answers "no" silently.
        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            guard !retired else { return completionHandler() }
            present(message, actions: [(Copy.ok, .default, { completionHandler() })], onClose: completionHandler)
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            guard !retired else { return completionHandler(false) }
            present(message, actions: [(Copy.cancel, .cancel, { completionHandler(false) }),
                                       (Copy.ok, .default, { completionHandler(true) })],
                    onClose: { completionHandler(false) })
        }

        private func present(_ message: String, actions: [(String, UIAlertAction.Style, () -> Void)],
                             onClose: @escaping () -> Void) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            let bridge = model.bridge
            for (title, style, handler) in actions {
                alert.addAction(UIAlertAction(title: title, style: style) { [weak alert] _ in
                    if let alert, bridge.tapped(alert) { handler() }
                })
            }
            bridge.present(alert, for: self, cancel: onClose)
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
