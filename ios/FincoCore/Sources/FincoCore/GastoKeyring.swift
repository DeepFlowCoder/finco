import Foundation

/// The «Gasto» keys this iPhone holds, one per door, kept as one value. A key opens only `POST /anotar/linea` and is
/// sent only to the door it came from.
public struct GastoKeyring: Equatable, Codable {
    public struct Entry: Equatable, Codable {
        public let host: String
        public let port: Int
        public let key: String
        /// The door refused the key as no longer paired: it stays until pairing again replaces it, and is not offered.
        public var stale: Bool

        public var door: GastoDoor { GastoDoor(host: host, port: port) }
    }

    public private(set) var entries: [Entry]

    public init(entries: [Entry] = []) {
        self.entries = entries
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

    public func encoded() -> Data {
        // Encoding plain values cannot fail.
        try! JSONEncoder().encode(self)
    }

    /// The item as written by `encoded()`, each door judged again as pairing judges it. Anything else is no keyring.
    public static func decode(_ data: Data) -> GastoKeyring? {
        guard let ring = try? JSONDecoder().decode(GastoKeyring.self, from: data),
              ring.entries.allSatisfy({ (try? GastoDoor.valid(host: $0.host, port: $0.port)) == $0.door && GastoPairing.isBearerToken($0.key) })
        else { return nil }
        return ring
    }
}
