import Foundation

/// What a «Gasto» pairing opens: the door and the one-use code for `POST /atajo/emparejar`.
public struct GastoPairTarget: Equatable {
    public let door: GastoDoor
    /// The code as the link carried it; the door compares it as it draws it.
    public let code: String

    public var body: Data {
        // Encoding one string cannot fail.
        try! JSONSerialization.data(withJSONObject: [GastoContract.codeField: code])
    }
}

/// What the door answered to the pairing.
public enum GastoPairAnswer: Equatable {
    /// `llave` opens only `POST /anotar/linea`.
    case paired(key: String)
    /// The person only reads: the owner can allow it in «Aparatos».
    case readOnly
    /// The door refused the code; `reason` is its own word, such as `sin-ventana`.
    case refused(reason: String)
    /// Any other answer, including one that does not have the documented shape: nothing was kept.
    case unusable
    /// The door did not answer: the code may still be good.
    case noAnswer
}

public enum GastoPairing {
    /// The «Aparatos» QR for the «Gasto» key, and the link the phone page gives: `http://<mac>.ts.net:<port>/atajo/emparejar?codigo=<code>`.
    public static func parseLink(_ text: String) throws -> GastoPairTarget {
        guard let parts = URLComponents(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
              parts.scheme?.lowercased() == DoorContract.scheme, parts.path == GastoContract.pairPath,
              let port = parts.port, parts.user == nil, parts.password == nil, parts.fragment == nil,
              let host = parts.host, let items = parts.queryItems, items.count == 1,
              items[0].name == GastoContract.codeField, let code = items[0].value,
              let door = try? GastoDoor.valid(host: host, port: port), isCode(code)
        else { throw PairingError.notFincoCode }
        return GastoPairTarget(door: door, code: code)
    }

    /// The link of the phone page's «Conectar el atajo «Gasto»» button, which the app takes instead of opening Shortcuts:
    /// `shortcuts://run-shortcut?name=Gasto%20emparejar&input=text&text=<pairing link>`. Only a link of the paired door
    /// counts, so a page never makes the app pair with another Mac.
    public static func target(ofTapped url: URL, pairedDoor: Door) -> GastoPairTarget? {
        guard url.scheme?.lowercased() == GastoContract.shortcutScheme, url.host?.lowercased() == GastoContract.shortcutHost,
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              items.first(where: { $0.name == GastoContract.shortcutNameField })?.value == GastoContract.shortcutName,
              let text = items.first(where: { $0.name == GastoContract.shortcutTextField })?.value,
              let target = try? parseLink(text), target.door.host == pairedDoor.host
        else { return nil }
        return target
    }

    /// A code typed with the Mac's address, with or without `:port` (the first household's 8094 when none).
    public static func typed(code: String, address: String) throws -> GastoPairTarget {
        let normalized = try Pairing.normalizeCode(code)
        var text = address.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.contains("://") { text = "\(DoorContract.scheme)://\(text)" }
        guard let parts = URLComponents(string: text), parts.scheme?.lowercased() == DoorContract.scheme,
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              parts.path.isEmpty || parts.path == "/", let host = parts.host
        else { throw PairingError.invalidAddress }
        return GastoPairTarget(door: try GastoDoor.valid(host: host, port: parts.port ?? GastoContract.firstDoorPort), code: normalized)
    }

    /// The code's shape as the door draws it, whatever the case: the phone page's link carries it in lower case.
    static func isCode(_ text: String) -> Bool {
        let code = text.uppercased()
        return code.count == DoorContract.codeLength && code.allSatisfy { DoorContract.codeAlphabet.contains($0) }
    }

    /// `200 {"estado":"emparejado","llave":"…","ruta":"/anotar/linea","vence":"…"}`; a `403` carries `{"estado":"negado","motivo":"…"}`.
    public static func answer(status: Int, body: Data) -> GastoPairAnswer {
        guard let json = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] else { return .unusable }
        if status == 200 {
            guard json["estado"] as? String == GastoContract.pairedState, let key = json[GastoContract.keyField] as? String,
                  json[GastoContract.routeField] as? String == GastoContract.linePath, isBearerToken(key)
            else { return .unusable }
            return .paired(key: key)
        }
        guard status == 403, let reason = json["motivo"] as? String else { return .unusable }
        return reason == GastoContract.readOnlyReason ? .readOnly : .refused(reason: reason)
    }

    /// A key goes into a header: the door only issues 20 to 64 letters, digits, `_` and `-` (`LLAVE_EN_CABECERA`,
    /// hogar-receptor.mjs), and the app keeps nothing else.
    static func isBearerToken(_ key: String) -> Bool {
        (20...64).contains(key.count) && key.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }
    }
}
