import Foundation

/// Whether this app and a door understand each other, read from the numbers in the door's manifest.
public enum Compatibility: Equatable {
    case compatible
    /// The door no longer accepts this app's contract: the app needs its update in TestFlight.
    case appTooOld
    /// The door speaks a contract older than the oldest this app works with: the Mac needs its update.
    case doorTooOld

    /// A door that names no number predates numbering and speaks 0, accepting 0. A member that is not a whole number
    /// counts as missing, so a malformed answer never blocks a phone.
    public static func check(manifest body: String, app: Int = DoorContract.contract, oldestDoor: Int = DoorContract.oldestDoor) -> Compatibility {
        let json = (try? JSONSerialization.jsonObject(with: Data(body.utf8))) as? [String: Any]
        return check(door: whole(json?[DoorContract.contractField]) ?? 0, doorOldest: whole(json?[DoorContract.oldestField]) ?? 0,
                     app: app, oldestDoor: oldestDoor)
    }

    public static func check(door: Int, doorOldest: Int, app: Int = DoorContract.contract, oldestDoor: Int = DoorContract.oldestDoor) -> Compatibility {
        if app < doorOldest { return .appTooOld }
        if door < oldestDoor { return .doorTooOld }
        return .compatible
    }

    private static func whole(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let int = number.intValue
        return Double(int) == number.doubleValue && int >= 0 ? int : nil
    }
}
