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

    func testAnAddressNobodyAnswersFailsTheLoad() {
        for code in [URLError.Code.timedOut, .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed, .networkConnectionLost,
                     .notConnectedToInternet] {
            XCTAssertTrue(MacOutage.failsTheLoad(URLError(code)), "\(code)")
        }
    }

    func testAnAnswerCutShortFailsTheLoadToo() {
        for code in [URLError.Code.cannotDecodeContentData, .cannotParseResponse, .badServerResponse] {
            XCTAssertTrue(MacOutage.failsTheLoad(URLError(code)), "\(code)")
        }
        XCTAssertTrue(MacOutage.failsTheLoad(NSError(domain: "WebKitErrorDomain", code: 100)))
    }

    func testOnlyAStopThatWasMeantLeavesThePageAsItIs() {
        XCTAssertFalse(MacOutage.failsTheLoad(URLError(.cancelled)))
        // WebKit's «cannot show URL» and «frame load interrupted», which follow a navigation a policy decision stopped.
        XCTAssertFalse(MacOutage.failsTheLoad(NSError(domain: "WebKitErrorDomain", code: 101)))
        XCTAssertFalse(MacOutage.failsTheLoad(NSError(domain: "WebKitErrorDomain", code: 102)))
    }
}
