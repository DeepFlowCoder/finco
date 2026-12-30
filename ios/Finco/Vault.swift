import FincoCore
import Foundation
import LocalAuthentication
import Security

enum VaultError: Error {
    case status(OSStatus)
    case cancelled
    case missing
}

/// The door's session cookie, the one credential of this pairing. It sits behind Face ID, with the device passcode as
/// the fallback, and on this iPhone only: no backup and no other device reads it. A new Face ID enrolment ends it.
struct Vault {
    private static let service = "io.github.deepflowcoder.finco.puerta"

    private var base: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: Self.service,
         kSecAttrAccount as String: DoorContract.cookie]
    }

    func save(_ value: String) throws {
        var error: Unmanaged<CFError>?
        // The simulator has no passcode, and an item that requires one cannot be stored there.
        let protection = TestMode.on ? kSecAttrAccessibleWhenUnlockedThisDeviceOnly : kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
        guard let access = SecAccessControlCreateWithFlags(nil, protection, [.biometryCurrentSet, .or, .devicePasscode], &error) else {
            throw VaultError.status(errSecParam)
        }
        SecItemDelete(base as CFDictionary)
        var item = base
        item[kSecValueData as String] = Data(value.utf8)
        item[kSecAttrAccessControl as String] = access
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw VaultError.status(status) }
    }

    /// The system asks Face ID (or the passcode) here, and the call waits for the answer: never on the main thread.
    func load(reason: String) throws -> String {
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
            guard let data = out as? Data, let value = String(data: data, encoding: .utf8), !value.isEmpty else {
                throw VaultError.missing
            }
            return value
        case errSecItemNotFound: throw VaultError.missing
        case errSecUserCanceled, errSecAuthFailed: throw VaultError.cancelled
        default: throw VaultError.status(status)
        }
    }

    func clear() {
        SecItemDelete(base as CFDictionary)
    }
}
