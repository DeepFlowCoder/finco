import FincoCore
import Foundation
import Security

/// The «Gasto» keys: one Keychain item, with no biometry and no passcode check, readable after this iPhone's first
/// unlock since it started and on this iPhone only, so Siri can note an expense while the iPhone is locked. The key opens
/// only `POST /anotar/linea`; the session key of «Tus tarjetas» stays behind Face ID in `Vault`.
struct GastoVault: GastoKeyStorage {
    private static let base: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "io.github.deepflowcoder.finco.gasto",
        kSecAttrAccount as String: "keys",
    ]

    func load() throws -> GastoKeyring {
        var query = Self.base
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        switch SecItemCopyMatching(query as CFDictionary, &out) {
        case errSecSuccess:
            // An item that cannot be read is never replaced by an empty one: the keys it holds are the only ones.
            guard let data = out as? Data, let ring = GastoKeyring.decode(data) else { throw GastoStorageError.unreadable }
            return ring
        case errSecItemNotFound:
            return GastoKeyring()
        default:
            throw GastoStorageError.unreadable
        }
    }

    func save(_ ring: GastoKeyring) throws {
        let data = ring.encoded()
        let update = SecItemUpdate(Self.base as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if update == errSecSuccess { return }
        guard update == errSecItemNotFound else { throw GastoStorageError.cannotSave }
        var item = Self.base
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw GastoStorageError.cannotSave }
    }

    /// The test build's own start, with no key kept.
    func clear() {
        SecItemDelete(Self.base as CFDictionary)
    }
}

/// The one queue, keys and transport the screen and Siri share.
enum Gasto {
    static let center: GastoCenter = {
        #if DEBUG
        if TestMode.resetsGasto {
            GastoVault().clear()
            try? FileManager.default.removeItem(at: GastoQueueFile.standard.url)
        }
        #endif
        return GastoCenter(queue: GastoQueueFile.standard, keys: GastoVault(), transport: GastoURLSessionTransport())
    }()
}
