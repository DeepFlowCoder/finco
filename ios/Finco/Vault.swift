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

/// The pairing: the paired Mac and its session cookie, the one credential, kept as one value. It opens with Face ID as
/// enrolled now or with the device passcode, and on this iPhone only: no backup and no other device reads it. After a
/// new Face ID enrolment Face ID no longer opens it; Apple does not say whether the passcode still does. An item that
/// no longer opens leaves the session at the Mac live until «Aparatos» revokes it or it expires unused.
enum Vault {
    private static let base: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "io.github.deepflowcoder.finco.puerta",
        kSecAttrAccount as String: "pairing",
    ]

    /// Whether this iPhone can keep a pairing at all: Face ID and the item both need a device passcode. Asked before the
    /// door spends a code, so a pairing that could not be kept never opens a session there.
    static func canProtect() -> Bool {
        LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
    }

    /// Whether a pairing is kept, without asking Face ID: only the item's attributes are read, never its value.
    static func exists() -> Bool {
        let status = attributes().status
        return status == errSecSuccess || status == errSecInteractionNotAllowed
    }

    /// The item's attributes, read without asking anyone, and the access control it was saved with when they give it.
    private static func attributes() -> (status: OSStatus, access: SecAccessControl?) {
        let context = LAContext()
        context.interactionNotAllowed = true
        var query = base
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        query[kSecUseAuthenticationContext as String] = context
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        guard let kept = (out as? [String: Any])?[kSecAttrAccessControl as String],
              CFGetTypeID(kept as CFTypeRef) == SecAccessControlGetTypeID() else { return (status, nil) }
        return (status, (kept as! SecAccessControl))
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
        guard clear() else { throw VaultError.notCleared }
        var item = base
        item[kSecValueData as String] = pairing.encoded()
        item[kSecAttrAccessControl as String] = access
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw VaultError.status(status) }
    }

    /// Asks Face ID (or the passcode) for the kept pairing. The system's prompt starts before this call returns, so a
    /// caller that read the privacy cover in the same turn knows the cover was down when the prompt went up. The answer
    /// and then the item, read off the main thread with the context that answer opened, come back in the task returned.
    /// A pairing that is not kept asks nothing.
    static func ask(reason: String) -> Task<Result<StoredPairing, Error>, Never> {
        let kept = attributes()
        guard kept.status != errSecItemNotFound else { return Task { .failure(VaultError.missing) } }
        // Attributes that need an answer first do not give the item's own control; the one every pairing is saved with
        // stands in for it, and the read below refuses an answer that does not open the item.
        guard let access = kept.access ?? requirement() else { return Task { .failure(VaultError.status(errSecParam)) } }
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
            return Result { try read(with: context) }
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
    private static func read(with context: LAContext) throws -> StoredPairing {
        // A context not yet opened for the item would otherwise ask again here, a prompt the cover and the app's count of
        // its Face ID requests never saw; instead the read fails, and the lock screen offers to ask again.
        context.interactionNotAllowed = true
        var query = base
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
            guard let data = out as? Data, let pairing = StoredPairing.decode(data) else { throw VaultError.missing }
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

    /// True once no pairing is kept, whether one was there or not; false when the Keychain refused and kept it.
    static func clear() -> Bool {
        let status = SecItemDelete(base as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}
