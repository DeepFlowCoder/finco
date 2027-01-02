import FincoCore
import Foundation
import LocalAuthentication
import Security

enum VaultError: Error {
    case status(OSStatus)
    case cancelled
    case missing
    /// The item already kept could not be removed, so a new one has no place.
    case notCleared
}

/// The pairings: one Keychain item per household, each holding that household's door and its session cookie as one value,
/// and carrying the household's name as its label. An item opens with Face ID as enrolled now or with the device passcode, and on this iPhone only: no backup
/// and no other device reads it. After a new Face ID enrolment Face ID no longer opens it; Apple does not say whether the
/// passcode still does. An item that no longer opens leaves the session at the Mac live until «Aparatos» revokes it or it
/// expires unused. The item's account is its door's id, so pairing one household never touches another's item.
enum Vault {
    private static let service = "io.github.deepflowcoder.finco.puerta"
    private static let prefix = "pairing:"

    private static func base(_ id: String? = nil) -> [String: Any] {
        var query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
        if let id { query[kSecAttrAccount as String] = prefix + id }
        return query
    }

    /// What the Keychain says about a kept item without asking anyone: its door's id, the household's name the item
    /// carries as its label, and the access control it was saved with when the attributes give it.
    struct Kept {
        let id: String
        let name: String?
        let access: SecAccessControl?
    }

    /// Whether this iPhone can keep a pairing at all: Face ID and the item both need a device passcode. Asked before the
    /// door spends a code, so a pairing that could not be kept never opens a session there.
    static func canProtect() -> Bool {
        LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
    }

    /// Whether a pairing is kept, without asking Face ID: only the items' attributes are read, never their values.
    static func exists() -> Bool {
        let now = kept()
        return now.status == errSecInteractionNotAllowed || !now.items.isEmpty
    }

    /// The items' attributes, read without asking anyone: only those this app wrote as a household's pairing.
    static func kept() -> (status: OSStatus, items: [Kept]) {
        let context = LAContext()
        context.interactionNotAllowed = true
        var query = base()
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitAll
        query[kSecUseAuthenticationContext as String] = context
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        let rows = (out as? [[String: Any]]) ?? (out as? [String: Any]).map { [$0] } ?? []
        let items = rows.compactMap { row -> Kept? in
            guard let account = row[kSecAttrAccount as String] as? String, account.hasPrefix(prefix) else { return nil }
            var access: SecAccessControl?
            if let control = row[kSecAttrAccessControl as String], CFGetTypeID(control as CFTypeRef) == SecAccessControlGetTypeID() {
                access = (control as! SecAccessControl)
            }
            return Kept(id: String(account.dropFirst(prefix.count)), name: row[kSecAttrLabel as String] as? String, access: access)
        }
        return (status, items)
    }

    /// The pairings this iPhone keeps, as the switcher lists them: read from the items' attributes, so no Face ID. An
    /// item whose id is not a door of finco's is not listed; one whose name the door never said carries the row's name («finco», «finco 2») the item was saved with.
    static func households() -> [Household] {
        kept().items.compactMap { item in
            guard let at = item.id.lastIndex(of: ":"), let port = Int(item.id[item.id.index(after: at)...]),
                  let door = try? Pairing.validDoor(String(item.id[..<at]), port: port), door.id == item.id else { return nil }
            return Household(door: door, name: item.name.flatMap(Household.validName) ?? door.host)
        }
    }

    /// What opens the item: Face ID as enrolled now, or the passcode. Saving sets it, and asking evaluates it when the
    /// item's attributes do not give the control it was saved with.
    private static func requirement() -> SecAccessControl? {
        // The simulator has no passcode, and an item that requires one cannot be stored there.
        let protection = TestMode.on ? kSecAttrAccessibleWhenUnlockedThisDeviceOnly : kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
        return SecAccessControlCreateWithFlags(nil, protection, [.biometryCurrentSet, .or, .devicePasscode], nil)
    }

    static func save(_ pairing: StoredPairing) throws {
        if TestMode.keychainRefuses { throw VaultError.status(errSecNotAvailable) }
        guard let access = requirement() else { throw VaultError.status(errSecParam) }
        guard clear(pairing.door.id) else { throw VaultError.notCleared }
        var item = base(pairing.door.id)
        item[kSecAttrLabel as String] = Household.fallbackName(for: pairing.door)
        item[kSecValueData as String] = pairing.encoded()
        item[kSecAttrAccessControl as String] = access
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw VaultError.status(status) }
        // The one item of the first version of this app, which named no door: it cannot be read as a household's.
        _ = SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                       kSecAttrAccount as String: "pairing"] as CFDictionary)
    }

    /// The household's name as its door says it now, kept on its item so the switcher shows it. Best effort: the item's
    /// own value is not touched, and a refusal leaves the name the item had. The Keychain's answer is returned so the test
    /// build can show whether the name took.
    @discardableResult
    static func rename(_ id: String, to name: String) -> OSStatus {
        let context = LAContext()
        context.interactionNotAllowed = true
        var query = base(id)
        query[kSecUseAuthenticationContext as String] = context
        return SecItemUpdate(query as CFDictionary, [kSecAttrLabel as String: name] as CFDictionary)
    }

    /// Asks Face ID (or the passcode) for the kept pairing. The system's prompt starts before this call returns, so a
    /// caller that read the privacy cover in the same turn knows the cover was down when the prompt went up. The answer
    /// and then the item, read off the main thread with the context that answer opened, come back in the task returned.
    /// A pairing that is not kept asks nothing.
    static func ask(_ id: String, reason: String) -> Task<Result<StoredPairing, Error>, Never> {
        let now = kept()
        guard let item = now.items.first(where: { $0.id == id }) else {
            // An item the attributes could not show without asking is still asked for by its id.
            guard now.status == errSecInteractionNotAllowed else { return Task { .failure(VaultError.missing) } }
            return ask(id, access: nil, reason: reason)
        }
        return ask(id, access: item.access, reason: reason)
    }

    private static func ask(_ id: String, access given: SecAccessControl?, reason: String) -> Task<Result<StoredPairing, Error>, Never> {
        // Attributes that need an answer first do not give the item's own control; the one every pairing is saved with
        // stands in for it, and the read below refuses an answer that does not open the item.
        guard let access = given ?? requirement() else { return Task { .failure(VaultError.status(errSecParam)) } }
        let context = LAContext()
        context.localizedReason = reason
        // The reply may come before the task below starts reading it; the stream keeps it until then.
        let (answers, answer) = AsyncStream.makeStream(of: (Bool, Int).self)
        evaluate(access, with: context, reason: reason) { granted, error in
            answer.yield((granted, (error as NSError?)?.code ?? 0))
            answer.finish()
        }
        return Task.detached { () -> Result<StoredPairing, Error> in
            var granted = false, code = 0
            for await reply in answers { (granted, code) = reply }
            TestMode.noteRead(granted ? "granted" : "refused:\(code)")
            guard granted else { return .failure(VaultError.cancelled) }
            return Result { try read(id, with: context) }
        }
    }

    /// Asks Face ID, or the passcode, for what opens the item, and replies once.
    private static func evaluate(_ access: SecAccessControl, with context: LAContext, reason: String,
                                 reply: @escaping @Sendable (Bool, Error?) -> Void) {
        #if targetEnvironment(simulator)
        // The Simulator refused every evaluateAccessControl at once in the CI journey, with no prompt, a call it is
        // reported not to support; evaluatePolicy asks its simulated Face ID, with the passcode fallback the item allows.
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason, reply: reply)
        #else
        context.evaluateAccessControl(access, operation: .useItem, localizedReason: reason, reply: reply)
        #endif
    }

    /// The kept value, with a context Face ID or the passcode already opened. The Keychain judges that answer against
    /// the requirement the item was saved with, and one that does not meet it opens nothing.
    private static func read(_ id: String, with context: LAContext) throws -> StoredPairing {
        // A context not yet opened for the item would otherwise ask again here, a prompt the cover and the app's count of
        // its Face ID requests never saw; instead the read fails, and the lock screen offers to ask again.
        context.interactionNotAllowed = true
        var query = base(id)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        query[kSecUseAuthenticationContext as String] = context
        let given = contextNote(query, opened: context)
        var out: CFTypeRef?
        let status: OSStatus
        if TestMode.refusesThisRead() {
            // In the CI journey the Simulator's Keychain returned this item to a context no answer had opened, so the
            // journey cannot get a refusal from it. The test build injects errSecInteractionNotAllowed instead, the
            // status for a query that would need interaction it may not show; the app takes it below like any refusal.
            status = errSecInteractionNotAllowed
            TestMode.noteRead("\(given):injected:\(status)")
        } else {
            status = SecItemCopyMatching(query as CFDictionary, &out)
            TestMode.noteRead("\(given):\(status)")
        }
        switch status {
        case errSecSuccess:
            // An item that holds another door's pairing than its account names is no pairing of this one.
            guard let data = out as? Data, let pairing = StoredPairing.decode(data), pairing.door.id == id else { throw VaultError.missing }
            return pairing
        case errSecItemNotFound: throw VaultError.missing
        case errSecUserCanceled, errSecAuthFailed: throw VaultError.cancelled
        default: throw VaultError.status(status)
        }
    }

    /// What the query itself hands the Keychain, for the test build's record: `no-interaction` when it carries the
    /// context `read` was handed, with interaction forbidden, `interaction` when that context may still ask,
    /// `other-context` for any other context and `no-context` for none. A permissive Keychain returns the item in
    /// every one of those cases, so only this reading tells them apart. Whether `read` was handed the context Face ID
    /// answered is not something it can see: `ask` passes the one it evaluated.
    private static func contextNote(_ query: [String: Any], opened: LAContext) -> String {
        guard let given = query[kSecUseAuthenticationContext as String] as? LAContext else { return "no-context" }
        guard given === opened else { return "other-context" }
        return given.interactionNotAllowed ? "no-interaction" : "interaction"
    }

    /// True once this household's pairing is not kept, whether it was there or not; false when the Keychain refused and
    /// kept it. Every other household's item stays.
    static func clear(_ id: String) -> Bool {
        let status = SecItemDelete(base(id) as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}
