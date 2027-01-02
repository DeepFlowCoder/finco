import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Pairing», steps 6 and 7): «Cancelar» leaves at once; the app finishes the close
// when it can, and keeps a notice of an outcome it cannot confirm without replacing the newer attempt.
final class OpenSessionNoticesTests: XCTestCase {
    let host = "maquina-sint.tail0000.ts.net"
    let sentAt = Date(timeIntervalSince1970: 1_791_576_300)

    func testALeftEntrarIsShownOnlyOnceItsAnswerCannotSettleIt() {
        var notices = OpenSessionNotices()
        let left = UUID()
        notices.wait(left, host: host, sentAt: sentAt)
        XCTAssertEqual(notices.shown, [], "while the door's answer can still come, nothing shows")
        notices.show(left, host: host, sentAt: sentAt)
        XCTAssertEqual(notices.shown.map(\.id), [left])
        XCTAssertEqual(notices.shown.first?.host, host)
        XCTAssertEqual(notices.shown.first?.sentAt, sentAt)
    }

    func testAnAnswerThatSettlesItLeavesNothingToShow() {
        var notices = OpenSessionNotices()
        let left = UUID()
        notices.wait(left, host: host, sentAt: sentAt)
        notices.settle(left)
        XCTAssertEqual(notices, OpenSessionNotices())
    }

    func testAnUnconfirmedCloseOfTheAttemptOnScreenShowsAtOnce() {
        var notices = OpenSessionNotices()
        let unconfirmed = UUID()
        notices.show(unconfirmed, host: host, sentAt: sentAt)
        XCTAssertEqual(notices.shown.map(\.id), [unconfirmed])
    }

    func testANewLaunchShowsWhatAnEarlierOneLeftWaiting() throws {
        var notices = OpenSessionNotices()
        let left = UUID()
        notices.wait(left, host: host, sentAt: sentAt)
        // The app keeps them in its defaults between launches.
        var next = try JSONDecoder().decode(OpenSessionNotices.self, from: JSONEncoder().encode(notices))
        XCTAssertEqual(next.shown, [])
        next.launched()
        XCTAssertEqual(next.shown.map(\.id), [left])
    }

    func testEntendidoTakesWhatIsShownAndKeepsWhatStillWaits() {
        var notices = OpenSessionNotices()
        let waiting = UUID(), shown = UUID()
        notices.wait(waiting, host: host, sentAt: sentAt)
        notices.show(shown, host: host, sentAt: sentAt.addingTimeInterval(60))
        notices.dismiss()
        XCTAssertEqual(notices.shown, [])
        // An app ended before that answer came still owes the notice on its next launch.
        notices.launched()
        XCTAssertEqual(notices.shown.map(\.id), [waiting], "a notice still waiting when the person read the others is shown later")
    }
}
