import Foundation

/// The pure part of «Exportar mis datos», «Importar» and «Paquete para tu contador». The test harness compiles it on its
/// own, without a window.
/// The window never judges the data: `scripts/datos.mjs` (the `datos` program) does, printing ONE JSON line per
/// subcommand. Here that line is only read and put in words; no text names a file of the data.
enum Datos {
    /// `finco-datos-AAAA-MM-DD.zip`, dated with the Mac's local calendar day.
    static func nombreDeZip(_ hoy: Date, calendario: Calendar = .current) -> String {
        let c = calendario.dateComponents([.year, .month, .day], from: hoy)
        return String(format: "finco-datos-%04d-%02d-%02d.zip", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// The last output line that is a JSON object: what the program said, ignoring anything it printed before.
    static func leerRespuesta(_ salida: String) -> [String: Any]? {
        for linea in salida.split(separator: "\n").reversed() {
            if let d = linea.data(using: .utf8), let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] { return j }
        }
        return nil
    }

    static func ok(_ r: [String: Any]?) -> Bool { r?["ok"] as? Bool == true }

    /// A failure's sentence: the program's own when it brings one, else a generic one that names nothing.
    static func fallo(_ r: [String: Any]?, haciendo: String) -> String {
        if let t = r?["texto"] as? String, !t.isEmpty { return t }
        return "No pude \(haciendo). No se cambió nada."
    }

    static func bytesLegibles(_ n: Int) -> String {
        if n < 1024 { return "\(n) bytes" }
        let unidades = ["KB", "MB", "GB"]
        var v = Double(n) / 1024, i = 0
        while v >= 1024 && i < unidades.count - 1 { v /= 1024; i += 1 }
        return String(format: v < 10 ? "%.1f %@" : "%.0f %@", v, unidades[i])
    }

    enum Destino: Equatable { case libre, sincronizado(String), desconocido }

    /// What `aviso-destino` said about the chosen folder. The zip is saved in the clear, so anything but a clear
    /// «ok» with a `sincronizada` key (a failure, no output, an unreadable line) is `desconocido`: the window then
    /// does not save it, instead of assuming the folder is private.
    static func destino(_ r: [String: Any]?) -> Destino {
        guard ok(r), let k = r?["sincronizada"] else { return .desconocido }
        if k is NSNull { return .libre }
        if let servicio = k as? String, !servicio.isEmpty { return .sincronizado(servicio) }
        return .desconocido
    }

    static let textoDeDestinoDesconocido = "No pude comprobar si esa carpeta se sincroniza con la nube. Como el .zip no lleva contraseña, no lo guardé. Elige otra carpeta o inténtalo de nuevo."

    /// The `sello` that `inspeccionar` printed: it travels back to `importar`, which imports only what that look saw.
    static func sello(_ r: [String: Any]?) -> String? {
        guard ok(r), let s = (r?["resumen"] as? [String: Any])?["sello"] as? String, s.count == 64 else { return nil }
        return s
    }

    /// The ledger's date (ISO 8601, with or without fractions) as the local calendar day; nil when it does not parse.
    static func diaLocal(_ iso: String, calendario: Calendar = .current) -> String? {
        let con = ISO8601DateFormatter(); con.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let sin = ISO8601DateFormatter(); sin.formatOptions = [.withInternetDateTime]
        guard let d = con.date(from: iso) ?? sin.date(from: iso) else { return nil }
        let c = calendario.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    static func textoDeSincronizada(_ servicio: String) -> String {
        "Esa carpeta se sincroniza con \(servicio). El .zip no lleva contraseña: cualquiera que lo abra verá tus datos, y se subirá a la nube. ¿Guardarlo ahí de todos modos?"
    }

    static func textoDeExportado(_ r: [String: Any]?) -> String {
        let t = r?["texto"] as? String ?? "Listo"
        return "Exporté tus datos: \(t)."
    }

    /// What a `finco-ventana:contador?a=AAAA&p=<persona>` link asks for: the calendar year and the person that the page
    /// «Paquete para tu contador» showed. Anything else is nil and the window does nothing; `datos contador` checks the
    /// person against the household again. A name starting with «-» would reach the program as an option.
    struct PedidoDeContador: Equatable { let anio: String; let persona: String }

    static func pedidoDeContador(_ url: URL) -> PedidoDeContador? {
        guard url.scheme?.lowercased() == Versiones.esquema, let c = URLComponents(url: url, resolvingAgainstBaseURL: false), c.path == "contador",
              let anio = c.queryItems?.first(where: { $0.name == "a" })?.value, anio.count == 4, anio.allSatisfy({ ("0"..."9").contains($0) }),
              let persona = c.queryItems?.first(where: { $0.name == "p" })?.value, (1...80).contains(persona.count), !persona.hasPrefix("-"),
              !persona.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else { return nil }
        return PedidoDeContador(anio: anio, persona: persona)
    }

    /// `finco-contador-AAAA.zip`: the calendar year of the package, never the day it was made.
    static func nombreDeContador(_ anio: String) -> String { "finco-contador-\(anio).zip" }

    /// `datos contador` only writes a path that ends in `.zip`, and replaces a file of that name: a name the person typed
    /// without it gets it, unless that file already exists (nil). The save panel asked about replacing only the name typed.
    static func destinoDeContador(_ elegido: URL, existe: (String) -> Bool = { FileManager.default.fileExists(atPath: $0) }) -> URL? {
        if elegido.pathExtension.lowercased() == "zip" { return elegido }
        let conZip = elegido.appendingPathExtension("zip")
        return existe(conZip.path) ? nil : conZip
    }

    static func textoDeZipQueYaExiste(_ elegido: URL) -> String {
        "Ya hay un archivo «\(elegido.lastPathComponent).zip» en esa carpeta y no lo reemplacé. Vuelve a guardar con otro nombre."
    }

    static func textoDeContador(_ r: [String: Any]?) -> String { r?["texto"] as? String ?? "Guardé el paquete para tu contador." }

    /// What the person sees before importing: file count, size, version and the ledger's day. Never a file name or a value.
    static func textoDeResumen(_ r: [String: Any]?) -> String? {
        guard ok(r), let s = r?["resumen"] as? [String: Any], let n = s["archivos"] as? Int else { return nil }
        let cuantos = n == 1 ? "1 archivo" : "\(n) archivos"
        var partes = ["\(cuantos) (\(bytesLegibles(s["bytes"] as? Int ?? 0)))"]
        if let v = s["version"] as? String, Versiones.esVersion(v) { partes.append("de finco \(v)") } else { partes.append("sin versión de finco conocida") }
        if let f = s["fecha"] as? String, let dia = diaLocal(f) { partes.append("del \(dia)") }
        var texto = "Encontré " + partes.joined(separator: ", ") + "."
        if let l = s["libro"] as? [String: Any] {
            texto += " El libro viene al día de la migración \(l["numero"] as? String ?? "?")."
            if let p = l["pendientes"] as? Int, p > 0 {
                texto += " Es de una versión anterior: se actualiza al importar, y antes se guarda un punto de restauración."
            }
        } else { texto += " No trae libro." }
        if s["conHuellas"] as? Bool != true { texto += " Esta carpeta no trae huellas: se comprueba que la copia quede igual, pero no contra un original." }
        return texto
    }

    /// The importer says `datos-recuperacion-pendiente` when a swap stopped halfway and it could not finish or take it back, or cannot tell which household is active: finco is not reopened over it.
    static func recuperacionPendiente(_ r: [String: Any]?) -> Bool { r?["codigo"] as? String == "datos-recuperacion-pendiente" }

    /// Whether to ask the second «sí». Only `datos` can tell an empty ledger (the one the first open creates) from one in
    /// use, because that takes reading it: with `vacio` it says there is nothing of the person's to replace.
    static func enUso(_ r: [String: Any]?) -> Bool {
        guard let u = (r?["resumen"] as? [String: Any])?["enUso"] as? [String: Any] else { return false }
        if u["vacio"] as? Bool == true { return false }
        return u["libro"] as? Bool == true || (u["archivos"] as? Int ?? 0) > 0
    }

    static let textoDeSegundoSi = "Ya tienes datos en finco. Antes de cambiarlos guardo un .zip de lo que tienes en la carpeta antes-de-importar de finco, y después los reemplazo por lo que elegiste. ¿Seguro?"

    /// What the confirmation says: it names the one copy (by its date) and how many others stay; the household in force is not touched.
    static func textoDeBorrarCopia(fecha: String, otras: Int) -> String {
        "Vas a borrar la copia más antigua de tu hogar, la carpeta creada el \(fecha), de una importación anterior. No se puede deshacer; tu hogar actual no se toca."
            + (otras > 0 ? (otras == 1 ? " Queda otra copia, que no se borra." : " Quedan otras \(otras) copias, que no se borran.") : "")
    }

    /// What is said once the deletion ends, from what finco verified: deleted, deleted with something left to release, or left half deleted.
    static func textoDeBorrada(_ r: [String: Any]?) -> String {
        if r?["ok"] as? Bool == true {
            return r?["limpieza"] as? Bool == false ? (r?["texto"] as? String ?? "Borré la copia anterior de tu hogar.") : "Borré la copia anterior de tu hogar."
        }
        if let t = r?["texto"] as? String, !t.isEmpty { return t }
        return "No pude confirmar cómo terminó el borrado: la copia puede haberse borrado, haberse borrado en parte o seguir ahí. Mira «Tus datos» antes de repetirlo."
    }

    /// The copy the window offers to delete: the first one the program lists, with its date and how many others there are.
    static func copiaOfrecida(_ r: [String: Any]?) -> (id: String, fecha: String, otras: Int)? {
        guard let l = r?["lista"] as? [[String: Any]], let c = l.first, let id = c["id"] as? String, let f = c["fecha"] as? String else { return nil }
        return (id, f, l.count - 1)
    }

    static func textoDeImportado(_ r: [String: Any]?) -> String {
        var t = "Importé tus datos: \(r?["texto"] as? String ?? "listo")."
        if r?["copiaAnterior"] as? Bool == true { t += " Tu hogar anterior sigue guardado: finco no lo borra solo; puedes borrarlo en «Tus datos»." }
        if let f = r?["falta"] as? [String], !f.isEmpty { t += " Lo que falta: " + f.map { $0.hasSuffix(".") ? String($0.dropLast()) : $0 }.joined(separator: "; ") + "." }
        return t
    }
}

// MARK: what only the window does with the data: no HTTP route saves or imports (the package page only shows counts)

extension Ventana {
    /// «Exportar mis datos»: save panel, a warning if the folder syncs, then `datos exportar`.
    func exportarDatos() {
        guard let datos = datos, !cambiandoVersion, !trabajandoDatos else { return }
        guard let destino = elegirDestino(Datos.nombreDeZip(Date())) else { return }
        trabajandoDatos = true
        DispatchQueue.global().async { [weak self] in
            let (_, salida) = Ventana.correr(datos, ["aviso-destino", destino.path])
            let destinoDicho = Datos.destino(Datos.leerRespuesta(salida))
            DispatchQueue.main.async {
                guard let s = self else { return }
                // What the person approved travels with the export: if the folder now syncs differently, nothing is written.
                var autorizada = "-"
                if case .sincronizado(let servicio) = destinoDicho { autorizada = servicio }
                let seguir = {
                    DispatchQueue.global().async {
                        let (_, fin) = Ventana.correr(datos, ["exportar", destino.path, autorizada])
                        let r = Datos.leerRespuesta(fin)
                        DispatchQueue.main.async {
                            s.trabajandoDatos = false
                            s.avisar(Datos.ok(r) ? Datos.textoDeExportado(r) : "No exporté tus datos. " + Datos.fallo(r, haciendo: "exportar tus datos"))
                        }
                    }
                }
                switch destinoDicho {
                case .libre: seguir()
                case .desconocido:
                    s.trabajandoDatos = false
                    s.avisar(Datos.textoDeDestinoDesconocido)
                case .sincronizado(let servicio):
                s.preguntar("¿Guardar el .zip en \(servicio)?", Datos.textoDeSincronizada(servicio), "Guardar ahí") { si in
                    if si { seguir() } else { s.trabajandoDatos = false }
                }
                }
            }
        }
    }

    /// «Paquete para tu contador»: the same save panel, synced-folder question and checks as «Exportar mis datos», then
    /// `datos contador`, which builds the package, rereads it and only then leaves it in the chosen folder. finco sends
    /// it nowhere: the person hands it over.
    func paqueteParaContador(_ pedido: Datos.PedidoDeContador) {
        guard let datos = datos, !cambiandoVersion, !trabajandoDatos else { return }
        guard let elegido = elegirDestino(Datos.nombreDeContador(pedido.anio)) else { return }
        guard let destino = Datos.destinoDeContador(elegido) else { avisar(Datos.textoDeZipQueYaExiste(elegido)); return }
        trabajandoDatos = true
        DispatchQueue.global().async { [weak self] in
            let (_, salida) = Ventana.correr(datos, ["aviso-destino", destino.path])
            let destinoDicho = Datos.destino(Datos.leerRespuesta(salida))
            DispatchQueue.main.async {
                guard let s = self else { return }
                var autorizada = "-"
                if case .sincronizado(let servicio) = destinoDicho { autorizada = servicio }
                let seguir = {
                    DispatchQueue.global().async {
                        let (_, fin) = Ventana.correr(datos, ["contador", destino.path, autorizada, pedido.anio, pedido.persona])
                        let r = Datos.leerRespuesta(fin)
                        DispatchQueue.main.async {
                            s.trabajandoDatos = false
                            s.avisar(Datos.ok(r) ? Datos.textoDeContador(r) : "No guardé el paquete. " + Datos.fallo(r, haciendo: "armar el paquete"))
                        }
                    }
                }
                switch destinoDicho {
                case .libre: seguir()
                case .desconocido:
                    s.trabajandoDatos = false
                    s.avisar(Datos.textoDeDestinoDesconocido)
                case .sincronizado(let servicio):
                    s.preguntar("¿Guardar el .zip en \(servicio)?", Datos.textoDeSincronizada(servicio), "Guardar ahí") { si in
                        if si { seguir() } else { s.trabajandoDatos = false }
                    }
                }
            }
        }
    }

    /// «Importar una carpeta o un .zip»: `datos inspeccionar` says what it brings without touching anything; the person
    /// confirms (twice if data exists), finco shuts down and `datos importar` makes the change with the `sello` it saw.
    func importarDatos() {
        guard let datos = datos, !cambiandoVersion, !trabajandoDatos else { return }
        guard let origen = elegirOrigen() else { return }
        trabajandoDatos = true
        DispatchQueue.global().async { [weak self] in
            let (_, salida) = Ventana.correr(datos, ["inspeccionar", origen.path])
            let r = Datos.leerRespuesta(salida)
            DispatchQueue.main.async {
                guard let s = self else { return }
                guard let texto = Datos.textoDeResumen(r) else {
                    s.trabajandoDatos = false
                    s.avisar(Datos.fallo(r, haciendo: "leer lo que elegiste"))
                    return
                }
                guard let sello = Datos.sello(r) else {
                    s.trabajandoDatos = false
                    s.avisar(Datos.fallo(r, haciendo: "leer lo que elegiste"))
                    return
                }
                let pedirSegundoSi = Datos.enUso(r)
                s.preguntar("¿Importar estos datos?", texto, "Importar") { si in
                    guard si else { s.trabajandoDatos = false; return }
                    guard pedirSegundoSi else { s.correrImportacion(datos, origen, sello); return }
                    s.preguntar("Ya tienes datos en finco", Datos.textoDeSegundoSi, "Sí, reemplazar") { otra in
                        if otra { s.correrImportacion(datos, origen, sello) } else { s.trabajandoDatos = false }
                    }
                }
            }
        }
    }

    /// «Borrar la copia anterior de mi hogar»: the one way a household is removed. Only who administers has the link: the window checks the
    /// page still draws it before it asks or deletes. It confirms one copy, by its date, and deletes that one id; nothing here runs on its own.
    func borrarCopiaAnterior() {
        guard let datos = datos, !cambiandoVersion, !trabajandoDatos else { return }
        trabajandoDatos = true
        conEnlaceDeBorrar { [weak self] in
            guard let s = self else { return }
            DispatchQueue.global().async {
                let (_, salida) = Ventana.correr(datos, ["copias"])
                let r = Datos.leerRespuesta(salida)
                DispatchQueue.main.async {
                    guard Datos.ok(r) else { s.trabajandoDatos = false; s.avisar(Datos.fallo(r, haciendo: "ver las copias de tu hogar")); return }
                    guard let c = Datos.copiaOfrecida(r) else { s.trabajandoDatos = false; s.avisar("No hay ninguna copia anterior de tu hogar guardada."); return }
                    s.preguntar("¿Borrar la copia anterior de tu hogar?", Datos.textoDeBorrarCopia(fecha: c.fecha, otras: c.otras), "Sí, borrar") { si in
                        guard si else { s.trabajandoDatos = false; return }
                        // The page is checked again after the confirmation: the role or the copy may have changed while the question was open.
                        s.conEnlaceDeBorrar {
                            DispatchQueue.global().async {
                                let (_, fin) = Ventana.correr(datos, ["borrar-copia", c.id])
                                let b = Datos.leerRespuesta(fin)
                                DispatchQueue.main.async {
                                    s.trabajandoDatos = false
                                    s.avisar(Datos.textoDeBorrada(b))
                                    s.web.reload()
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    /// Runs `seguir` only while the page still draws the delete link (it exists only for who administers, with an eligible copy); otherwise says so and stops.
    private func conEnlaceDeBorrar(_ seguir: @escaping () -> Void) {
        web.evaluateJavaScript("document.querySelector('[data-borrar-copia]') !== null") { [weak self] visto, _ in
            guard let s = self else { return }
            guard visto as? Bool == true else { s.trabajandoDatos = false; s.avisar("Sólo quien administra el hogar puede borrar una copia anterior, y sólo mientras haya una."); return }
            seguir()
        }
    }

    /// With finco shut down on purpose (as in a version change), runs `datos importar` and reopens on «Tu registro», unless the import left its closing pending (then the window stays on the notice).
    func correrImportacion(_ datos: URL, _ origen: URL, _ sello: String) {
        cambiandoVersion = true
        trabajandoDatos = false
        let destino = urlDe("/registro")
        web.loadHTMLString(Versiones.paginaOcupada(titulo: "Importando tus datos…",
                                                   detalle: "finco está apagado mientras tanto. Puede tardar unos minutos; no lo cierres."), baseURL: nil)
        DispatchQueue.global().async { [weak self] in
            guard let s = self else { return }
            guard s.apagarServidor() else {
                DispatchQueue.main.async { s.terminarCambio("No pude apagar finco, así que no importé nada.", destino) }
                return
            }
            let (_, salida) = Ventana.correr(datos, ["importar", origen.path, sello])
            let r = Datos.leerRespuesta(salida)
            // A pending recovery can mean the imported household is already active, or that finco cannot tell which one is: its own sentence says so, and «No importé» would contradict it.
            let texto = Datos.ok(r) ? Datos.textoDeImportado(r)
                : Datos.recuperacionPendiente(r) ? Datos.fallo(r, haciendo: "importar tus datos")
                : "No importé tus datos. " + Datos.fallo(r, haciendo: "importar tus datos")
            DispatchQueue.main.async {
                // While the closing is pending, whichever household is active, finco is NOT reopened over a half-done swap, by this
                // import or by regaining focus, reopening the app or reloading: the window stays on a page that names the pending
                // closing without claiming how far the import went (it may not even have started), and nothing else touches the data. Quitting stays possible.
                if Datos.recuperacionPendiente(r) {
                    s.cierreDeImportacionPendiente = true
                    s.cambiandoVersion = false
                    s.web.loadHTMLString(Versiones.paginaOcupada(titulo: "Importación por cerrar", detalle: texto), baseURL: nil)
                    s.avisar(texto)
                } else { s.terminarCambio(texto, destino) }
            }
        }
    }
}
