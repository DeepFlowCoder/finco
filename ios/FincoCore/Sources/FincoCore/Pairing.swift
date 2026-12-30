import Foundation

public enum PairingError: Error, Equatable {
    /// The scanned text is not an «Aparatos» QR for a browser.
    case notFincoCode
    /// The typed address is not a Mac's tailnet name the door answers on.
    case invalidAddress
    /// The code does not have the door's length or uses characters the door never draws.
    case invalidCode
}

/// What pairing opens: the door and the code for its entry page.
public struct PairingTarget: Equatable {
    public let door: Door
    public let code: String

    public var entry: URL { door.entry(code: code) }
}

public enum Pairing {
    /// The «Aparatos» QR holds `http://<mac>.<tailnet>.ts.net:8094/entrar?codigo=<code>`. Anything else is not it.
    public static func parseQR(_ payload: String) throws -> PairingTarget {
        guard let parts = URLComponents(string: payload.trimmingCharacters(in: .whitespacesAndNewlines)),
              parts.scheme?.lowercased() == DoorContract.scheme, parts.path == DoorContract.entryPath,
              parts.port == DoorContract.port, parts.user == nil, parts.password == nil, parts.fragment == nil,
              let host = parts.host, let items = parts.queryItems, items.count == 1,
              items[0].name == DoorContract.codeField, let code = items[0].value
        else { throw PairingError.notFincoCode }
        guard let door = try? validDoor(host) else { throw PairingError.notFincoCode }
        guard let normalized = try? normalizeCode(code) else { throw PairingError.notFincoCode }
        return PairingTarget(door: door, code: normalized)
    }

    /// The typed code and the Mac's address. The address may be the bare name, the name with `:8094`, or the entry
    /// address «Aparatos» writes under the QR (`http://<name>:8094/entrar`).
    public static func typed(code: String, address: String) throws -> PairingTarget {
        let normalized = try normalizeCode(code)
        return PairingTarget(door: try door(fromAddress: address), code: normalized)
    }

    /// The code as the door compares it: spaces and dashes dropped, upper case. A character outside the door's alphabet
    /// is refused here, because the door would count it as one of the window's three wrong codes.
    public static func normalizeCode(_ typed: String) throws -> String {
        let code = typed.filter { $0 != " " && $0 != "-" }.uppercased()
        guard code.count == DoorContract.codeLength, code.allSatisfy({ DoorContract.codeAlphabet.contains($0) }) else {
            throw PairingError.invalidCode
        }
        return code
    }

    public static func door(fromAddress text: String) throws -> Door {
        var address = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !address.contains("://") { address = "\(DoorContract.scheme)://\(address)" }
        guard let parts = URLComponents(string: address),
              parts.scheme?.lowercased() == DoorContract.scheme,
              parts.port == nil || parts.port == DoorContract.port,
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              ["", "/", DoorContract.entryPath].contains(parts.path),
              let host = parts.host
        else { throw PairingError.invalidAddress }
        return try validDoor(host)
    }

    /// The Mac's full tailnet name: the machine in front of the tailnet's name in `ts.net`, the only names the app may
    /// reach over http (its App Transport Security exception).
    public static func validDoor(_ text: String) throws -> Door {
        let host = text.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
        let label = "[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?"
        guard host.count <= 253, host.range(of: "^\(label)(\\.\(label))+$", options: .regularExpression) != nil else {
            throw PairingError.invalidAddress
        }
        let labels = host.split(separator: ".")
        guard labels.count >= 4, labels.suffix(2) == ["ts", "net"] else { throw PairingError.invalidAddress }
        return Door(host: host)
    }
}
