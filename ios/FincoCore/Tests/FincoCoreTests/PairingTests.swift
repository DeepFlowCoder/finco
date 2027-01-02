import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Pairing»): «Escanear el código» reads the «Aparatos» QR, or the person types the 8-character
// code; anything that is not a browser pairing for a Mac's ts.net name opens nothing.
final class PairingTests: XCTestCase {
    // The QR text «Aparatos» draws (acciones/aparatos.mjs): lower-case code, the Mac's tailnet name and port 8094.
    let qr = "http://maquina-sint.tail0000.ts.net:8094/entrar?codigo=abcdefgh"

    func testTheAparatosQROpensTheEntryPageWithTheCodeInPlace() throws {
        let target = try Pairing.parseQR(qr)
        XCTAssertEqual(target.door, Door(host: "maquina-sint.tail0000.ts.net"))
        XCTAssertEqual(target.code, "ABCDEFGH")
        XCTAssertEqual(target.entry.absoluteString, "http://maquina-sint.tail0000.ts.net:8094/entrar?codigo=ABCDEFGH")
    }

    // Intent (docs/iphone.md, «Pairing»): the QR names the household's door port, and the port is one of the rows.
    func testTheSecondHouseholdsQRNamesItsOwnDoor() throws {
        let target = try Pairing.parseQR("http://maquina-sint.tail0000.ts.net:8194/entrar?codigo=abcdefgh")
        XCTAssertEqual(target.door, Door(host: "maquina-sint.tail0000.ts.net", row: 2))
        XCTAssertNotEqual(target.door, try Pairing.parseQR(qr).door, "one Mac, two doors")
        XCTAssertEqual(target.door.port, 8194)
        XCTAssertEqual(target.door.cookieName, "hogar_sesion_2")
        XCTAssertEqual(target.entry.absoluteString, "http://maquina-sint.tail0000.ts.net:8194/entrar?codigo=ABCDEFGH")
        XCTAssertEqual(try Pairing.door(fromAddress: "maquina-sint.tail0000.ts.net:8194"), target.door)
    }

    func testOtherQRsAreNotABrowserPairing() {
        let refused = [
            // The «Gasto» shortcut's QR from the same screen: a key for the shortcut, never a browser session.
            "http://maquina-sint.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefgh",
            "https://maquina-sint.tail0000.ts.net:8094/entrar?codigo=abcdefgh",
            "http://maquina-sint.tail0000.ts.net/entrar?codigo=abcdefgh",
            "http://maquina-sint.tail0000.ts.net:8095/entrar?codigo=abcdefgh",
            "http://maquina-sint.tail0000.ts.net:8195/entrar?codigo=abcdefgh",
            "http://maquina-sint.tail0000.ts.net:8096/entrar?codigo=abcdefgh",
            "http://maquina-sint.tail0000.ts.net:8094/entrar?codigo=abcdefgh&otro=1",
            "http://maquina-sint.tail0000.ts.net:8094/entrar?codigo=abcdefgh#x",
            "http://alguien:@maquina-sint.tail0000.ts.net:8094/entrar?codigo=abcdefgh",
            "http://example.com:8094/entrar?codigo=abcdefgh",
            "http://tail0000.ts.net:8094/entrar?codigo=abcdefgh",
            "http://maquina-sint.tail0000.ts.net:8094/entrar?codigo=abcdefg",
            "http://maquina-sint.tail0000.ts.net:8094/entrar?codigo=abcdefg0",
            "http://maquina-sint.tail0000.ts.net:8094/entrar",
            "Emparejar un aparato",
            "",
        ]
        for text in refused {
            XCTAssertThrowsError(try Pairing.parseQR(text), text) { XCTAssertEqual($0 as? PairingError, .notFincoCode, text) }
        }
    }

    func testTheTypedCodeIsReadAsTheDoorReadsIt() throws {
        XCTAssertEqual(try Pairing.normalizeCode("ABCD-EFGH"), "ABCDEFGH")
        XCTAssertEqual(try Pairing.normalizeCode(" abcd efgh "), "ABCDEFGH")
        // 0, 1, I, L and O are never drawn by the door; sending one would spend one of the window's three tries.
        for typed in ["ABCD-EFG0", "ABCD-EFGI", "ABCD-EFG", "ABCD-EFGHJ", "ABCD_EFGH", "ABCD-EFGÑ"] {
            XCTAssertThrowsError(try Pairing.normalizeCode(typed), typed) { XCTAssertEqual($0 as? PairingError, .invalidCode, typed) }
        }
    }

    func testTheAddressMayBeTheNameOrTheEntryAddressAparatosWrites() throws {
        let door = Door(host: "maquina-sint.tail0000.ts.net")
        for address in ["maquina-sint.tail0000.ts.net", "Maquina-Sint.tail0000.ts.net.", "maquina-sint.tail0000.ts.net:8094",
                        "http://maquina-sint.tail0000.ts.net:8094/entrar", "http://maquina-sint.tail0000.ts.net:8094/"] {
            XCTAssertEqual(try Pairing.door(fromAddress: address), door, address)
        }
        let target = try Pairing.typed(code: "abcd-efgh", address: "maquina-sint.tail0000.ts.net")
        XCTAssertEqual(target.entry.absoluteString, "http://maquina-sint.tail0000.ts.net:8094/entrar?codigo=ABCDEFGH")
    }

    func testAnAddressTheDoorDoesNotAnswerOnIsRefused() {
        for address in ["maquina-sint", "maquina-sint.local", "tail0000.ts.net", "https://maquina-sint.tail0000.ts.net",
                        "maquina-sint.tail0000.ts.net:443", "maquina-sint.tail0000.ts.net:8195", "http://maquina-sint.tail0000.ts.net:8094/tablero",
                        "http://yo:@maquina-sint.tail0000.ts.net:8094", "maquina-sint.tail0000.ts.net:8094/entrar?codigo=x", ""] {
            XCTAssertThrowsError(try Pairing.door(fromAddress: address), address) {
                XCTAssertEqual($0 as? PairingError, .invalidAddress, address)
            }
        }
    }
}
