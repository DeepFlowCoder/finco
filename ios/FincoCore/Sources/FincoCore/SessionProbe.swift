import Foundation

/// What the door's answer to the session check means for the app.
public enum ProbeResult: Equatable {
    /// The session lives: open the door's pages.
    case alive
    /// The session lives but the app and the door no longer understand each other: a native screen says who updates.
    case incompatible(Compatibility)
    /// The door refused the session for a reason only pairing again mends, such as a revocation in «Aparatos» or
    /// expiry: show «Empareja este iPhone otra vez».
    case pairAgain(reason: String)
    /// The Mac does not answer: show «Tu Mac no contesta».
    case outage
    /// Any other answer: open the door's page and let its own words say what happened.
    case door(status: Int)
}

extension ProbeResult {
    /// The door answered a live session, whether or not this app can read its pages.
    public var opensDoor: Bool {
        switch self {
        case .alive, .incompatible: return true
        default: return false
        }
    }
}

public enum SessionProbe {
    /// `status` and `body` are the door's answer to `GET` of the probe path with the session cookie.
    public static func classify(status: Int, body: String) -> ProbeResult {
        if status == 200 {
            let fit = Compatibility.check(manifest: body)
            return fit == .compatible ? .alive : .incompatible(fit)
        }
        if MacOutage.isOutage(status: status) { return .outage }
        if status == DoorContract.deniedStatus, let reason = deniedReason(in: body), DoorContract.pairAgain.contains(reason) {
            return .pairAgain(reason: reason)
        }
        return .door(status: status)
    }

    /// Whether the door's answer to the app's own «Salir» says the session is closed: `status` and `location` are its
    /// answer to `POST` of the sign-out path, its redirect never followed. Only the door's redirect to its entry page
    /// says so; any other answer, or none, says nothing: the session may be closed or still open.
    public static func signedOut(status: Int, location: String?, door: Door) -> Bool {
        guard status == DoorContract.signOutStatus, let location,
              let url = URL(string: location, relativeTo: door.home)?.absoluteURL else { return false }
        return door.isEntry(url)
    }

    /// The reason word in the door's denial sentence, `No se pudo entrar (<reason>).`
    public static func deniedReason(in body: String) -> String? {
        guard let start = body.range(of: DoorContract.deniedPrefix),
              let end = body[start.upperBound...].firstIndex(of: ")") else { return nil }
        let reason = String(body[start.upperBound..<end])
        return reason.range(of: "^[a-z]+(-[a-z]+)*$", options: .regularExpression) == nil ? nil : reason
    }
}
