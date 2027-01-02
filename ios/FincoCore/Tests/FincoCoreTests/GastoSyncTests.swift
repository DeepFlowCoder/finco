import XCTest
@testable import FincoCore

/// The queue's rules against the documented answers of `POST /anotar/linea` (docs/atajo-gasto.md, «Mandar»).
final class GastoSyncTests: XCTestCase {
    let first = try! GastoDoor.valid(host: "maquina.tail0000.ts.net", port: 8094)
    let second = try! GastoDoor.valid(host: "maquina.tail0000.ts.net", port: 8194)

    final class Door: GastoTransport {
        var answers: [GastoTransportAnswer]
        var sent: [(door: GastoDoor, key: String?, path: String, ids: [String])] = []
        init(_ answers: [GastoTransportAnswer]) { self.answers = answers }

        func post(to door: GastoDoor, path: String, key: String?, body: Data) async -> GastoTransportAnswer {
            let lines = ((try? JSONSerialization.jsonObject(with: body)) as? [String: Any])?["lineas"] as? [[String: Any]] ?? []
            sent.append((door, key, path, lines.compactMap { $0["id"] as? String }))
            return answers.isEmpty ? .none : answers.removeFirst()
        }
    }

    func answer(_ status: Int, _ json: String) -> GastoTransportAnswer { .answered(status: status, body: Data(json.utf8)) }

    func results(_ states: [String], for lines: [GastoLine]) -> GastoTransportAnswer {
        let rows = zip(lines, states).map { "{\"id\":\"\($0.id)\",\"estado\":\"\($1)\"}" }
        return answer(200, "{\"resultados\":[\(rows.joined(separator: ","))]}")
    }

    func queue(_ texts: [String], in door: GastoDoor) throws -> GastoQueue {
        var queue = GastoQueue()
        for text in texts { queue.add(try GastoLine.make(text: text, door: door, now: Date())) }
        return queue
    }

    func testANotedAndAReviewedLineLeaveAndAPendingOneStaysForTheNextTry() async throws {
        var queue = try queue(["230 tacos amex", "17 té amex", "9 agua"], in: first)
        let lines = queue.lines
        let door = Door([results(["anotado", "por-revisar", "pendiente"], for: lines), results(["pendiente"], for: [lines[2]])])
        var saved: [GastoQueue] = []
        let report = await GastoSync.flush(&queue, door: first, key: "llave-uno", transport: door) { saved.append($0) }
        XCTAssertEqual(report.settled.map(\.word), [.noted, .review])
        XCTAssertEqual(report.end, .kept)
        XCTAssertEqual(queue.lines, [lines[2]])
        XCTAssertEqual(saved.last?.lines, [lines[2]])
        // The same id goes again, and again safely: the door answers the same, and the line leaves when it settles.
        let later = Door([results(["anotado"], for: [lines[2]])])
        let again = await GastoSync.flush(&queue, door: first, key: "llave-uno", transport: later) { _ in }
        XCTAssertEqual(later.sent[0].ids, [lines[2].id])
        XCTAssertEqual(again.end, .empty)
        XCTAssertEqual(queue.count, 0)
    }

    func testARefusedKeyKeepsTheWholeQueue() async throws {
        for reason in ["sin-sesion", "sesion-caducada", "sesion-revocada", "nodo-cambio"] {
            var queue = try queue(["230 tacos amex", "17 té amex"], in: first)
            let before = queue
            let door = Door([answer(403, "{\"estado\":\"negado\",\"motivo\":\"\(reason)\"}")])
            let report = await GastoSync.flush(&queue, door: first, key: "vieja", transport: door) { _ in XCTFail("nothing settled") }
            XCTAssertEqual(report.end, .notPaired(reason: reason))
            XCTAssertEqual(queue, before)
        }
    }

    func testAPersonWhoOnlyReadsKeepsTheQueueToo() async throws {
        var queue = try queue(["230 tacos amex"], in: first)
        let door = Door([answer(403, "{\"estado\":\"negado\",\"motivo\":\"rol-sin-permiso\"}")])
        let report = await GastoSync.flush(&queue, door: first, key: "llave", transport: door) { _ in }
        XCTAssertEqual(report.end, .readOnly)
        XCTAssertEqual(queue.count, 1)
    }

    func testNoAnswerABusyDoorAndAnUnreadableAnswerRemoveNothing() async throws {
        let answers: [[GastoTransportAnswer]] = [[], [answer(409, "{\"estado\":\"negado\",\"motivo\":\"escritura-en-curso\"}")],
                                                 [answer(502, "")], [answer(200, "no es json")], [answer(200, "{}")],
                                                 [answer(400, "{\"estado\":\"negado\",\"motivo\":\"lote-invalido\"}")]]
        for one in answers {
            var queue = try queue(["230 tacos amex"], in: first)
            let report = await GastoSync.flush(&queue, door: first, key: "llave", transport: Door(one)) { _ in }
            XCTAssertEqual(queue.count, 1)
            XCTAssertTrue([.noAnswer, .kept].contains(report.end), "\(report.end)")
        }
    }

    func testAResultForAnotherIdOrWithoutAStateSettlesNothing() async throws {
        var queue = try queue(["230 tacos amex"], in: first)
        let body = "{\"resultados\":[{\"id\":\"otra-linea-12345678\",\"estado\":\"anotado\"},{\"id\":\"\(queue.lines[0].id)\"}]}"
        let report = await GastoSync.flush(&queue, door: first, key: "llave", transport: Door([answer(200, body)])) { _ in }
        XCTAssertEqual(report.end, .kept)
        XCTAssertEqual(queue.count, 1)
    }

    func testMoreThanFiftyGoInBatchesOfFiftyToTheirOwnDoorWithItsOwnKey() async throws {
        var queue = GastoQueue()
        for n in 0..<120 { queue.add(try GastoLine.make(text: "\(n) café", door: first, now: Date())) }
        let other = try GastoLine.make(text: "8 pan", door: second, now: Date())
        queue.add(other)
        let lines = queue.batch(for: first)
        let door = Door([results(Array(repeating: "anotado", count: 50), for: lines)])
        door.answers.append(results(Array(repeating: "anotado", count: 50), for: Array(queue.lines.filter { $0.door == first }[50..<100])))
        door.answers.append(results(Array(repeating: "anotado", count: 20), for: Array(queue.lines.filter { $0.door == first }[100..<120])))
        let report = await GastoSync.flush(&queue, door: first, key: "llave-uno", transport: door) { _ in }
        XCTAssertEqual(door.sent.map(\.ids.count), [50, 50, 20])
        XCTAssertTrue(door.sent.allSatisfy { $0.door == first && $0.key == "llave-uno" && $0.path == GastoContract.linePath })
        XCTAssertEqual(report.end, .empty)
        XCTAssertEqual(queue.lines, other, "a line of the second household never goes to the first door")
    }

    func testAQueueThatCannotBeSavedStopsAndLeavesSendingAgainSafe() async throws {
        struct Locked: Error {}
        var queue = try queue(["230 tacos amex", "17 té amex"], in: first)
        let lines = queue.lines
        let door = Door([results(["anotado", "anotado"], for: lines)])
        let report = await GastoSync.flush(&queue, door: first, key: "llave", transport: door) { _ in throw Locked() }
        XCTAssertEqual(report.end, .cannotSave)
        XCTAssertEqual(report.settled.count, 2)
    }

    func testTheLineAnswerShapeAsTheDoorDocumentsIt() {
        let body = Data("""
        {"resultados":[{"id":"20260921-1-a1b2c3d4","estado":"anotado","resumen":"tacos","glosa":"","motivos":[],"falta":[],"motivo":null},
                       {"id":"20260921-2-a1b2c3d4","estado":"por-revisar","motivos":["sin-cuenta"]}]}
        """.utf8)
        XCTAssertEqual(GastoLineAnswer.parse(status: 200, body: body),
                       .results([GastoLineResult(id: "20260921-1-a1b2c3d4", state: "anotado"),
                                 GastoLineResult(id: "20260921-2-a1b2c3d4", state: "por-revisar")]))
    }
}
