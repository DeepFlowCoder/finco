import Foundation

/// One Keychain item's value: a household's door and the session it opened, written and read together, so a session can
/// never be sent to another door than the one that opened it. Each household on this iPhone has its own item; the
/// household's name lives on the item's label, which the list reads without Face ID.
public struct StoredPairing: Equatable {
    public let door: Door
    public let cookie: String

    public init(door: Door, cookie: String) {
        self.door = door
        self.cookie = cookie
    }

    private struct Fields: Codable {
        let host: String
        let port: Int
        let cookie: String
    }

    public func encoded() -> Data {
        // Encoding two strings and a number cannot fail.
        try! JSONEncoder().encode(Fields(host: door.host, port: door.port, cookie: cookie))
    }

    /// The item as written by `encoded()`, with its Mac's name judged again as pairing judges it and its port as one of
    /// the households' doors. Anything else is no pairing: the app asks to pair again rather than guess.
    public static func decode(_ data: Data) -> StoredPairing? {
        guard let fields = try? JSONDecoder().decode(Fields.self, from: data), !fields.cookie.isEmpty,
              let door = try? Pairing.validDoor(fields.host, port: fields.port), door.host == fields.host else { return nil }
        return StoredPairing(door: door, cookie: fields.cookie)
    }
}
