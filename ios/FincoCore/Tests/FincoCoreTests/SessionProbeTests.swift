import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Pairing again»): an expired or revoked session shows «Empareja este iPhone otra vez»; any
// other refusal shows the door's own page.
final class SessionProbeTests: XCTestCase {
    // The sentence the door's entry page carries when it refuses (hogar-pantalla.mjs, paginaEntradaHogar).
    private func denied(_ reason: String) -> String {
        "<main><section><p role=\"alert\">No se pudo entrar (\(reason)).</p><p>Pide el código en la Mac.</p></section></main>"
    }

    func testALiveSessionOpensTheDoor() {
        XCTAssertEqual(SessionProbe.classify(status: 200, body: "{\"name\":\"finco\"}"), .alive)
    }

    func testOnlyPairingAgainMendsTheseRefusals() {
        for reason in ["sin-sesion", "sesion-revocada", "sesion-caducada", "nodo-cambio", "dispositivo-distinto"] {
            XCTAssertEqual(SessionProbe.classify(status: 403, body: denied(reason)), .pairAgain(reason: reason), reason)
        }
    }

    func testOtherRefusalsShowTheDoorsPage() {
        XCTAssertEqual(SessionProbe.classify(status: 403, body: denied("nodo-desconocido")), .door(status: 403))
        XCTAssertEqual(SessionProbe.classify(status: 403, body: "<p>Prohibido</p>"), .door(status: 403))
        XCTAssertEqual(SessionProbe.classify(status: 403, body: denied("<b>sin-sesion</b>")), .door(status: 403))
        XCTAssertEqual(SessionProbe.classify(status: 404, body: denied("sin-sesion")), .door(status: 404))
    }

    func testAMacThatDoesNotAnswerIsAnOutage() {
        XCTAssertEqual(SessionProbe.classify(status: 503, body: "<p>Tu hogar está cerrado.</p>"), .outage)
        XCTAssertEqual(SessionProbe.classify(status: 502, body: ""), .outage)
    }
}
