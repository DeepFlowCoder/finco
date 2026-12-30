import UIKit
import WebKit

/// What the app reaches of the door's page from outside its web view: the view itself while it lives, and the dialog
/// it waits on.
@MainActor
final class WebBridge {
    weak var webView: WKWebView?
    /// Answers the page's waiting alert or confirm as cancelled; WebKit needs every dialog's handler called.
    var cancelDialog: (() -> Void)?

    /// A page of the door is in a window: drawn, or about to be. The privacy cover reads it before it lifts.
    var pageOnScreen: Bool { webView?.window != nil }

    /// Leaving the app answers a page's dialog as cancelled and closes the file picker. A lock while away takes the
    /// page away, and a dialog left up would show the page's words over the lock screen and wait for an answer nobody
    /// gave; cancelled is the one answer that takes no step for the person.
    func closePresented() {
        cancelDialog?()
        cancelDialog = nil
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        scene?.keyWindow?.rootViewController?.dismiss(animated: false)
    }

    func present(_ alert: UIAlertController) {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var top = scene?.keyWindow?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        top?.present(alert, animated: true)
    }
}
