import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Pairing», step 7): the notice names the time «Aparatos» shows in its
// «Emparejado» column, so the person can find that row. The expected texts are typed in the door's own format.
final class AparatosTimeTests: XCTestCase {
    func testItWritesAMomentAsTheEmparejadoColumnDoes() throws {
        let zone = try XCTUnwrap(TimeZone(identifier: "America/Mexico_City"))
        // 2026-10-09 20:05 UTC is 14:05 in Mexico City.
        XCTAssertEqual(AparatosTime.label(Date(timeIntervalSince1970: 1_791_576_300), timeZone: zone), "9 oct, 14:05")
        // 2026-01-03 15:07 UTC is 09:07 there: the hour keeps its two digits, the day does not.
        XCTAssertEqual(AparatosTime.label(Date(timeIntervalSince1970: 1_767_452_820), timeZone: zone), "3 ene, 09:07")
    }
}
