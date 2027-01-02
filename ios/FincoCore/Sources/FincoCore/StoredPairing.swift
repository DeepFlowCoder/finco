import Foundation

/// The Keychain item's one value: the paired Mac and its session, written and read together, so a session can never be
/// sent to another Mac than the one that opened it.
public struct StoredPairing: Equatable {
    public let door: Door
    public let cookie: String

    public init(door: Door, cookie: String) {
        self.door = door
        self.cookie = cookie
    }

    private struct Fields: Codable {
        let host: String
        let cookie: String
    }

    public func encoded() -> Data {
        // Encoding two strings cannot fail.
        try! JSONEncoder().encode(Fields(host: door.host, cookie: cookie))
    }

    /// The item as written by `encoded()`, with its Mac's name judged again as pairing judges it. Anything else is no
    /// pairing: the app asks to pair again rather than guess.
    public static func decode(_ data: Data) -> StoredPairing? {
        guard let fields = try? JSONDecoder().decode(Fields.self, from: data), !fields.cookie.isEmpty,
              let door = try? Pairing.validDoor(fields.host), door.host == fields.host else { return nil }
        return StoredPairing(door: door, cookie: fields.cookie)
    }
}
