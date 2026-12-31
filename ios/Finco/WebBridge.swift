import FincoCore
import UIKit
import WebKit

/// What the app reaches of the door's page from outside its web view: the view itself while it lives, and the dialog
/// a page waits on.
@MainActor
final class WebBridge {
    weak var webView: WKWebView?
    private var dialog = DialogSlot<UIAlertController>()

    /// A page of the door is in a window: drawn, or about to be. The privacy cover reads it before it lifts.
    var pageOnScreen: Bool { webView?.window != nil }

    /// Leaving the app answers a page's dialog as cancelled and takes it off the screen. A lock while away takes the
    /// page away, and a dialog left up would show the page's words over the lock screen and wait for an answer nobody
    /// gave; cancelled is the one answer that takes no step for the person. The file picker stays open under the
    /// privacy cover: the person may have left to fetch that very file, and a picker closed from outside never tells
    /// WebKit, whose file field then opens nothing until the page loads again.
    func cancelDialog() {
        dialog.cancel()?.dismiss(animated: false)
    }

    /// The lock is taking the page away: whatever it presented closes first, the file picker included, so none of it
    /// shows over the lock screen. WebKit's record of that picker goes with the page.
    func closePresented() {
        dialog.cancel()
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        scene?.keyWindow?.rootViewController?.dismiss(animated: false)
    }

    /// `page` is gone, and the dialog it showed goes with it: its words belong to a state the app left.
    func retire(_ page: AnyObject) {
        dialog.cancel(for: page)?.dismiss(animated: false)
    }

    /// Shows `page`'s dialog; `cancel` answers it when nobody taps. Each of its actions answers only when `tapped` says
    /// that very dialog still waits.
    func present(_ alert: UIAlertController, for page: AnyObject, cancel: @escaping () -> Void) {
        dialog.show(alert, for: page, cancel: cancel)?.dismiss(animated: false)
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var top = scene?.keyWindow?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        top?.present(alert, animated: true)
    }

    func tapped(_ alert: UIAlertController) -> Bool { dialog.tapped(alert) }
}
