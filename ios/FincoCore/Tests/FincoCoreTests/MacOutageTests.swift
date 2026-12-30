import XCTest
@testable import FincoCore
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Intent (docs/iphone.md, «Tu Mac no contesta»): a Mac that does not answer (timeout, Tailscale off, 502/503/504) shows
// the native screen instead of a page.
final class MacOutageTests: XCTestCase {
    func testGatewayStatusesAreAnOutage() {
        XCTAssertTrue(MacOutage.isOutage(status: 502))
        XCTAssertTrue(MacOutage.isOutage(status: 503))
        XCTAssertTrue(MacOutage.isOutage(status: 504))
        for status in [200, 303, 403, 404, 500] { XCTAssertFalse(MacOutage.isOutage(status: status), "\(status)") }
    }

    func testAnAddressNobodyAnswersIsAnOutage() {
        for code in [URLError.Code.timedOut, .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed, .networkConnectionLost,
                     .notConnectedToInternet] {
            XCTAssertTrue(MacOutage.isOutage(URLError(code)), "\(code)")
        }
        XCTAssertFalse(MacOutage.isOutage(URLError(.cancelled)))
        XCTAssertFalse(MacOutage.isOutage(URLError(.appTransportSecurityRequiresSecureConnection)))
    }

    func testOnlyAStopTheAppMadeLeavesThePageAsItIs() {
        XCTAssertFalse(MacOutage.failsTheLoad(URLError(.cancelled)))
        XCTAssertFalse(MacOutage.failsTheLoad(NSError(domain: "WebKitErrorDomain", code: 102)))
        XCTAssertTrue(MacOutage.failsTheLoad(URLError(.timedOut)))
        XCTAssertTrue(MacOutage.failsTheLoad(NSError(domain: "WebKitErrorDomain", code: 100)))
    }
}
