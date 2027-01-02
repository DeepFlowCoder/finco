import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Pairing»): a session the iPhone could not keep is closed with the door's «Salir», and the
// app says whether the door confirmed it.
final class SignOutAnswerTests: XCTestCase {
    let door = Door(host: "maquina-sint.tail0000.ts.net")

    func testTheDoorsRedirectToItsEntryPageConfirmsTheClose() {
        XCTAssertTrue(SessionProbe.signedOut(status: 303, location: "/entrar", door: door))
        XCTAssertTrue(SessionProbe.signedOut(status: 303, location: "http://maquina-sint.tail0000.ts.net:8094/entrar", door: door))
    }

    func testAnyOtherAnswerLeavesTheCloseUnconfirmed() {
        XCTAssertFalse(SessionProbe.signedOut(status: 303, location: "/tarjetas", door: door))
        XCTAssertFalse(SessionProbe.signedOut(status: 303, location: "http://otra.tail0000.ts.net:8094/entrar", door: door))
        XCTAssertFalse(SessionProbe.signedOut(status: 303, location: nil, door: door))
        XCTAssertFalse(SessionProbe.signedOut(status: 302, location: "/entrar", door: door))
        XCTAssertFalse(SessionProbe.signedOut(status: 403, location: nil, door: door), "the door refused the request")
        XCTAssertFalse(SessionProbe.signedOut(status: 502, location: nil, door: door), "tailscale serve with the door down")
    }
}
