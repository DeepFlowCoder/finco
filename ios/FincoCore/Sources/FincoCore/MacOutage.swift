import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// When the Mac does not answer: a timeout, Tailscale off or the Mac asleep (no connection), or the gateway statuses
/// `tailscale serve` gives while the door is down; 503 is also the door's answer while the household is closed.
public enum MacOutage {
    public static let gatewayStatuses: Set<Int> = [502, 503, 504]

    public static func isOutage(status: Int) -> Bool { gatewayStatuses.contains(status) }

    static let unreachableCodes: Set<Int> = Set([
        URLError.Code.timedOut, .cannotFindHost, .cannotConnectToHost, .networkConnectionLost, .dnsLookupFailed,
        .notConnectedToInternet,
    ].map(\.rawValue))

    public static func isOutage(_ error: Error) -> Bool {
        let ns = error as NSError
        return ns.domain == NSURLErrorDomain && unreachableCodes.contains(ns.code)
    }

    /// A main-frame load that failed before showing a page. Only a load the app itself stopped (a link sent to Safari or
    /// ignored, a navigation it cancelled) leaves the page as it is; any other failure would leave a blank page.
    public static func failsTheLoad(_ error: Error) -> Bool {
        let ns = error as NSError
        if ns.domain == NSURLErrorDomain && ns.code == URLError.Code.cancelled.rawValue { return false }
        // WebKit's «frame load interrupted» (102) follows every navigation a policy decision cancels.
        if ns.domain == "WebKitErrorDomain" && [101, 102].contains(ns.code) { return false }
        return true
    }
}
