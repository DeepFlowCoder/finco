import UIKit
import WebKit

/// The live web view of the door's pages, so leaving the app can reach what the page presented.
@MainActor
final class WebBridge {
    weak var webView: WKWebView?
    /// Answers the page's waiting alert or confirm as cancelled; WebKit needs every dialog's handler called.
    var cancelDialog: (() -> Void)?

    /// Dialogs and the file picker are presented above the app's own views, so the blank cover would not hide them in
    /// the app switcher. Leaving the app closes them: what is chosen or answered after Face ID is asked again.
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
