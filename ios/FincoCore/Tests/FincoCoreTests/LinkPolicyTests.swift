import XCTest
@testable import FincoCore

// Intent (docs/iphone.md, «Links»): the paired door inside, other https in Safari, the rest ignored.
final class LinkPolicyTests: XCTestCase {
    let door = Door(host: "maquina-sint.tail0000.ts.net")

    private func dest(_ text: String) -> LinkDestination {
        LinkPolicy.destination(for: URL(string: text)!, door: door)
    }

    func testTheDoorsPagesStayInside() {
        XCTAssertEqual(dest("http://maquina-sint.tail0000.ts.net:8094/estados"), .inside)
        XCTAssertEqual(dest("http://MAQUINA-SINT.tail0000.ts.net:8094/tablero?mes=2026-10"), .inside)
        XCTAssertEqual(dest("about:blank"), .inside)
    }

    func testOtherHttpsLeavesForSafari() {
        XCTAssertEqual(dest("https://www.banxico.org.mx/"), .safari)
        XCTAssertEqual(dest("https://maquina-sint.tail0000.ts.net/"), .safari)
    }

    func testEverythingElseOpensNothing() {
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
