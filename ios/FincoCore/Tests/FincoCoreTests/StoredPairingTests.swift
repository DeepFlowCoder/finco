import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Session»): the Keychain keeps the paired Mac and its session as one value, read back
// together after Face ID, so the session only ever goes to the Mac that opened it.
final class StoredPairingTests: XCTestCase {
    func testTheMacAndItsSessionComeBackTogether() throws {
        let stored = StoredPairing(door: Door(host: "maquina-sint.tail0000.ts.net"), cookie: "tok_sint")
        XCTAssertEqual(StoredPairing.decode(stored.encoded()), stored)
    }

    func testAnItemThatIsNotAPairingIsNoPairing() {
        for text in [
            "",
            "tok_sint",
            #"{"cookie":"tok_sint"}"#,
            #"{"host":"maquina-sint.tail0000.ts.net"}"#,
            #"{"host":"maquina-sint.tail0000.ts.net","cookie":""}"#,
            #"{"host":"example.com","cookie":"tok_sint"}"#,
            #"{"host":"MAQUINA-SINT.tail0000.ts.net","cookie":"tok_sint"}"#,
        ] {
            XCTAssertNil(StoredPairing.decode(Data(text.utf8)), text)
        }
    }
}
