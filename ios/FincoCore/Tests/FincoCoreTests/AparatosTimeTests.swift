import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Pairing», step 7): the notice names the moment in the format of the «Emparejado»
// column of «Aparatos», on this iPhone's clock and with its zone, since the Mac's clock may be in another. The
// expected texts are typed in the door's own format.
final class AparatosTimeTests: XCTestCase {
    let moment = Date(timeIntervalSince1970: 1_791_576_300)

    func testItWritesAMomentAsTheEmparejadoColumnDoes() throws {
        let zone = try XCTUnwrap(TimeZone(identifier: "America/Mexico_City"))
        // 2026-10-09 20:05 UTC is 14:05 in Mexico City.
        XCTAssertEqual(AparatosTime.label(moment, timeZone: zone), "9 oct, 14:05")
        // 2026-01-03 15:07 UTC is 09:07 there: the hour keeps its two digits, the day does not.
        XCTAssertEqual(AparatosTime.label(Date(timeIntervalSince1970: 1_767_452_820), timeZone: zone), "3 ene, 09:07")
    }

    func testTheSameMomentOnTwoClocksNamesEachZone() throws {
        let mac = try XCTUnwrap(TimeZone(identifier: "America/Mexico_City"))
        let iPhone = try XCTUnwrap(TimeZone(identifier: "Asia/Tokyo"))
        XCTAssertEqual(AparatosTime.label(moment, timeZone: iPhone), "10 oct, 05:05", "Tokyo is 15 hours ahead of Mexico City")
        XCTAssertEqual(AparatosTime.zone(moment, timeZone: iPhone), "UTC+9")
        XCTAssertEqual(AparatosTime.zone(moment, timeZone: mac), "UTC-6")
        XCTAssertEqual(AparatosTime.zone(moment, timeZone: try XCTUnwrap(TimeZone(identifier: "Asia/Kolkata"))), "UTC+5:30")
        XCTAssertEqual(AparatosTime.zone(moment, timeZone: try XCTUnwrap(TimeZone(identifier: "UTC"))), "UTC")
    }
}
