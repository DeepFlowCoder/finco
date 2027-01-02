import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Face ID»): Face ID on open and after 5 minutes away.
final class AwayClockTests: XCTestCase {
    let now = Date(timeIntervalSince1970: 1_791_000_000)

    func testFiveMinutesInTheBackgroundAsksAgain() {
        XCTAssertFalse(AwayClock.needsUnlock(leftAt: now.addingTimeInterval(-299), now: now))
        XCTAssertTrue(AwayClock.needsUnlock(leftAt: now.addingTimeInterval(-300), now: now))
        XCTAssertTrue(AwayClock.needsUnlock(leftAt: now.addingTimeInterval(-3_600), now: now))
    }

    func testNotLeavingNeverAsksAndAClockThatMovedBackAlwaysAsks() {
        XCTAssertFalse(AwayClock.needsUnlock(leftAt: nil, now: now))
        XCTAssertTrue(AwayClock.needsUnlock(leftAt: now.addingTimeInterval(1), now: now))
    }
}
