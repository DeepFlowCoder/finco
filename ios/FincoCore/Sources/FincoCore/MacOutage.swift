import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// When the Mac does not answer: a timeout, Tailscale off or the Mac asleep (no connection), or the gateway statuses
/// `tailscale serve` gives while the door is down; 503 is also the door's answer while the household is closed.
public enum MacOutage {
    public static let gatewayStatuses: Set<Int> = [502, 503, 504]

    public static func isOutage(status: Int) -> Bool { gatewayStatuses.contains(status) }

    /// A main-frame load that failed, before its page showed or while it was still arriving. Only a stop that was
    /// meant (a link sent to iOS or ignored, a navigation the app or the person cancelled, a newer load in its place)
    /// leaves the page as it is; any other failure, a Mac that does not answer or an answer cut short, would leave a
    /// blank or half-drawn page.
    public static func failsTheLoad(_ error: Error) -> Bool {
        let ns = error as NSError
        if ns.domain == NSURLErrorDomain && ns.code == URLError.Code.cancelled.rawValue { return false }
        // WebKit's «cannot show URL» (101) and «frame load interrupted» (102) follow a navigation a policy decision
        // stopped.
        if ns.domain == "WebKitErrorDomain" && [101, 102].contains(ns.code) { return false }
        return true
    }
}
