import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Households»): the app keeps one pairing per household, names it as its door says it, lists only
// this iPhone's pairings, and shows no switcher to an iPhone with one.
final class HouseholdTests: XCTestCase {
    let mac = "maquina-sint.tail0000.ts.net"
    var first: Household { Household(door: Door(host: mac), name: "finco") }
    var second: Household { Household(door: Door(host: mac, row: 2), name: "finco 2 · Hogar sintético") }

    func testTheNameIsTheOneTheDoorsManifestSays() {
        XCTAssertEqual(Household.name(inManifest: #"{"name":"finco 2 · Hogar sintético","short_name":"x","hogar":"Hogar sintético"}"#), "Hogar sintético")
        XCTAssertEqual(Household.name(inManifest: #"{"hogar":"  Casa  "}"#), "Casa")
        for body in ["", "no json", "[]", #"{}"#, #"{"name":"finco"}"#, #"{"hogar":""}"#, #"{"hogar":7}"#, #"{"hogar":"a\nb"}"#,
                     #"{"hogar":"\#(String(repeating: "x", count: 81))"}"#] {
            XCTAssertNil(Household.name(inManifest: body), body)
        }
    }

    func testUntilTheDoorSaysItsNameAHouseholdIsCalledByItsRow() {
        XCTAssertEqual(Household.fallbackName(for: first.door), "finco")
        XCTAssertEqual(Household.fallbackName(for: second.door), "finco 2")
    }

    func testOnePairingShowsNoSwitcher() {
        var book = PairingBook()
        XCTAssertTrue(book.isEmpty)
        XCTAssertFalse(book.showsSwitcher)
        book.keep(first)
        XCTAssertFalse(book.showsSwitcher)
        book.keep(second)
        XCTAssertTrue(book.showsSwitcher)
        XCTAssertEqual(book.households.map(\.id), [first.id, second.id])
    }

    func testAHouseholdIsPairedOnceAndTakesItsNewName() {
        var book = PairingBook([first, second])
        book.keep(Household(door: first.door, name: "finco nuevo"))
        XCTAssertEqual(book.households.count, 2)
        XCTAssertEqual(book.household(first.id)?.name, "finco nuevo")
        XCTAssertEqual(PairingBook([first, first]).households.count, 1)
    }

    func testRemovingOnePairingLeavesTheOther() {
        var book = PairingBook([first, second])
        book.remove(first.id)
        XCTAssertEqual(book.households, [second])
        XCTAssertFalse(book.showsSwitcher)
        book.remove("otro:8094")
        XCTAssertEqual(book.households, [second])
    }

    func testAnOpeningShowsTheLastHouseholdWhileItIsPairedAndElseTheFirst() {
        var book = PairingBook([first, second])
        XCTAssertEqual(book.opening(last: second.id), second)
        XCTAssertEqual(book.opening(last: nil), first)
        XCTAssertEqual(book.opening(last: "otro:8094"), first)
        book.remove(second.id)
        XCTAssertEqual(book.opening(last: second.id), first, "a household no longer paired is never opened")
        book.remove(first.id)
        XCTAssertNil(book.opening(last: first.id))
    }
}
