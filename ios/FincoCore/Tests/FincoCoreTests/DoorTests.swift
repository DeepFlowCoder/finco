import XCTest
@testable import FincoCore
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Intent (docs/iphone.md, «Session»): the web view uses a non-persistent store and gets the door's session cookie after
// each Face ID, as the door itself would set it over http.
final class DoorTests: XCTestCase {
    let door = Door(host: "maquina-sint.tail0000.ts.net")

    func testTheDoorsAddresses() {
        XCTAssertEqual(door.home.absoluteString, "http://maquina-sint.tail0000.ts.net:8094/tarjetas")
        XCTAssertEqual(door.probe.absoluteString, "http://maquina-sint.tail0000.ts.net:8094/manifest.webmanifest")
        XCTAssertTrue(door.isHome(URL(string: "http://maquina-sint.tail0000.ts.net:8094/tarjetas")!))
        XCTAssertFalse(door.isHome(URL(string: "http://maquina-sint.tail0000.ts.net:8094/entrar")!))
        XCTAssertFalse(door.isHome(URL(string: "http://maquina-sint.tail0000.ts.net:8094/tablero")!))
        XCTAssertFalse(door.isHome(URL(string: "http://otra.tail0000.ts.net:8094/tarjetas")!))
    }

    // Intent (docs/iphone.md, «Session»): «Salir» closes the session at the door, which ends on its entry page.
    func testSigningOutEndsOnTheDoorsOwnEntryPage() {
        XCTAssertEqual(door.signOut.absoluteString, "http://maquina-sint.tail0000.ts.net:8094/salir")
        XCTAssertEqual(door.origin, "http://maquina-sint.tail0000.ts.net:8094")
        XCTAssertTrue(door.isEntry(URL(string: "http://maquina-sint.tail0000.ts.net:8094/entrar")!))
        XCTAssertTrue(door.isEntry(URL(string: "http://maquina-sint.tail0000.ts.net:8094/entrar?codigo=abcdefgh")!))
        XCTAssertFalse(door.isEntry(URL(string: "http://maquina-sint.tail0000.ts.net:8094/tablero")!))
        XCTAssertFalse(door.isEntry(URL(string: "http://otra.tail0000.ts.net:8094/entrar")!))
    }

    func testTheCookieIsTheDoorsSessionCookieWithoutExpiryOrSecure() throws {
        let cookie = try XCTUnwrap(HTTPCookie(properties: door.sessionCookieProperties(value: "tok_sint")))
        XCTAssertEqual(cookie.name, "hogar_sesion")
        XCTAssertEqual(cookie.value, "tok_sint")
        XCTAssertEqual(cookie.domain, "maquina-sint.tail0000.ts.net")
        XCTAssertEqual(cookie.path, "/")
        XCTAssertTrue(cookie.isHTTPOnly)
        XCTAssertFalse(cookie.isSecure, "a Secure cookie never travels over the door's http")
        XCTAssertTrue(cookie.isSessionOnly, "the cookie ends with the web view's store")
        XCTAssertNil(cookie.expiresDate)
        #if canImport(Darwin)
        XCTAssertEqual(cookie.sameSitePolicy, .sameSiteStrict)
        #endif
        XCTAssertEqual(door.cookieHeader(value: "tok_sint"), "hogar_sesion=tok_sint")
    }
}
