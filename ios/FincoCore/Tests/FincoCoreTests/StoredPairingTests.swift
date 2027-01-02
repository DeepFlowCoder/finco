import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Session»): the Keychain keeps each household's door, and its session as one value,
// read back together after Face ID, so the session only ever goes to the door that opened it.
final class StoredPairingTests: XCTestCase {
    let first = Door(host: "maquina-sint.tail0000.ts.net")
    let second = Door(host: "maquina-sint.tail0000.ts.net", row: 2)

    func testTheDoorAndItsSessionComeBackTogether() throws {
        for door in [first, second] {
            let stored = StoredPairing(door: door, cookie: "tok_sint")
            XCTAssertEqual(StoredPairing.decode(stored.encoded()), stored)
        }
        XCTAssertNotEqual(StoredPairing(door: first, cookie: "tok_sint").encoded(), StoredPairing(door: second, cookie: "tok_sint").encoded())
    }

    func testAnItemThatIsNotAPairingIsNoPairing() {
        let mac = #""host":"maquina-sint.tail0000.ts.net""#
        for text in [
            "",
            "tok_sint",
            #"{"cookie":"tok_sint"}"#,
            #"{\#(mac),"port":8094}"#,
            #"{\#(mac),"port":8094,"cookie":""}"#,
            #"{\#(mac),"cookie":"tok_sint"}"#,

            #"{\#(mac),"port":8095,"cookie":"tok_sint"}"#,
            #"{\#(mac),"port":443,"cookie":"tok_sint"}"#,
            #"{"host":"example.com","port":8094,"cookie":"tok_sint"}"#,
            #"{"host":"MAQUINA-SINT.tail0000.ts.net","port":8094,"cookie":"tok_sint"}"#,
        ] {
            XCTAssertNil(StoredPairing.decode(Data(text.utf8)), text)
        }
    }
}
