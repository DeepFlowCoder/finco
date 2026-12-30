import FincoCore
import Foundation
import LocalAuthentication
import Security

enum VaultError: Error {
    case status(OSStatus)
    case cancelled
    case missing
}

/// The pairing: the paired Mac and its session cookie, the one credential, kept as one value. It sits behind Face ID,
/// with the device passcode as the fallback, and on this iPhone only: no backup and no other device reads it. A new
/// Face ID enrolment ends it.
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
        let context = LAContext()
        context.interactionNotAllowed = true
        var query = base
        query[kSecReturnAttributes as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        query[kSecUseAuthenticationContext as String] = context
        let status = SecItemCopyMatching(query as CFDictionary, nil)
        return status == errSecSuccess || status == errSecInteractionNotAllowed
    }

    static func save(_ pairing: StoredPairing) throws {
        var error: Unmanaged<CFError>?
        // The simulator has no passcode, and an item that requires one cannot be stored there.
        let protection = TestMode.on ? kSecAttrAccessibleWhenUnlockedThisDeviceOnly : kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
        guard let access = SecAccessControlCreateWithFlags(nil, protection, [.biometryCurrentSet, .or, .devicePasscode], &error) else {
            throw VaultError.status(errSecParam)
        }
        SecItemDelete(base as CFDictionary)
        var item = base
        item[kSecValueData as String] = pairing.encoded()
        item[kSecAttrAccessControl as String] = access
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw VaultError.status(status) }
    }

    /// The system asks Face ID (or the passcode) here, and the call waits for the answer: never on the main thread.
    static func load(reason: String) throws -> StoredPairing {
        let context = LAContext()
        context.localizedReason = reason
        var query = base
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        query[kSecUseAuthenticationContext as String] = context
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        switch status {
        case errSecSuccess:
            guard let data = out as? Data, let pairing = StoredPairing.decode(data) else { throw VaultError.missing }
            return pairing
        case errSecItemNotFound: throw VaultError.missing
        case errSecUserCanceled, errSecAuthFailed: throw VaultError.cancelled
        default: throw VaultError.status(status)
        }
    }

    static func clear() {
        SecItemDelete(base as CFDictionary)
    }
}
