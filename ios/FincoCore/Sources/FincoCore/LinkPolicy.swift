import Foundation

/// Where a link or a new window goes.
public enum LinkDestination: Equatable {
    /// Stays in the app's web view: only the paired door's pages.
    case inside
    /// Leaves for Safari: any other https address.
    case safari
    /// Nothing opens it: plain http elsewhere, which ATS would refuse, and every other scheme, which could start
    /// another app with the page's words.
    case ignore
}

public enum LinkPolicy {
    public static func destination(for url: URL, door: Door) -> LinkDestination {
        if door.contains(url) { return .inside }
        switch url.scheme?.lowercased() {
        case "https":
            return url.user == nil && url.password == nil && url.host != nil ? .safari : .ignore
        // about:blank and about:srcdoc only exist inside the page that made them.
        case "about":
            return .inside
        default:
            return .ignore
        }
    }
}
