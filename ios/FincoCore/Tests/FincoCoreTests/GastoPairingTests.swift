import XCTest
@testable import FincoCore

// Intent (docs/atajo-gasto.md, «Emparejar»): the app redeems a «Gasto» code from the «Aparatos» QR or from the link the
// phone page's button offers, with POST /atajo/emparejar, and keeps nothing from an answer that is not the documented one.
final class GastoPairingTests: XCTestCase {
    let link = "http://maquina-sint.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefgh"
    let paired = Door(host: "maquina-sint.tail0000.ts.net")

    func testTheAparatosQRForTheShortcutGivesItsDoorAndCode() throws {
        let target = try GastoPairing.parseLink(link)
        XCTAssertEqual(target.door, try GastoDoor.valid(host: "maquina-sint.tail0000.ts.net", port: 8094))
        XCTAssertEqual(target.code, "abcdefgh")
        XCTAssertEqual(String(decoding: target.body, as: UTF8.self), "{\"codigo\":\"abcdefgh\"}")
        XCTAssertEqual(try GastoPairing.parseLink(link.replacingOccurrences(of: "8094", with: "8194")).door.fallbackName, "Hogar 2")
        XCTAssertEqual(target.door.pairURL.absoluteString, "http://maquina-sint.tail0000.ts.net:8094/atajo/emparejar")
        XCTAssertEqual(target.door.lineURL.path, "/anotar/linea")
    }

    func testOtherTextIsNotAGastoPairing() {
        let refused = [
            "http://maquina-sint.tail0000.ts.net:8094/entrar?codigo=abcdefgh",
            "https://maquina-sint.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefgh",
            "http://maquina-sint.tail0000.ts.net/atajo/emparejar?codigo=abcdefgh",
            "http://maquina-sint.tail0000.ts.net:80/atajo/emparejar?codigo=abcdefgh",
            "http://maquina-sint.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefgh&otro=1",
            "http://maquina-sint.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefg",
            "http://maquina-sint.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefg0",
            "http://example.com:8094/atajo/emparejar?codigo=abcdefgh",
            "http://alguien" + "@maquina-sint.tail0000.ts.net:8094/atajo/emparejar?codigo=abcdefgh",
            "hola",
        ]
        for text in refused { XCTAssertThrowsError(try GastoPairing.parseLink(text), text) }
    }

    func testThePhonePagesLinkIsTakenInsteadOfOpeningShortcuts() throws {
        let page = "shortcuts://run-shortcut?name=Gasto%20emparejar&input=text&text=" + link.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!
        let target = GastoPairing.target(ofTapped: URL(string: page)!, pairedDoor: paired)
        XCTAssertEqual(target?.door.port, 8094)
        XCTAssertEqual(target?.code, "abcdefgh")
    }

    func testAShortcutsLinkThatIsNotTheDoorsOwnIsNeverTaken() {
        let other = link.replacingOccurrences(of: "maquina-sint", with: "otra")
        let wrong = [
            "shortcuts://run-shortcut?name=Otro&input=text&text=" + link.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!,
            "shortcuts://run-shortcut?name=Gasto%20emparejar&input=text&text=" + other.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!,
            "shortcuts://run-shortcut?name=Gasto%20emparejar&input=text&text=hola",
            "shortcuts://x-callback-url/run-shortcut?name=Gasto%20emparejar",
            "https://run-shortcut?name=Gasto%20emparejar&input=text&text=" + link.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!,
        ]
        for text in wrong { XCTAssertNil(GastoPairing.target(ofTapped: URL(string: text)!, pairedDoor: paired), text) }
    }

    func testATypedCodeAndAddressWithOrWithoutAPort() throws {
        XCTAssertEqual(try GastoPairing.typed(code: "abcd-efgh", address: "maquina-sint.tail0000.ts.net").door.port, 8094)
        XCTAssertEqual(try GastoPairing.typed(code: "ABCDEFGH", address: "http://maquina-sint.tail0000.ts.net:8194").door.port, 8194)
        XCTAssertThrowsError(try GastoPairing.typed(code: "ABCDEFGH", address: "example.com"))
        XCTAssertThrowsError(try GastoPairing.typed(code: "ABC", address: "maquina-sint.tail0000.ts.net"))
    }

    func testThePairingAnswersAsTheDoorDocumentsThem() {
        func answer(_ status: Int, _ json: String) -> GastoPairAnswer { GastoPairing.answer(status: status, body: Data(json.utf8)) }
        XCTAssertEqual(answer(200, "{\"estado\":\"emparejado\",\"llave\":\"Ab-1_cdefghijklmnopqrstuvwx\",\"ruta\":\"/anotar/linea\",\"vence\":\"2026-12-01T00:00:00.000Z\"}"),
                       .paired(key: "Ab-1_cdefghijklmnopqrstuvwx"))
        XCTAssertEqual(answer(403, "{\"estado\":\"negado\",\"motivo\":\"rol-sin-permiso\"}"), .readOnly)
        XCTAssertEqual(answer(403, "{\"estado\":\"negado\",\"motivo\":\"sin-ventana\"}"), .refused(reason: "sin-ventana"))
        XCTAssertEqual(answer(403, "{\"estado\":\"negado\",\"motivo\":\"otro-nodo\"}"), .refused(reason: "otro-nodo"))
        // No key is kept from an answer that is not the documented one, nor one that could not travel in a header.
        XCTAssertEqual(answer(200, "{\"estado\":\"emparejado\",\"llave\":\"x\",\"ruta\":\"/otra\"}"), .unusable)
        XCTAssertEqual(answer(200, "{\"estado\":\"emparejado\",\"llave\":\"\",\"ruta\":\"/anotar/linea\"}"), .unusable)
        XCTAssertEqual(answer(200, "{\"estado\":\"emparejado\",\"llave\":\"a b\\r\\nX: y\",\"ruta\":\"/anotar/linea\"}"), .unusable)
        XCTAssertEqual(answer(200, "{\"estado\":\"otro\",\"llave\":\"x\",\"ruta\":\"/anotar/linea\"}"), .unusable)
        XCTAssertEqual(answer(502, ""), .unusable)
        XCTAssertEqual(answer(200, "no es json"), .unusable)
    }
}
