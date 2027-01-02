import Foundation

public enum GastoNote: Equatable {
    /// The text is not one the door would take; nothing was queued.
    case invalidText(GastoTextError)
    /// No key was ever paired for that door; nothing was queued.
    case unknownDoor
    /// The queue or the keys could not be read or written now, such as on a locked iPhone; nothing was lost or sent.
    case cannotKeep
    /// The line waits in the queue (after this call, `waiting` lines wait for the door) and `report` is what sending did.
    case queued(GastoFlushReport, waiting: Int)
}

public struct GastoPairResult: Equatable {
    public let answer: GastoPairAnswer
    /// The key reached the keys. False when the door paired but the keys could not be written.
    public let kept: Bool
    /// What sending the lines that waited for this door did once it was paired.
    public let flush: GastoFlushReport?
    /// The household's name for the screen's «Listo»: as its door's manifest last said it in the app, else «Hogar N».
    public let household: String
}

public struct GastoHome: Equatable, Identifiable {
    public let door: GastoDoor
    /// A key that the door did not refuse.
    public let live: Bool
    public let waiting: Int
    /// The household's name as its door's manifest last said it in the app, else the door's «Hogar N».
    public let name: String
    public var id: String { door.id }
}

/// Everything the screen and Siri do with the queue and the keys, one at a time: two notes at once would each read the
/// queue before the other saved it.
public actor GastoCenter {
    private let queueStorage: GastoQueueStorage
    private let keyStorage: GastoKeyStorage
    private let transport: GastoTransport
    private let now: @Sendable () -> Date
    private var locked = false
    private var turns: [CheckedContinuation<Void, Never>] = []

    public init(queue: GastoQueueStorage, keys: GastoKeyStorage, transport: GastoTransport, now: @escaping @Sendable () -> Date = { Date() }) {
        self.queueStorage = queue
        self.keyStorage = keys
        self.transport = transport
        self.now = now
    }

    private func acquire() async {
        if locked { await withCheckedContinuation { turns.append($0) } } else { locked = true }
    }

    private func release() {
        if turns.isEmpty { locked = false } else { turns.removeFirst().resume() }
    }

    /// The households paired or with lines waiting, and how many lines wait in all.
    public func homes() async -> (homes: [GastoHome], waiting: Int)? {
        await acquire()
        defer { release() }
        guard let queue = try? queueStorage.load(), let ring = try? keyStorage.load() else { return nil }
        let doors = Set(ring.doors + queue.lines.map(\.door)).sorted { ($0.port, $0.host) < ($1.port, $1.host) }
        return (doors.map { GastoHome(door: $0, live: ring.key(for: $0) != nil && !ring.isStale($0), waiting: queue.count(for: $0),
                                      name: ring.name(of: $0) ?? $0.fallbackName) }, queue.count)
    }

    /// Keeps `name` as `door`'s household name, as its manifest said it when the app opened the household, whether or not
    /// a key was paired for it. True when the kept name changed. Keys that cannot be read now are never written over, so
    /// the name then waits for the next opening.
    public func named(_ name: String, for door: GastoDoor) async -> Bool {
        await acquire()
        defer { release() }
        guard var ring = try? keyStorage.load(), ring.setName(name, for: door) else { return false }
        return (try? keyStorage.save(ring)) != nil
    }

    /// Notes `text` in `door`'s household: each line is put in the queue first, and then the door's lines are sent.
    public func note(_ text: String, in door: GastoDoor) async -> GastoNote {
        await acquire()
        defer { release() }
        var ring: GastoKeyring
        var queue: GastoQueue
        do { ring = try keyStorage.load(); queue = try queueStorage.load() } catch { return .cannotKeep }
        guard ring.key(for: door) != nil else { return .unknownDoor }
        let lines: [GastoLine]
        do { lines = try GastoLine.make(text: text, door: door, household: ring.name(of: door), now: now()) } catch {
            return .invalidText(error as? GastoTextError ?? .invalid)
        }
        queue.add(lines)
        do { try queueStorage.save(queue) } catch { return .cannotKeep }
        let report = await send(&queue, door: door, ring: &ring)
        return .queued(report, waiting: queue.count(for: door))
    }

    /// Sends what waits for one door, or for every door with a live key.
    public func resend(_ door: GastoDoor? = nil) async -> [GastoDoor: GastoFlushReport]? {
        await acquire()
        defer { release() }
        guard var ring = try? keyStorage.load(), var queue = try? queueStorage.load() else { return nil }
        var reports: [GastoDoor: GastoFlushReport] = [:]
        for one in door.map({ [$0] }) ?? ring.liveDoors where queue.count(for: one) > 0 {
            reports[one] = await send(&queue, door: one, ring: &ring)
        }
        return reports
    }

    /// Redeems a pairing code and, once paired, sends what waited for that door.
    public func pair(_ target: GastoPairTarget) async -> GastoPairResult {
        await acquire()
        defer { release() }
        let answer = await GastoSync.pair(target, transport: transport)
        let unnamed = target.door.fallbackName
        guard case .paired(let key) = answer else { return GastoPairResult(answer: answer, kept: false, flush: nil, household: unnamed) }
        guard var ring = try? keyStorage.load() else { return GastoPairResult(answer: answer, kept: false, flush: nil, household: unnamed) }
        ring.set(key: key, for: target.door)
        let household = ring.name(of: target.door) ?? unnamed
        do { try keyStorage.save(ring) } catch { return GastoPairResult(answer: answer, kept: false, flush: nil, household: household) }
        guard var queue = try? queueStorage.load() else { return GastoPairResult(answer: answer, kept: true, flush: nil, household: household) }
        let report = queue.count(for: target.door) > 0 ? await send(&queue, door: target.door, ring: &ring) : nil
        return GastoPairResult(answer: answer, kept: true, flush: report, household: household)
    }

    /// Sends `door`'s lines with its own key, and flags the key when the door says this iPhone is no longer paired.
    private func send(_ queue: inout GastoQueue, door: GastoDoor, ring: inout GastoKeyring) async -> GastoFlushReport {
        guard let key = ring.key(for: door), !ring.isStale(door) else {
            return GastoFlushReport(settled: [], end: .notPaired(reason: "sin-sesion"))
        }
        let storage = queueStorage
        let report = await GastoSync.flush(&queue, door: door, key: key, transport: transport) { try storage.save($0) }
        if case .notPaired = report.end {
            ring.markStale(door)
            try? keyStorage.save(ring)
        }
        return report
    }
}
