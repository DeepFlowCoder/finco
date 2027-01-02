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

    // Intent (docs/iphone.md, «Households»): each household is its own door, with its own port and cookie name, and a
    // page or a session of one is never the other's.
    func testTwoHouseholdsOnOneMacAreTwoDoors() throws {
        let second = Door(host: "maquina-sint.tail0000.ts.net", row: 2)
        XCTAssertNotEqual(door, second)
        XCTAssertNotEqual(door.id, second.id)
        XCTAssertEqual(second.home.absoluteString, "http://maquina-sint.tail0000.ts.net:8194/tarjetas")
        XCTAssertEqual(second.origin, "http://maquina-sint.tail0000.ts.net:8194")
        XCTAssertFalse(door.contains(second.home))
        XCTAssertFalse(second.contains(door.home))
        XCTAssertFalse(second.isEntry(URL(string: "http://maquina-sint.tail0000.ts.net:8094/entrar")!))
        // The page's own «Tus hogares» link is the app's to answer, and only on its own door.
        XCTAssertTrue(second.isHouseholds(URL(string: "http://maquina-sint.tail0000.ts.net:8194/hogares")!))
        XCTAssertTrue(second.isHouseholds(second.households))
        XCTAssertEqual(second.households.absoluteString, "http://maquina-sint.tail0000.ts.net:8194/hogares")
        XCTAssertFalse(second.isHouseholds(URL(string: "http://maquina-sint.tail0000.ts.net:8094/hogares")!))
        XCTAssertFalse(second.isHouseholds(URL(string: "http://maquina-sint.tail0000.ts.net:8194/hogares/crear")!))
        XCTAssertEqual(second.cookieHeader(value: "tok_sint"), "hogar_sesion_2=tok_sint")
        let cookie = try XCTUnwrap(HTTPCookie(properties: second.sessionCookieProperties(value: "tok_sint")))
        XCTAssertEqual(cookie.name, "hogar_sesion_2")
        XCTAssertNil(Door(host: "maquina-sint.tail0000.ts.net", port: 8095), "only the rows' ports are doors")
        XCTAssertEqual(Door(host: "maquina-sint.tail0000.ts.net", port: 8194), second)
    }
}
