import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Face ID»): a page's dialog is answered exactly once, by a tap on that dialog, as cancelled
// when the person leaves the app or when the app takes its page away, and a page the app took away leaves a newer
// page's dialog alone.
final class DialogSlotTests: XCTestCase {
    final class Page {}
    final class Dialog {
        let words: String
        init(_ words: String) { self.words = words }
    }
    let older = Page(), newer = Page()

    func testATapGivesTheOnlyAnswer() {
        var slot = DialogSlot<Dialog>()
        var cancelled = 0
        let sure = Dialog("¿Seguro?")
        XCTAssertNil(slot.show(sure, for: older) { cancelled += 1 })
        XCTAssertTrue(slot.tapped(sure))
        XCTAssertNil(slot.cancel(), "leaving the app after the tap answers nothing more")
        XCTAssertFalse(slot.tapped(sure), "a second tap gives no second answer")
        XCTAssertEqual(cancelled, 0)
    }

    func testAPageTakenAwayAnswersItsOpenDialogAsCancelledOnce() {
        var slot = DialogSlot<Dialog>()
        var cancelled = 0
        let sure = Dialog("¿Seguro?")
        _ = slot.show(sure, for: older) { cancelled += 1 }
        XCTAssertNil(slot.cancel(for: newer), "another page going takes nothing")
        XCTAssertEqual(cancelled, 0)
        XCTAssertTrue(slot.cancel(for: older) === sure, "the dialog goes with its page")
        XCTAssertEqual(cancelled, 1)
        XCTAssertFalse(slot.tapped(sure), "a tap that comes late gives no second answer")
        XCTAssertNil(slot.cancel())
        XCTAssertEqual(cancelled, 1)
    }

    func testANewerPagesDialogStaysWhenAnOlderPageGoes() {
        var slot = DialogSlot<Dialog>()
        var cancelled: [String] = []
        let first = Dialog("Primera"), second = Dialog("Segunda")
        _ = slot.show(first, for: older) { cancelled.append("Primera") }
        slot.cancel(for: older)
        _ = slot.show(second, for: newer) { cancelled.append("Segunda") }
        XCTAssertNil(slot.cancel(for: older))
        XCTAssertEqual(cancelled, ["Primera"])
        XCTAssertTrue(slot.tapped(second), "the newer page's dialog still waits for the person")
    }

    func testLeavingTheAppAnswersWhicheverDialogIsOpen() {
        var slot = DialogSlot<Dialog>()
        var cancelled = 0
        let sure = Dialog("¿Seguro?")
        _ = slot.show(sure, for: newer) { cancelled += 1 }
        XCTAssertTrue(slot.cancel() === sure)
        XCTAssertEqual(cancelled, 1)
    }

    func testADialogStillOpenIsAnsweredBeforeTheNextShows() {
        var slot = DialogSlot<Dialog>()
        var cancelled: [String] = []
        let first = Dialog("Primera"), second = Dialog("Segunda")
        _ = slot.show(first, for: older) { cancelled.append("Primera") }
        XCTAssertTrue(slot.show(second, for: older) { cancelled.append("Segunda") } === first)
        XCTAssertEqual(cancelled, ["Primera"])
    }

    func testALateTapOnADialogTheSamePageReplacedLeavesTheNewerOneWaiting() {
        var slot = DialogSlot<Dialog>()
        var cancelled: [String] = []
        let first = Dialog("Primera"), second = Dialog("Segunda")
        _ = slot.show(first, for: older) { cancelled.append("Primera") }
        _ = slot.show(second, for: older) { cancelled.append("Segunda") }
        XCTAssertFalse(slot.tapped(first), "the replaced dialog was already answered as cancelled")
        XCTAssertEqual(cancelled, ["Primera"])
        XCTAssertTrue(slot.tapped(second), "the newer dialog still waits for the person")
        XCTAssertNil(slot.cancel())
        XCTAssertEqual(cancelled, ["Primera"])
    }
}
