import FincoCore
import SwiftUI
import WebKit

/// The door's own entry page, as Safari would show it from the QR: the code is in its field and the person taps
/// «Entrar». The door answers with its session cookie and a redirect to the home page; the app takes the cookie out of
/// this view's non-persistent store into the Keychain and never shows that page here.
struct EntryWebView: UIViewRepresentable {
    let model: AppModel
    let target: PairingTarget
    let attempt: Int

    func makeCoordinator() -> Coordinator { Coordinator(model: model, target: target, attempt: attempt) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.accessibilityIdentifier = "entry-web"
        context.coordinator.webView = view
        view.configuration.websiteDataStore.httpCookieStore.add(context.coordinator)
        view.load(URLRequest(url: target.entry, timeoutInterval: 15))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.websiteDataStore.httpCookieStore.remove(coordinator)
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKHTTPCookieStoreObserver {
        let model: AppModel
        let target: PairingTarget
        /// Everything this page reports carries it; the model ignores an attempt the person already left.
        let attempt: Int
        weak var webView: WKWebView?
        private var taken = false
        private var waiting = false

        init(model: AppModel, target: PairingTarget, attempt: Int) {
            self.model = model
            self.target = target
            self.attempt = attempt
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            if target.door.isHome(url) {
                // The door's answer to «Entrar»: the session is open, and its cookie is in this view's store.
                decisionHandler(.cancel)
                take(afterRedirect: true)
                return
            }
            Navigation.decide(action, url: url, door: target.door, in: webView, decisionHandler: decisionHandler)
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            if response.isForMainFrame, let http = response.response as? HTTPURLResponse, MacOutage.isOutage(status: http.statusCode) {
                model.entryUnreachable(target, attempt: attempt)
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        }

        // An entry page that did not arrive whole goes to «Tu Mac no contesta», whose «Intentar otra vez» loads the
        // page again from its address: «Entrar» is never sent twice.
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            if !taken && MacOutage.failsTheLoad(error) { model.entryUnreachable(target, attempt: attempt) }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            if !taken && MacOutage.failsTheLoad(error) { model.entryUnreachable(target, attempt: attempt) }
        }

        /// The page's process ended. The entry page comes back from its address, never by sending «Entrar» again: a
        /// code the door already took is refused in its own words.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            if !taken { webView.load(URLRequest(url: target.entry, timeoutInterval: 15)) }
        }

        nonisolated func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
            Task { @MainActor in self.take(afterRedirect: false) }
        }

        private func take(afterRedirect: Bool) {
            guard !taken, let store = webView?.configuration.websiteDataStore.httpCookieStore else { return }
            store.getAllCookies { [weak self] cookies in
                guard let self, !self.taken else { return }
                let host = self.target.door.host
                guard let cookie = cookies.first(where: {
                    $0.name == DoorContract.cookie && $0.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased() == host
                }) else {
                    if afterRedirect { self.waitForCookie() }
                    return
                }
                self.taken = true
                store.delete(cookie)
                let target = self.target, attempt = self.attempt
                Task { await self.model.paired(target, cookie: cookie.value, attempt: attempt) }
            }
        }

        /// The redirect came before the store reported the cookie. Five seconds is the bound: a door that redirected
        /// without a session would otherwise leave a blank page.
        private func waitForCookie() {
            guard !waiting else { return }
            waiting = true
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(5))
                guard let self, !self.taken else { return }
                self.model.entryFailed(attempt: self.attempt)
            }
        }
    }
}

/// The entry page under a bar that leads back to the pairing screen.
struct EntryView: View {
    let model: AppModel
    let target: PairingTarget
    let attempt: Int

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button(Copy.cancel) { model.cancelEntry() }
                    .accessibilityIdentifier("entry-cancel")
                Spacer()
                Text(Copy.entryHelp).font(.footnote).foregroundStyle(.secondary)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            EntryWebView(model: model, target: target, attempt: attempt)
        }
    }
}
