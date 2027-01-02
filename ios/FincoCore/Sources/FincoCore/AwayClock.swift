import Foundation

/// Face ID again after five minutes in the background. Becoming inactive without leaving (Control Center, a call, the
/// Face ID sheet itself) never counts.
public enum AwayClock {
    public static let limit: TimeInterval = 5 * 60

    /// `leftAt` is when the app went to the background, nil when it has not since it last unlocked.
    /// A clock that moved back counts as away: the gap cannot be trusted.
    public static func needsUnlock(leftAt: Date?, now: Date) -> Bool {
        guard let leftAt else { return false }
        let gap = now.timeIntervalSince(leftAt)
        return gap < 0 || gap >= limit
    }
}
