import Foundation

/// Where a link or a new window goes.
public enum LinkDestination: Equatable {
    /// Stays in the app's web view: only the paired door's pages, and the blank documents a page makes for its frames.
    case inside
    /// Leaves the app: iOS opens it in the browser the person chose, or in the app that claims the link.
    case outside
    /// Nothing opens it: plain http elsewhere, which ATS would refuse; every other scheme, which could start another app
    /// with the page's words; and any https load the person did not tap.
    case ignore
}

public enum LinkPolicy {
    static let framesOwnDocuments: Set<String> = ["about:blank", "about:srcdoc"]

    /// `tapped` is a link the person activated (WebKit's `.linkActivated`); `topLevel` loads the whole view or opens a
    /// new window, rather than a frame inside the page.
    public static func destination(for url: URL, door: Door, tapped: Bool, topLevel: Bool) -> LinkDestination {
        if door.contains(url) { return .inside }
        switch url.scheme?.lowercased() {
        case "https":
            // A redirect, a script or a frame never sends the person out of the app; only their own tap does.
            guard tapped, topLevel, url.user == nil, url.password == nil, url.host != nil else { return .ignore }
            return .outside
        case "about":
            // A page makes these two for its own frames; neither is ever a page of its own, and no other about: address
            // is something a page of the door needs.
            return !topLevel && framesOwnDocuments.contains(url.absoluteString.lowercased()) ? .inside : .ignore
        default:
            return .ignore
        }
    }
}
