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
        model.entryShown(context.coordinator)
        view.configuration.websiteDataStore.httpCookieStore.add(context.coordinator)
        view.load(URLRequest(url: target.entry, timeoutInterval: 15))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        // A page the person left after «Entrar» goes on listening for the door's cookie (Coordinator.leave).
        if !coordinator.isKept { view.configuration.websiteDataStore.httpCookieStore.remove(coordinator) }
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKHTTPCookieStoreObserver {
        let model: AppModel
        let target: PairingTarget
        /// Everything this page reports carries it; the model ignores an attempt the person already left.
        let attempt: Int
        /// This exchange's name among the notices of sessions that may be open (OpenSessionNotices).
        let id = UUID()
        weak var webView: WKWebView?
        /// When «Entrar» last went to the door: «Aparatos» lists the session it opened as paired at about that time.
        private(set) var sentAt: Date?
        /// The navigation that carries «Entrar» while the door's answer to it is still to come. Only its own end says
        /// what the door did; a page that loads in its place says nothing about it.
        private var sent: WKNavigation?
        private var awaiting = false
        private var taken = false
        private var waiting = false
        /// The view, held here once the person left the page while `awaiting`: it lives on off screen until the door's
        /// answer says what it opened, and the model holds this coordinator until then.
        private var kept: WKWebView?

        var isKept: Bool { kept != nil }

        init(model: AppModel, target: PairingTarget, attempt: Int) {
            self.model = model
            self.target = target
            self.attempt = attempt
        }

        /// The person left this page. While the door's answer to «Entrar» is still to come the view stays alive until
        /// that answer comes; the answer is when «Entrar» went, or nil when nothing is left to wait for.
        func leave() -> Date? {
            guard awaiting, !taken, let view = webView, let sentAt else { return nil }
            kept = view
            // WebKit ends a navigation by itself, at the latest at its own request timeout; this bound is for a view
            // that reports nothing at all.
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(90))
                guard let self, self.kept != nil, !self.taken else { return }
                self.end(mayBeOpen: true)
            }
            return sentAt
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
            if action.targetFrame?.isMainFrame == true, action.request.httpMethod == "POST", target.door.isEntry(url) {
                // «Entrar»: from here on the door may open a session, whatever becomes of this page.
                sentAt = Date()
                sent = nil
                awaiting = true
            }
            Navigation.decide(action, url: url, door: target.door, in: webView, decisionHandler: decisionHandler)
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            if awaiting && sent == nil { sent = navigation }
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                     decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            if response.isForMainFrame, let http = response.response as? HTTPURLResponse, MacOutage.isOutage(status: http.statusCode) {
                lost()
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        }

        /// A page answered «Entrar» and no session came with it: the door refused the code.
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard awaiting, navigation === sent, !taken, !waiting else { return }
            end(mayBeOpen: false)
        }

        // An entry page that did not arrive whole goes to «Tu Mac no contesta», whose «Intentar otra vez» loads the
        // page again from its address: «Entrar» is never sent twice.
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            if !taken && MacOutage.failsTheLoad(error) && (!awaiting || navigation === sent) { lost() }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            if !taken && MacOutage.failsTheLoad(error) && (!awaiting || navigation === sent) { lost() }
        }

        /// The page's process ended. The entry page comes back from its address, never by sending «Entrar» again: a
        /// code the door already took is refused in its own words.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            guard !taken else { return }
            if kept != nil { return end(mayBeOpen: true) }
            awaiting = false
            webView.load(URLRequest(url: target.entry, timeoutInterval: 15))
        }

        nonisolated func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
            Task { @MainActor in self.take(afterRedirect: false) }
        }

        /// The door's answer did not come whole. A page the person left may have opened a session; the page on screen
        /// goes to «Tu Mac no contesta».
        private func lost() {
            if kept != nil { return end(mayBeOpen: true) }
            awaiting = false
            model.entryUnreachable(target, attempt: attempt)
        }

        /// The door's answer to «Entrar» came, or will not: a page the person left goes, with what the app can say
        /// about the session.
        private func end(mayBeOpen: Bool) {
            awaiting = false
            guard let view = kept else { return }
            kept = nil
            Task { @MainActor in
                view.stopLoading()
                view.configuration.websiteDataStore.httpCookieStore.remove(self)
                self.model.leftEntryEnded(self, mayBeOpen: mayBeOpen)
            }
        }

        private func take(afterRedirect: Bool) {
            guard !taken, let store = webView?.configuration.websiteDataStore.httpCookieStore else { return }
            store.getAllCookies { [weak self] cookies in
                guard let self, !self.taken else { return }
                let host = self.target.door.host
                guard let cookie = cookies.first(where: {
                    $0.name == self.target.door.cookieName && $0.domain.trimmingCharacters(in: CharacterSet(charactersIn: ".")).lowercased() == host
                }) else {
                    if afterRedirect { self.waitForCookie() }
                    return
                }
                self.taken = true
                self.awaiting = false
                store.delete(cookie)
                let value = cookie.value
                Task {
                    await self.model.paired(self, cookie: value)
                    self.releaseKept()
                }
            }
        }

        /// A page the person left whose session reached the model: the model closed it, and the view goes.
        private func releaseKept() {
            guard let view = kept else { return }
            kept = nil
            view.stopLoading()
            view.configuration.websiteDataStore.httpCookieStore.remove(self)
        }

        /// The redirect came before the store reported the cookie. Five seconds is the bound: a door that redirected
        /// without a session would otherwise leave a blank page.
        private func waitForCookie() {
            guard !waiting else { return }
            waiting = true
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(5))
                guard let self, !self.taken else { return }
                if self.kept != nil { return self.end(mayBeOpen: true) }
                self.awaiting = false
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
