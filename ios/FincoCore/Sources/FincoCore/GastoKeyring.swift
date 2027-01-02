import Foundation

/// The «Gasto» keys this iPhone holds, one per door, and the name each door's household goes by, kept as one value. A key
/// opens only `POST /anotar/linea` and is sent only to the door it came from.
public struct GastoKeyring: Equatable, Codable {
    public struct Entry: Equatable, Codable {
        public let host: String
        public let port: Int
        public let key: String
        /// The door refused the key as no longer paired: it stays until pairing again replaces it, and is not offered.
        public var stale: Bool

        public var door: GastoDoor { GastoDoor(host: host, port: port) }
    }

    /// A household's name as the app last read it from its door's manifest (`DoorContract.householdField`). It is kept
    /// here, readable after the first unlock, because Siri names the household with the iPhone locked, and the pairing's
    /// own item, whose label also carries the name, is made for an unlocked iPhone. A door's name is kept even before its
    /// key, so a key paired after the household was opened in the app already goes by it.
    public struct Name: Equatable, Codable {
        public let host: String
        public let port: Int
        public let name: String

        public var door: GastoDoor { GastoDoor(host: host, port: port) }
    }

    public private(set) var entries: [Entry]
    public private(set) var names: [Name]

    public init(entries: [Entry] = [], names: [Name] = []) {
        self.entries = entries
        self.names = names
    }

    private enum CodingKeys: String, CodingKey {
        case entries, names
    }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        entries = try values.decode([Entry].self, forKey: .entries)
        // A keyring kept by a version of the app that kept no names has none: its keys stay.
        names = try values.decodeIfPresent([Name].self, forKey: .names) ?? []
    }

    /// Every household paired, in the order of their ports.
    public var doors: [GastoDoor] { entries.map(\.door).sorted { ($0.port, $0.host) < ($1.port, $1.host) } }

    /// The households a line can be noted in now.
    public var liveDoors: [GastoDoor] { entries.filter { !$0.stale }.map(\.door).sorted { ($0.port, $0.host) < ($1.port, $1.host) } }

    public func key(for door: GastoDoor) -> String? { entries.first { $0.door == door }?.key }

    public func isStale(_ door: GastoDoor) -> Bool { entries.first { $0.door == door }?.stale ?? false }

    public mutating func set(key: String, for door: GastoDoor) {
        entries.removeAll { $0.door == door }
        entries.append(Entry(host: door.host, port: door.port, key: key, stale: false))
    }

    public mutating func markStale(_ door: GastoDoor) {
        guard let index = entries.firstIndex(where: { $0.door == door }) else { return }
        entries[index].stale = true
    }

    /// The household's name as `door`'s manifest last said it, nil for a door the app never opened.
    public func name(of door: GastoDoor) -> String? { names.first { $0.door == door }?.name }

    /// Keeps `name` as `door`'s household name. False when it is no name the person can be shown, or the one already kept.
    public mutating func setName(_ name: String, for door: GastoDoor) -> Bool {
        guard let valid = Household.validName(name), self.name(of: door) != valid else { return false }
        names.removeAll { $0.door == door }
        names.append(Name(host: door.host, port: door.port, name: valid))
        return true
    }

    public func encoded() -> Data {
        // Encoding plain values cannot fail.
        try! JSONEncoder().encode(self)
    }

    /// The item as written by `encoded()`, each door judged again as pairing judges it and each name as the manifest's is.
    /// Anything else is no keyring.
    public static func decode(_ data: Data) -> GastoKeyring? {
        guard let ring = try? JSONDecoder().decode(GastoKeyring.self, from: data),
              ring.entries.allSatisfy({ (try? GastoDoor.valid(host: $0.host, port: $0.port)) == $0.door && GastoPairing.isBearerToken($0.key) }),
              ring.names.allSatisfy({ (try? GastoDoor.valid(host: $0.host, port: $0.port)) == $0.door && Household.validName($0.name) == $0.name })
        else { return nil }
        return ring
    }
}
