import XCTest
@testable import FincoCore

final class GastoQueueTests: XCTestCase {
    let first = try! GastoDoor.valid(host: "maquina.tail0000.ts.net", port: 8094)
    let second = try! GastoDoor.valid(host: "maquina.tail0000.ts.net", port: 8194)
    let now = Date(timeIntervalSince1970: 1_790_000_000)
    var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Mexico_City")!
        return calendar
    }

    func line(_ text: String, in door: GastoDoor) throws -> [GastoLine] {
        try GastoLine.make(text: text, door: door, now: now, calendar: calendar)
    }

    func testOneLineIsOneExpenseWithItsOwnIdDayAndDoor() throws {
        let lines = try line("230 tacos amex\n\n  17 té amex  \n", in: second)
        XCTAssertEqual(lines.map(\.texto), ["230 tacos amex", "17 té amex"])
        XCTAssertEqual(Set(lines.map(\.id)).count, 2)
        for one in lines {
            XCTAssertTrue((GastoContract.minIdLength...GastoContract.maxIdLength).contains(one.id.count))
            XCTAssertTrue(one.id.allSatisfy { GastoContract.idAlphabet.contains($0) })
            XCTAssertEqual([one.host, String(one.port), one.household], ["maquina.tail0000.ts.net", "8194", "Hogar 2"])
        }
        XCTAssertEqual(lines[0].capturada, "2026-09-21")
    }

    func testTextTheDoorWouldRefuseNeverEntersTheQueue() {
        XCTAssertThrowsError(try line("  \n ", in: first)) { XCTAssertEqual($0 as? GastoTextError, .empty) }
        XCTAssertThrowsError(try line(String(repeating: "a", count: 301), in: first)) { XCTAssertEqual($0 as? GastoTextError, .invalid) }
        XCTAssertThrowsError(try line("230\u{7}tacos", in: first)) { XCTAssertEqual($0 as? GastoTextError, .invalid) }
        XCTAssertNoThrow(try line("230\ttacos", in: first), "the door takes a tab")
        XCTAssertNoThrow(try line(String(repeating: "a", count: 300), in: first))
    }

    func testTheWireCarriesOnlyIdTextAndDayAsADictionary() throws {
        let one = try line("230 tacos amex", in: first)[0]
        XCTAssertEqual(one.wire, ["id": one.id, "texto": "230 tacos amex", "capturada": one.capturada])
    }

    func testABatchHoldsOnlyItsDoorsLinesOldestFirstUpToFifty() throws {
        var queue = GastoQueue()
        for n in 0..<60 { queue.add(try line("\(n) café", in: n.isMultiple(of: 2) ? first : second)) }
        XCTAssertEqual(queue.count(for: first), 30)
        XCTAssertEqual(queue.batch(for: first).map(\.texto), (0..<60).filter { $0.isMultiple(of: 2) }.map { "\($0) café" })
        queue.add(try line("extra", in: first))
        for n in 0..<30 { queue.add(try line("más \(n)", in: first)) }
        XCTAssertEqual(queue.batch(for: first).count, 50)
        XCTAssertTrue(queue.batch(for: first).allSatisfy { $0.door == first })
    }

    func testOnlyResultsThatAreNotPendingLeaveTheQueue() throws {
        var queue = GastoQueue()
        let lines = try line("a 1\nb 2\nc 3\nd 4\ne 5", in: first)
        queue.add(lines)
        let settled = queue.apply([
            GastoLineResult(id: lines[0].id, state: "anotado"),
            GastoLineResult(id: lines[1].id, state: "por-revisar"),
            GastoLineResult(id: lines[2].id, state: "pendiente"),
            GastoLineResult(id: lines[3].id, state: "negado"),
        ], to: lines)
        XCTAssertEqual(settled.map(\.word), [.noted, .review, .denied])
        XCTAssertEqual(settled.map { $0.word?.rawValue }, ["Anotado", "Por revisar", "Negado"])
        XCTAssertEqual(queue.lines.map(\.texto), ["c 3", "e 5"])
    }

    func testAResultOfAnotherLineOrRepeatedOrForAnotherBatchChangesNothing() throws {
        var queue = GastoQueue()
        let mine = try line("a 1", in: first)
        let waiting = try line("b 2", in: first)
        queue.add(mine + waiting)
        let settled = queue.apply([
            GastoLineResult(id: "no-es-mia-12345678", state: "anotado"),
            GastoLineResult(id: waiting[0].id, state: "anotado"),
            GastoLineResult(id: mine[0].id, state: "anotado"),
            GastoLineResult(id: mine[0].id, state: "anotado"),
        ], to: mine)
        XCTAssertEqual(settled.count, 1)
        XCTAssertEqual(queue.lines, waiting)
    }

    func testTheHouseholdChangingNeverMovesALine() throws {
        var queue = GastoQueue()
        queue.add(try line("a 1", in: first))
        var ring = GastoKeyring()
        ring.set(key: "llave-uno", for: first)
        ring.set(key: "llave-dos", for: second)
        ring.markStale(first)
        XCTAssertEqual(queue.batch(for: second), [])
        XCTAssertEqual(queue.batch(for: first).map(\.port), [8094])
        let again = GastoQueue.decode(queue.encoded())
        XCTAssertEqual(again, queue)
        XCTAssertEqual(again?.lines[0].household, "Hogar 1")
    }

    func testTheKeyringKeepsOneKeyPerDoorAndFlagsARefusedOne() throws {
        var ring = GastoKeyring()
        ring.set(key: "llave-del-hogar-dos-0000000", for: second)
        ring.set(key: "llave-vieja-del-hogar-uno-00", for: first)
        ring.set(key: "llave-nueva-del-hogar-uno-00", for: first)
        XCTAssertEqual(ring.doors, [first, second])
        XCTAssertEqual(ring.key(for: first), "llave-nueva-del-hogar-uno-00")
        ring.markStale(first)
        XCTAssertEqual(ring.liveDoors, [second])
        XCTAssertTrue(ring.isStale(first))
        ring.set(key: "llave-otra-vez-del-hogar-uno", for: first)
        XCTAssertEqual(ring.liveDoors, [first, second])
        XCTAssertEqual(GastoKeyring.decode(ring.encoded()), ring)
        XCTAssertNil(GastoKeyring.decode(Data("{\"entries\":[{\"host\":\"evil.example.com\",\"port\":8094,\"key\":\"llave-del-hogar-dos-0000000\",\"stale\":false}]}".utf8)))
    }

    // Intent (docs/atajo-gasto.md, «The native app»): each door's household goes by the name the app last read from its
    // manifest, kept in the keys' own item; a door the app never opened is «Hogar N» by its row.
    func testTheKeyringKeepsEachDoorsNameBesideItsKey() throws {
        var ring = GastoKeyring()
        XCTAssertEqual([first.fallbackName, second.fallbackName], ["Hogar 1", "Hogar 2"])
        XCTAssertEqual(try GastoDoor.valid(host: "maquina.tail0000.ts.net", port: 9000).fallbackName, "Hogar 9000", "a port outside the table")
        XCTAssertTrue(ring.setName("  Hogar de los padres ", for: second), "a name read before the door's key is kept")
        XCTAssertEqual(ring.name(of: second), "Hogar de los padres")
        XCTAssertNil(ring.name(of: first))
        ring.set(key: "llave-del-hogar-dos-0000000", for: second)
        XCTAssertEqual(ring.name(of: second), "Hogar de los padres", "pairing the key keeps the name")
        XCTAssertFalse(ring.setName("Hogar de los padres", for: second), "the same name changes nothing")
        XCTAssertTrue(ring.setName("Casa de mamá", for: second))
        XCTAssertEqual(ring.names.map(\.name), ["Casa de mamá"], "one name per door, the last one read")
        XCTAssertFalse(ring.setName("   ", for: first))
        XCTAssertFalse(ring.setName("Hogar\u{7}", for: first))
        XCTAssertFalse(ring.setName(String(repeating: "x", count: 81), for: first))
        XCTAssertNil(ring.name(of: first), "no name the person could not be shown is kept")
        XCTAssertEqual(GastoKeyring.decode(ring.encoded()), ring)
    }

    func testAKeyringKeptBeforeNamesStillOpensAndADamagedNameIsNoKeyring() {
        let keys = "\"entries\":[{\"host\":\"maquina.tail0000.ts.net\",\"port\":8094,\"key\":\"llave-del-hogar-uno-0000000\",\"stale\":false}]"
        let earlier = GastoKeyring.decode(Data("{\(keys)}".utf8))
        XCTAssertEqual(earlier?.key(for: first), "llave-del-hogar-uno-0000000", "the keys of a version that kept no names stay")
        XCTAssertEqual(earlier?.names, [])
        let named = "{\(keys),\"names\":[{\"host\":\"maquina.tail0000.ts.net\",\"port\":8094,\"name\":\"Hogar de Capitán sintético\"}]}"
        XCTAssertEqual(GastoKeyring.decode(Data(named.utf8))?.name(of: first), "Hogar de Capitán sintético")
        for damaged in ["Hogar\\u0007", " Hogar", ""] {
            let text = "{\(keys),\"names\":[{\"host\":\"maquina.tail0000.ts.net\",\"port\":8094,\"name\":\"\(damaged)\"}]}"
            XCTAssertNil(GastoKeyring.decode(Data(text.utf8)), damaged)
        }
        XCTAssertNil(GastoKeyring.decode(Data("{\(keys),\"names\":[{\"host\":\"evil.example.com\",\"port\":8094,\"name\":\"Hogar\"}]}".utf8)))
    }

    func testALineCarriesTheNameItsHouseholdWentByWhenItWasNoted() throws {
        let lines = try GastoLine.make(text: "230 tacos amex", door: second, household: "Hogar de los padres", now: now, calendar: calendar)
        XCTAssertEqual(lines.map(\.household), ["Hogar de los padres"])
        XCTAssertEqual(try line("17 té amex", in: second).map(\.household), ["Hogar 2"], "without a name, the door's row")
    }
}
