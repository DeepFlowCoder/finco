import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Face ID»): a page's dialog is answered exactly once, as cancelled when the person leaves the
// app or when the app takes its page away, and a page the app took away leaves a newer page's dialog alone.
final class DialogSlotTests: XCTestCase {
    final class Page {}
    let older = Page(), newer = Page()

    func testATapGivesTheOnlyAnswer() {
        var slot = DialogSlot<String>()
        var cancelled = 0
        XCTAssertNil(slot.show("¿Seguro?", for: older) { cancelled += 1 })
        XCTAssertTrue(slot.tapped(for: older))
        XCTAssertNil(slot.cancel(), "leaving the app after the tap answers nothing more")
        XCTAssertFalse(slot.tapped(for: older), "a second tap gives no second answer")
        XCTAssertEqual(cancelled, 0)
    }

    func testAPageTakenAwayAnswersItsOpenDialogAsCancelledOnce() {
        var slot = DialogSlot<String>()
        var cancelled = 0
        _ = slot.show("¿Seguro?", for: older) { cancelled += 1 }
        XCTAssertNil(slot.cancel(for: newer), "another page going takes nothing")
        XCTAssertEqual(cancelled, 0)
        XCTAssertEqual(slot.cancel(for: older), "¿Seguro?", "the dialog goes with its page")
        XCTAssertEqual(cancelled, 1)
        XCTAssertFalse(slot.tapped(for: older), "a tap that comes late gives no second answer")
        XCTAssertNil(slot.cancel())
        XCTAssertEqual(cancelled, 1)
    }

    func testANewerPagesDialogStaysWhenAnOlderPageGoes() {
        var slot = DialogSlot<String>()
        var cancelled: [String] = []
        _ = slot.show("Primera", for: older) { cancelled.append("Primera") }
        slot.cancel(for: older)
        _ = slot.show("Segunda", for: newer) { cancelled.append("Segunda") }
        XCTAssertNil(slot.cancel(for: older))
        XCTAssertEqual(cancelled, ["Primera"])
        XCTAssertTrue(slot.tapped(for: newer), "the newer page's dialog still waits for the person")
    }

    func testLeavingTheAppAnswersWhicheverDialogIsOpen() {
        var slot = DialogSlot<String>()
        var cancelled = 0
        _ = slot.show("¿Seguro?", for: newer) { cancelled += 1 }
        XCTAssertEqual(slot.cancel(), "¿Seguro?")
        XCTAssertEqual(cancelled, 1)
    }

    func testADialogStillOpenIsAnsweredBeforeTheNextShows() {
        var slot = DialogSlot<String>()
        var cancelled: [String] = []
        _ = slot.show("Primera", for: older) { cancelled.append("Primera") }
        XCTAssertEqual(slot.show("Segunda", for: older) { cancelled.append("Segunda") }, "Primera")
        XCTAssertEqual(cancelled, ["Primera"])
    }
}
