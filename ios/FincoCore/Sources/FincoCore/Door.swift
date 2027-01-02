import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// One household's phone door: http on its row's port at the Mac's tailnet name, the address `tailscale serve` publishes.
/// A Mac holds one door per household, each with its own port and session cookie name, from the closed row table.
public struct Door: Equatable, Hashable, Codable {
    /// The Mac's full tailnet name, lowercased, such as `maquina.tail0000.ts.net`.
    public let host: String
    /// The household's row in `DoorContract.ports`, counted from 1.
    public let row: Int

    public init(host: String, row: Int = 1) {
        precondition((1...DoorContract.ports.count).contains(row), "a door belongs to one of the installations' rows")
        self.host = host
        self.row = row
    }

    /// The door on `port`, which must be one of the rows' ports: any other is no door of finco's.
    public init?(host: String, port: Int) {
        guard let index = DoorContract.ports.firstIndex(of: port) else { return nil }
        self.init(host: host, row: index + 1)
    }

    public var port: Int { DoorContract.ports[row - 1] }
    /// The name of this door's session cookie, from its row.
    public var cookieName: String { DoorContract.cookies[row - 1] }
    /// What tells one door from another on this phone: the Mac's name and the door's port.
    public var id: String { "\(host):\(port)" }

    public var home: URL { url(DoorContract.home) }
    public var households: URL { url(DoorContract.households) }
    public var probe: URL { url(DoorContract.probe) }
    public var signOut: URL { url(DoorContract.signOut) }
    /// The `Origin` the door requires on a POST: its own address, as a browser on its page would send it.
    public var origin: String { "\(DoorContract.scheme)://\(host):\(port)" }

    /// The entry page with the code already in its field: the door's GET never opens a session, so the person still
    /// taps «Entrar», exactly as with the QR in Safari.
    public func entry(code: String) -> URL {
        var parts = components(DoorContract.entryPath)
        parts.queryItems = [URLQueryItem(name: DoorContract.codeField, value: code)]
        return parts.url!
    }

    /// Only the door's own scheme, host and port count as the door; a user name in front of the host is never it.
    public func contains(_ url: URL) -> Bool {
        url.scheme?.lowercased() == DoorContract.scheme
            && url.host?.lowercased() == host
            && url.port == port
            && url.user == nil && url.password == nil
    }

    /// Whether this navigation is the door's answer to a sent entry form: the 303 after «Entrar» goes to the home page.
    public func isHome(_ url: URL) -> Bool {
        contains(url) && url.path == DoorContract.home
    }

    /// Whether a page of the paired door is going to the entry page: «Salir» ends there, after the door closed the
    /// session, and pairing again is the app's own screen.
    public func isEntry(_ url: URL) -> Bool {
        contains(url) && url.path == DoorContract.entryPath
    }

    /// The page's own «Tus hogares» link, which on a phone lists only this door's household: the app shows its own list
    /// of this iPhone's pairings instead.
    public func isHouseholds(_ url: URL) -> Bool {
        contains(url) && url.path == DoorContract.households
    }

    /// The session cookie as the door sets it, for the web view's non-persistent store. No expiry, so it ends with the
    /// store; never Secure, since the door is http inside the tailnet and a Secure cookie would not travel; HttpOnly,
    /// so the pages' scripts never read it.
    public func sessionCookieProperties(value: String) -> [HTTPCookiePropertyKey: Any] {
        var properties: [HTTPCookiePropertyKey: Any] = [
            .name: cookieName, .value: value, .domain: host, .path: "/", .discard: "TRUE",
            HTTPCookiePropertyKey("HttpOnly"): "TRUE",
        ]
        // swift-corelibs-foundation, which runs these tests off Apple platforms, has no SameSite key.
        #if canImport(Darwin)
        properties[.sameSitePolicy] = HTTPCookieStringPolicy.sameSiteStrict
        #endif
        return properties
    }

    /// The `Cookie` header for the app's own session check, which runs outside the web view.
    public func cookieHeader(value: String) -> String {
        "\(cookieName)=\(value)"
    }

    func url(_ path: String) -> URL {
        components(path).url!
    }

    private func components(_ path: String) -> URLComponents {
        var parts = URLComponents()
        parts.scheme = DoorContract.scheme
        parts.host = host
        parts.port = port
        parts.path = path
        return parts
    }
}
