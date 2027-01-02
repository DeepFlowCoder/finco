import Foundation

/// A household this iPhone is paired with, as the switcher lists it: its door and its name as that door says it.
public struct Household: Equatable, Identifiable {
    public let door: Door
    public let name: String

    public var id: String { door.id }

    public init(door: Door, name: String) {
        self.door = door
        self.name = name
    }

    /// The name the door's own manifest gives (`hogar`, the name its pages say): what the person sees in the list, so it is short, has
    /// no control character and is never empty.
    public static func validName(_ text: String) -> String? {
        let name = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, name.count <= 80, !name.unicodeScalars.contains(where: { $0.value < 0x20 || $0.value == 0x7f }) else { return nil }
        return name
    }

    /// What a household is called until its door's manifest says its name: «finco» for the first row, «finco 2» for the second.
    public static func fallbackName(for door: Door) -> String {
        door.row == 1 ? "finco" : "finco \(door.row)"
    }

    /// The fallback name of a door named by its id (`host:port`), nil for anything else, such as the bare host an earlier
    /// notice kept.
    public static func fallbackName(forDoorID id: String) -> String? {
        guard let at = id.lastIndex(of: ":"), let port = Int(id[id.index(after: at)...]),
              let door = try? Pairing.validDoor(String(id[..<at]), port: port), door.id == id else { return nil }
        return fallbackName(for: door)
    }

    /// The household's name in the body of the door's answer to the session check, its web manifest: the name its pages
    /// say, never the web app's own name, which the first household shares with every other finco.
    public static func name(inManifest body: String) -> String? {
        guard let json = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any],
              let name = json[DoorContract.householdField] as? String else { return nil }
        return validName(name)
    }
}

/// The pairings this iPhone keeps, and nothing else: no door lists another household and the app never asks one. The
/// switcher draws from this list alone.
public struct PairingBook: Equatable {
    public private(set) var households: [Household]

    public init(_ households: [Household] = []) {
        self.households = []
        for household in households { keep(household) }
    }

    public var isEmpty: Bool { households.isEmpty }

    /// The list of pairings is drawn only when there is more than one to choose from.
    public var showsSwitcher: Bool { households.count > 1 }

    public func household(_ id: String) -> Household? {
        households.first { $0.id == id }
    }

    /// A pairing kept, replacing the one of the same door: a door is paired once.
    public mutating func keep(_ household: Household) {
        if let index = households.firstIndex(where: { $0.id == household.id }) {
            households[index] = household
        } else {
            households.append(household)
        }
    }

    /// Removing a pairing touches only that door's.
    public mutating func remove(_ id: String) {
        households.removeAll { $0.id == id }
    }

    /// The household an opening shows: the last one used while it is still paired, else the first.
    public func opening(last: String?) -> Household? {
        last.flatMap(household) ?? households.first
    }
}
