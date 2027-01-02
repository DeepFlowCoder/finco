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

// Intent (docs/iphone.md, «Versions»): an app and a door that no longer match show a native screen that says who updates.
final class CompatibilityTests: XCTestCase {
    func testMatchingNumbersAreCompatible() {
        XCTAssertEqual(Compatibility.check(door: 1, doorOldest: 1, app: 1, oldestDoor: 0), .compatible)
        XCTAssertEqual(Compatibility.check(door: 2, doorOldest: 1, app: 1, oldestDoor: 0), .compatible)
    }

    func testADoorThatNoLongerAcceptsTheAppNeedsTheAppUpdated() {
        XCTAssertEqual(Compatibility.check(door: 3, doorOldest: 2, app: 1, oldestDoor: 0), .appTooOld)
    }

    func testADoorOlderThanTheAppWorksWithNeedsTheMacUpdated() {
        XCTAssertEqual(Compatibility.check(door: 1, doorOldest: 1, app: 3, oldestDoor: 2), .doorTooOld)
    }

    func testTheAppWorksWithTheDoorOfThePreviousRelease() {
        XCTAssertEqual(Compatibility.check(door: DoorContract.contract - 1, doorOldest: 0), .compatible)
    }

    func testADoorThatNamesNoNumberPredatesNumberingAndIsAccepted() {
        XCTAssertEqual(Compatibility.check(manifest: "{\"name\":\"finco\"}", app: 1, oldestDoor: 0), .compatible)
        XCTAssertEqual(Compatibility.check(manifest: "{\"name\":\"finco\"}", app: 2, oldestDoor: 1), .doorTooOld)
        XCTAssertEqual(Compatibility.check(manifest: "not json", app: 1, oldestDoor: 0), .compatible)
        XCTAssertEqual(Compatibility.check(manifest: "{\"contrato\":true,\"contratoMinimo\":1.5}", app: 1, oldestDoor: 0), .compatible)
    }

    func testTheManifestNumbersAreRead() {
        XCTAssertEqual(Compatibility.check(manifest: "{\"contrato\":4,\"contratoMinimo\":3}", app: 2, oldestDoor: 0), .appTooOld)
        XCTAssertEqual(SessionProbe.classify(status: 200, body: "{\"contrato\":\(DoorContract.contract + 1),\"contratoMinimo\":\(DoorContract.contract + 1)}"),
                       .incompatible(.appTooOld))
        XCTAssertEqual(SessionProbe.classify(status: 200, body: "{\"contrato\":\(DoorContract.contract),\"contratoMinimo\":\(DoorContract.contract)}"), .alive)
    }
}
