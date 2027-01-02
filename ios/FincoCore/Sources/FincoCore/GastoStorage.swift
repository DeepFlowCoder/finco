import Foundation

public enum GastoStorageError: Error, Equatable {
    /// What is kept is there but cannot be read now (a locked iPhone, a damaged file): it is never replaced by an empty
    /// value, because writing over it would lose the expenses that wait.
    case unreadable
    case cannotSave
}

/// Where the queue is kept between launches.
public protocol GastoQueueStorage {
    func load() throws -> GastoQueue
    func save(_ queue: GastoQueue) throws
}

/// Where the keys are kept: the app's is the Keychain, readable after the first unlock of this iPhone.
public protocol GastoKeyStorage {
    func load() throws -> GastoKeyring
    func save(_ ring: GastoKeyring) throws
}

/// The queue as one file: excluded from backup, protected until the first unlock after the iPhone starts (so Siri can keep a line while it is locked), replaced whole on every save.
public struct GastoQueueFile: GastoQueueStorage {
    public let url: URL

    public init(url: URL) {
        self.url = url
    }

    /// `Application Support/gasto-pendiente.json`, which iOS never backs up by itself once the file is marked.
    public static var standard: GastoQueueFile {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return GastoQueueFile(url: base.appendingPathComponent("gasto-pendiente.json"))
    }

    public func load() throws -> GastoQueue {
        let data: Data
        do { data = try Data(contentsOf: url) } catch {
            if (error as? CocoaError)?.code == .fileReadNoSuchFile || (error as NSError).code == NSFileNoSuchFileError { return GastoQueue() }
            throw GastoStorageError.unreadable
        }
        guard let queue = GastoQueue.decode(data) else { throw GastoStorageError.unreadable }
        return queue
    }

    public func save(_ queue: GastoQueue) throws {
        do {
            let folder = url.deletingLastPathComponent()
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            #if canImport(Darwin)
            try queue.encoded().write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            #else
            try queue.encoded().write(to: url, options: [.atomic])
            #endif
            // Replacing the file drops the mark, so it is put again after every write.
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            var file = url
            try file.setResourceValues(values)
        } catch {
            throw GastoStorageError.cannotSave
        }
    }
}
