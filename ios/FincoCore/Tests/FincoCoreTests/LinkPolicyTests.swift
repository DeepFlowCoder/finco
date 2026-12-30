import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Links»): the paired door inside, other https links the person taps handed to iOS, the rest
// ignored.
final class LinkPolicyTests: XCTestCase {
    let door = Door(host: "maquina-sint.tail0000.ts.net")

    private func dest(_ text: String, tapped: Bool = true, topLevel: Bool = true) -> LinkDestination {
        LinkPolicy.destination(for: URL(string: text)!, door: door, tapped: tapped, topLevel: topLevel)
    }

    func testTheDoorsPagesStayInsideHoweverTheyLoad() {
        XCTAssertEqual(dest("http://maquina-sint.tail0000.ts.net:8094/estados"), .inside)
        XCTAssertEqual(dest("http://MAQUINA-SINT.tail0000.ts.net:8094/tablero?mes=2026-10", tapped: false), .inside)
        XCTAssertEqual(dest("http://maquina-sint.tail0000.ts.net:8094/tablero", tapped: false, topLevel: false), .inside)
    }

    func testABlankDocumentStaysOnlyInsideAFrame() {
        XCTAssertEqual(dest("about:blank", tapped: false, topLevel: false), .inside)
        XCTAssertEqual(dest("about:srcdoc", tapped: false, topLevel: false), .inside)
        XCTAssertEqual(dest("about:blank"), .ignore)
        XCTAssertEqual(dest("about:blank", tapped: false), .ignore)
        // Only those two: another about: address is no frame's own document.
        XCTAssertEqual(dest("about:config", tapped: false, topLevel: false), .ignore)
        XCTAssertEqual(dest("about:blank?x", tapped: false, topLevel: false), .ignore)
    }

    func testOtherHttpsLeavesTheAppOnlyOnATap() {
        XCTAssertEqual(dest("https://www.banxico.org.mx/"), .outside)
        XCTAssertEqual(dest("https://maquina-sint.tail0000.ts.net/"), .outside)
        // A redirect or a script's own navigation.
        XCTAssertEqual(dest("https://www.banxico.org.mx/", tapped: false), .ignore)
        // A frame of the page loading another site.
        XCTAssertEqual(dest("https://www.banxico.org.mx/", topLevel: false), .ignore)
    }

    func testEverythingElseOpensNothingEvenOnATap() {
        for text in [
            "http://example.com/",
            "http://maquina-sint.tail0000.ts.net/",
            "http://maquina-sint.tail0000.ts.net:8095/tablero",
            "http://maquina-sint.tail0000.ts.net.example.com:8094/tablero",
            "http://alguien:@maquina-sint.tail0000.ts.net:8094/tablero",
            "https://alguien:@www.banxico.org.mx/",
            // The «Conectar el atajo «Gasto»» link on «Anota un gasto»; the shortcut has its own pairing.
            "shortcuts://run-shortcut?name=Gasto%20emparejar&input=text&text=x",
            // «Copiar enlace» only the Mac's window answers.
            "finco-ventana:copiar?u=x",
            "mailto:alguien@ejemplo.invalid",
            "tel:+52",
            "javascript:alert(1)",
            "file:///etc/hosts",
        ] {
            XCTAssertEqual(dest(text), .ignore, text)
        }
    }
}
