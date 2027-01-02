import Foundation

/// A household's phone door as a line of the queue names it: the Mac's tailnet name and the port, which is how the first
/// household (8094) and a second one on the same Mac (8194) differ.
public struct GastoDoor: Equatable, Hashable, Codable {
    public let host: String
    public let port: Int

    public init(host: String, port: Int) {
        self.host = host
        self.port = port
    }

    /// The Mac's name judged as pairing judges it, and a port no lower than the unprivileged range.
    public static func valid(host: String, port: Int) throws -> GastoDoor {
        guard (1024...65535).contains(port) else { throw PairingError.invalidAddress }
        let door = try Pairing.validDoor(host)
        return GastoDoor(host: door.host, port: port)
    }

    /// One name for the door, the key of its key and of its lines.
    public var id: String { "\(host):\(port)" }

    /// The household as the person reads it: the answers of the «Gasto» key name no household, so the port names it, in the
    /// order the Mac's installations are numbered. The app's list and pages name a household by the name its manifest
    /// carries (`DoorContract.householdField`); this screen and Siri do not use it yet.
    public var household: String {
        switch port {
        case GastoContract.firstDoorPort: return "Hogar 1"
        case GastoContract.secondDoorPort: return "Hogar 2"
        default: return "Hogar \(port)"
        }
    }

    public var origin: String { "\(DoorContract.scheme)://\(host):\(port)" }
    public var pairURL: URL { url(GastoContract.pairPath) }
    public var lineURL: URL { url(GastoContract.linePath) }

    /// Only this door's own scheme, host and port count as the door.
    public func contains(_ url: URL) -> Bool {
        url.scheme?.lowercased() == DoorContract.scheme && url.host?.lowercased() == host && url.port == port
            && url.user == nil && url.password == nil
    }

    private func url(_ path: String) -> URL {
        var parts = URLComponents()
        parts.scheme = DoorContract.scheme
        parts.host = host
        parts.port = port
        parts.path = path
        return parts.url!
    }
}
