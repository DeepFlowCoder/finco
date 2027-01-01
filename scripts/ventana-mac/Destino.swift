import Foundation

/// A dónde va un enlace. Puro a propósito: el arnés lo compila solo, sin ventana.
enum Destino {
    case dentro      // se queda en la ventana de finco
    case navegador   // el navegador por defecto de la persona
    case ignorar     // nada lo abre

    /// `inicio` es el enlace de entrada que dio el servidor propio: de él cuentan solo esquema,
    /// host y puerto. Cualquier otro `/entrar` es una sesión para otro navegador, no para esta ventana.
    static func para(_ url: URL, inicio: URL) -> Destino {
        switch url.scheme?.lowercased() {
        case "http", "https":
            let mismo = url.host?.lowercased() == inicio.host?.lowercased()
                && (url.port ?? defecto(url)) == (inicio.port ?? defecto(inicio))
                && url.scheme?.lowercased() == inicio.scheme?.lowercased()
            if mismo && url.path == "/entrar" && url.absoluteString != inicio.absoluteString { return .navegador }
            return mismo ? .dentro : .navegador
        case "mailto": return .navegador
        // blob: y about: solo existen dentro de la página que los hizo.
        case "about", "blob": return .dentro
        // javascript:, file: y esquemas de otras apps: entregarlos al sistema podría ejecutar algo.
        default: return .ignorar
        }
    }

    /// El enlace de entrada lleva un token de un solo uso: nunca va a un registro ni a un aviso.
    static func sinEnlaceDeEntrada(_ linea: String) -> String {
        linea.replacingOccurrences(of: #"([?&]t=)[A-Za-z0-9_\-]+"#, with: "$1…", options: .regularExpression)
    }

    /// ¿Esta línea de la salida de `ops/app.sh abrir` es el enlace de entrada?
    static func esEntrada(_ linea: String) -> URL? {
        guard linea.hasPrefix("http://127.0.0.1:"), linea.contains("/entrar?t="), let u = URL(string: linea) else { return nil }
        return u
    }

    /// Does this line of `ops/app.sh abrir` say finco was already running? Then that run only asked it for a new entry.
    static func yaEncendida(_ linea: String) -> Bool { linea.hasPrefix("ya estaba encendida") }

    /// The process that line names as the finco already running: `ops/app.sh` writes the one listening on its port, chosen
    /// by its command line, as «(PID n)». `nil` when the line names no single process: zero or a negative number would
    /// make `kill` reach a whole process group.
    static func procesoReusado(_ linea: String) -> pid_t? {
        guard let a = linea.range(of: "(PID "), let b = linea[a.upperBound...].firstIndex(of: ")"),
              let pid = pid_t(linea[a.upperBound..<b]), pid > 0 else { return nil }
        return pid
    }

    /// Does this line say the household started opening? `scripts/volumen.mjs abrir` prints it (`LINEAS_DE_APERTURA`) before
    /// the lock and the touch, only when the household lives in the encrypted volume.
    static func empiezaAAbrirElHogar(_ linea: String) -> Bool { linea == "volumen: abriendo tu hogar" }

    /// Does this line say the household is open, just now or from before?
    static func hogarAbierto(_ linea: String) -> Bool { linea == "volumen: abierto" || linea == "volumen: ya estaba abierto" }

    private static func defecto(_ url: URL) -> Int { url.scheme?.lowercased() == "https" ? 443 : 80 }

    /// Una respuesta con `Content-Disposition: attachment` se guarda; WebKit mostraría un PDF en la
    /// ventana sin dar cómo conservarlo.
    static func esAdjunto(_ cabecera: String?) -> Bool {
        guard let c = cabecera?.trimmingCharacters(in: .whitespaces).lowercased() else { return false }
        return c.hasPrefix("attachment")
    }

    /// The native menu's shortcuts (⌘1 to ⌘4) to the destinations every role of a finance household shares, and «Novedades».
    static let destinos: [(nombre: String, ruta: String)] = [
        ("Tablero del hogar", "/tablero"), ("Tu gasto", "/gasto"), ("Plan", "/presupuesto"), ("Tu registro", "/registro"),
    ]
    /// A shared book has no finance pages: its shortcuts are its cards, its sheets and «Tu registro», which in a book holds only its data.
    static let destinosDelLibro: [(nombre: String, ruta: String)] = [
        ("Tus tarjetas", "/tarjetas"), ("Saldos", "/libro/saldos"), ("Resumen del mes", "/libro/resumen"), ("Tu registro", "/registro"),
    ]
    /// The pages a shared book keeps but none of its pages links to (a finance household reaches them from its «portada»):
    /// its Go menu shows them, with no shortcut, and hides them in any other household.
    static let sinEnlaceEnElLibro: [(nombre: String, ruta: String)] = [("Aparatos", "/aparatos")]
    static let novedades = "/novedades"
    /// Each page of finco says its household's kind in this header; the menu has no other way to know which household it serves.
    static let cabeceraDelHogar = "X-Finco-Hogar"
    static let libroCompartido = "libro-compartido"

    /// The shortcuts for the kind a page said: a shared book's, and the finance ones for any other kind or none yet.
    static func destinosPara(_ tipo: String?) -> [(nombre: String, ruta: String)] {
        tipo == libroCompartido ? destinosDelLibro : destinos
    }
}
