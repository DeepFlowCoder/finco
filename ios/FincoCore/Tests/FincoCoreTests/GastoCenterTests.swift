import XCTest
@testable import FincoCore

/// The screen's and Siri's one way in: the queue is written before anything is sent, a line stays with its own door, and a
/// refused key or an unreadable queue loses nothing.
final class GastoCenterTests: XCTestCase {
    let first = try! GastoDoor.valid(host: "maquina.tail0000.ts.net", port: 8094)
    let second = try! GastoDoor.valid(host: "maquina.tail0000.ts.net", port: 8194)

    final class Memory: GastoQueueStorage, GastoKeyStorage {
        var queue = GastoQueue()
        var ring = GastoKeyring()
        var unreadable = false
        var keysUnreadable = false
        var saves = 0
        var keySaves = 0
        func load() throws -> GastoQueue { if unreadable { throw GastoStorageError.unreadable }; return queue }
        func save(_ queue: GastoQueue) throws { saves += 1; self.queue = queue }
        func load() throws -> GastoKeyring { if keysUnreadable { throw GastoStorageError.unreadable }; return ring }
        func save(_ ring: GastoKeyring) throws { keySaves += 1; self.ring = ring }
    }

    final class Doors: GastoTransport {
        var script: (GastoDoor, String, String?, [String]) -> GastoTransportAnswer
        var posts: [(door: GastoDoor, path: String, key: String?, ids: [String])] = []
        var queueAtPost: [Int] = []
        /// A door that takes a moment to answer, so a second note can start while the first waits for it.
        var slow = false
        let memory: Memory
        init(_ memory: Memory, _ script: @escaping (GastoDoor, String, String?, [String]) -> GastoTransportAnswer) {
            self.memory = memory
            self.script = script
        }
        func post(to door: GastoDoor, path: String, key: String?, body: Data) async -> GastoTransportAnswer {
            let ids = (((try? JSONSerialization.jsonObject(with: body)) as? [String: Any])?["lineas"] as? [[String: Any]] ?? []).compactMap { $0["id"] as? String }
            posts.append((door, path, key, ids))
            queueAtPost.append(memory.queue.count)
            if slow { try? await Task.sleep(nanoseconds: 100_000_000) }
            return script(door, path, key, ids)
        }
    }

    func settle(_ state: String) -> (GastoDoor, String, String?, [String]) -> GastoTransportAnswer {
        { _, _, _, ids in
            let rows = ids.map { "{\"id\":\"\($0)\",\"estado\":\"\(state)\"}" }.joined(separator: ",")
            return .answered(status: 200, body: Data("{\"resultados\":[\(rows)]}".utf8))
        }
    }

    func center(_ memory: Memory, _ script: @escaping (GastoDoor, String, String?, [String]) -> GastoTransportAnswer) -> (GastoCenter, Doors) {
        let doors = Doors(memory, script)
        return (GastoCenter(queue: memory, keys: memory, transport: doors), doors)
    }

    func testTheLineIsInTheQueueBeforeItIsSentAndLeavesOnceNoted() async {
        let memory = Memory()
        memory.ring.set(key: "llave-uno", for: first)
        let (center, doors) = center(memory, settle("anotado"))
        let result = await center.note("230 tacos amex", in: first)
        guard case .queued(let report, let waiting) = result else { return XCTFail("\(result)") }
        XCTAssertEqual(doors.queueAtPost, [1], "the line waited in the queue when the door received it")
        XCTAssertEqual(report.settled.map(\.word), [.noted])
        XCTAssertEqual(waiting, 0)
        XCTAssertEqual(memory.queue.count, 0)
    }

    func testAMacThatDoesNotAnswerKeepsTheLineForTheNextSend() async {
        let memory = Memory()
        memory.ring.set(key: "llave-uno", for: first)
        var answering = false
        let (center, doors) = center(memory) { door, path, key, ids in
            answering ? self.settle("por-revisar")(door, path, key, ids) : .none
        }
        guard case .queued(let report, let waiting) = await center.note("230 tacos amex", in: first) else { return XCTFail() }
        XCTAssertEqual(report.end, .noAnswer)
        XCTAssertEqual(waiting, 1)
        answering = true
        let sent = await center.resend()
        XCTAssertEqual(sent?[first]?.settled.map(\.word), [.review])
        XCTAssertEqual(doors.posts.count, 2)
        XCTAssertEqual(doors.posts[0].ids, doors.posts[1].ids, "the same id goes again")
        XCTAssertEqual(memory.queue.count, 0)
    }

    func testARefusedKeyKeepsTheQueueAndStopsOfferingThatHousehold() async {
        let memory = Memory()
        memory.ring.set(key: "vieja", for: first)
        let (center, doors) = center(memory) { _, _, _, _ in
            .answered(status: 403, body: Data("{\"estado\":\"negado\",\"motivo\":\"sesion-revocada\"}".utf8))
        }
        guard case .queued(let report, let waiting) = await center.note("230 tacos amex", in: first) else { return XCTFail() }
        XCTAssertEqual(report.end, .notPaired(reason: "sesion-revocada"))
        XCTAssertEqual(waiting, 1)
        XCTAssertTrue(memory.ring.isStale(first))
        // The next note asks nothing of the door with the refused key: it waits, and says so.
        guard case .queued(let again, let two) = await center.note("17 té amex", in: first) else { return XCTFail() }
        XCTAssertEqual(again.end, .notPaired(reason: "sin-sesion"))
        XCTAssertEqual([two, doors.posts.count], [2, 1])
        let homes = await center.homes()
        XCTAssertEqual(homes?.homes.map(\.live), [false])
        XCTAssertEqual(homes?.waiting, 2)
    }

    func testPairingAgainSendsWhatWaitedAndOnlyToThatDoor() async {
        let memory = Memory()
        memory.ring.set(key: "vieja", for: first)
        memory.ring.markStale(first)
        memory.ring.set(key: "otra-casa", for: second)
        memory.queue.add(try! GastoLine.make(text: "230 tacos amex", door: first, now: Date()))
        memory.queue.add(try! GastoLine.make(text: "9 pan", door: second, now: Date()))
        memory.ring.markStale(first)
        let (center, doors) = center(memory) { door, path, key, ids in
            if path == GastoContract.pairPath {
                return .answered(status: 200, body: Data("{\"estado\":\"emparejado\",\"llave\":\"nueva-llave-de-prueba-123\",\"ruta\":\"/anotar/linea\",\"vence\":\"2027-01-01\"}".utf8))
            }
            return self.settle("anotado")(door, path, key, ids)
        }
        let target = try! GastoPairing.parseLink("http://maquina.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefgh")
        let result = await center.pair(target)
        XCTAssertEqual(result.answer, .paired(key: "nueva-llave-de-prueba-123"))
        XCTAssertTrue(result.kept)
        XCTAssertEqual(result.flush?.settled.map(\.word), [.noted])
        XCTAssertEqual(doors.posts.map(\.door), [first, first])
        XCTAssertEqual(doors.posts.last?.key, "nueva-llave-de-prueba-123")
        XCTAssertEqual(memory.queue.lines.map(\.port), [8194], "the second household's line still waits for its own door")
        XCTAssertEqual(memory.ring.key(for: second), "otra-casa")
    }

    func testTwoHouseholdsKeepTheirLinesAndKeysApart() async {
        let memory = Memory()
        memory.ring.set(key: "uno", for: first)
        memory.ring.set(key: "dos", for: second)
        let (center, doors) = center(memory, settle("anotado"))
        _ = await center.note("230 tacos amex", in: second)
        _ = await center.note("17 té amex", in: first)
        XCTAssertEqual(doors.posts.map(\.door), [second, first])
        XCTAssertEqual(doors.posts.map(\.key), ["dos", "uno"])
    }

    func testNothingIsQueuedForADoorNeverPairedOrForTextTheDoorRefuses() async {
        let memory = Memory()
        memory.ring.set(key: "uno", for: first)
        let (center, doors) = center(memory, settle("anotado"))
        let never = await center.note("230 tacos amex", in: second)
        let blank = await center.note("   ", in: first)
        let long = await center.note(String(repeating: "x", count: 301), in: first)
        XCTAssertEqual([never, blank, long], [.unknownDoor, .invalidText(.empty), .invalidText(.invalid)])
        XCTAssertEqual([memory.queue.count, doors.posts.count], [0, 0])
    }

    func testAnUnreadableQueueIsNeverOverwrittenNorSent() async {
        let memory = Memory()
        memory.ring.set(key: "uno", for: first)
        memory.queue.add(try! GastoLine.make(text: "230 tacos amex", door: first, now: Date()))
        memory.unreadable = true
        let (center, doors) = center(memory, settle("anotado"))
        let note = await center.note("17 té amex", in: first)
        XCTAssertEqual(note, .cannotKeep)
        XCTAssertEqual([memory.saves, doors.posts.count], [0, 0])
        memory.unreadable = false
        XCTAssertEqual(memory.queue.count, 1, "what waited is still there when the iPhone can read it again")
    }

    // Intent (docs/atajo-gasto.md, «The native app»): the screen, its «Listo» and Siri name each door by the name the app
    // last read from its manifest, kept beside its «Gasto» key; «Hogar N» only for a door the app never opened.
    func testEachHouseholdGoesByTheNameItsDoorLastSaid() async {
        let memory = Memory()
        memory.ring.set(key: "uno", for: first)
        memory.ring.set(key: "dos", for: second)
        let (center, _) = center(memory, settle("anotado"))
        let firstNamed = await center.named("Hogar de Capitán sintético", for: first)
        let again = await center.named("Hogar de Capitán sintético", for: first)
        XCTAssertEqual([firstNamed, again], [true, false])
        XCTAssertEqual(memory.keySaves, 1, "a name already kept writes nothing")
        var homes = await center.homes()
        XCTAssertEqual(homes?.homes.map(\.name), ["Hogar de Capitán sintético", "Hogar 2"], "a door never opened goes by its row")
        _ = await center.named("Hogar de los padres", for: second)
        homes = await center.homes()
        XCTAssertEqual(homes?.homes.map(\.name), ["Hogar de Capitán sintético", "Hogar de los padres"])
        XCTAssertEqual(homes?.homes.map(\.door), [first, second])
        memory.ring.markStale(second)
        _ = await center.note("230 tacos amex", in: second)
        XCTAssertEqual(memory.queue.lines.map(\.household), ["Hogar de los padres"], "a line keeps the name its household went by")
    }

    func testANameReadBeforeTheKeyIsTheOnePairingConfirms() async {
        let memory = Memory()
        let (center, _) = center(memory) { _, _, _, _ in
            .answered(status: 200, body: Data("{\"estado\":\"emparejado\",\"llave\":\"nueva-llave-de-prueba-123\",\"ruta\":\"/anotar/linea\",\"vence\":\"2027-01-01\"}".utf8))
        }
        let kept = await center.named("Hogar de los padres", for: second)
        XCTAssertTrue(kept)
        let before = await center.homes()
        XCTAssertEqual(before?.homes.count, 0, "a name alone is no household to note in")
        let target = try! GastoPairing.parseLink("http://maquina.tail0000.ts.net:8194/atajo/emparejar?codigo=abcdefgh")
        let paired = await center.pair(target)
        XCTAssertEqual(paired.household, "Hogar de los padres")
        let pairedAgain = await center.pair(target)
        XCTAssertEqual(pairedAgain.household, "Hogar de los padres", "pairing again keeps the name")
        let never = await center.pair(try! GastoPairing.parseLink("http://maquina.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefgh"))
        XCTAssertEqual(never.household, "Hogar 1", "a door the app never opened")
        let homes = await center.homes()
        XCTAssertEqual(homes?.homes.map(\.name), ["Hogar 1", "Hogar de los padres"])
    }

    func testKeysThatCannotBeReadAreNeverWrittenOverByAName() async {
        let memory = Memory()
        memory.ring.set(key: "uno", for: first)
        memory.keysUnreadable = true
        let (center, _) = center(memory, settle("anotado"))
        let named = await center.named("Hogar de Capitán sintético", for: first)
        XCTAssertFalse(named)
        XCTAssertEqual(memory.keySaves, 0)
        memory.keysUnreadable = false
        XCTAssertEqual(memory.ring.key(for: first), "uno")
        XCTAssertNil(memory.ring.name(of: first))
    }

    func testTwoNotesAtOnceBothReachTheQueue() async {
        let memory = Memory()
        memory.ring.set(key: "uno", for: first)
        var answers = 0
        let (center, doors) = center(memory) { door, path, key, ids in
            answers += 1
            return answers == 1 ? self.settle("anotado")(door, path, key, ids) : .none
        }
        doors.slow = true
        async let a = center.note("1 café", in: first)
        async let b = center.note("2 café", in: first)
        _ = await (a, b)
        XCTAssertEqual(doors.posts.count, 2)
        XCTAssertEqual(memory.queue.count, 1, "the first note settled and the second, which the door never answered, is still kept")
    }
}
