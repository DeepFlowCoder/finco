import Foundation

/// Lo puro de «Exportar mis datos» e «Importar» (SCR-849). El arnés lo compila solo, sin ventana.
/// La ventana no juzga unos datos: lo hace `scripts/datos.mjs` (el programa `datos`), que dice UNA línea JSON por
/// subcomando. Aquí sólo se lee esa línea y se dice en palabras; ningún texto nombra un archivo de los datos.
enum Datos {
    /// `finco-datos-AAAA-MM-DD.zip` con el día del calendario local de la Mac.
    static func nombreDeZip(_ hoy: Date, calendario: Calendar = .current) -> String {
        let c = calendario.dateComponents([.year, .month, .day], from: hoy)
        return String(format: "finco-datos-%04d-%02d-%02d.zip", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// La última línea de la salida que es un objeto JSON: lo que el programa dijo, sin lo que haya imprimido antes.
    static func leerRespuesta(_ salida: String) -> [String: Any]? {
        for linea in salida.split(separator: "\n").reversed() {
            if let d = linea.data(using: .utf8), let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] { return j }
        }
        return nil
    }

    static func ok(_ r: [String: Any]?) -> Bool { r?["ok"] as? Bool == true }

    /// La frase de un fallo: la que el programa dijo si trae una, y si no una genérica que no nombra nada.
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

    /// El servicio en la nube que sincroniza la carpeta elegida, si `aviso-destino` dijo uno.
    static func servicioQueSincroniza(_ r: [String: Any]?) -> String? { ok(r) ? r?["sincronizada"] as? String : nil }

    static func textoDeSincronizada(_ servicio: String) -> String {
        "Esa carpeta se sincroniza con \(servicio). El .zip no lleva contraseña: cualquiera que lo abra verá tus datos, y se subirá a la nube. ¿Guardarlo ahí de todos modos?"
    }

    static func textoDeExportado(_ r: [String: Any]?) -> String {
        let t = r?["texto"] as? String ?? "Listo"
        return "Exporté tus datos: \(t)."
    }

    /// Lo que se le muestra a la persona antes de importar: cuántos archivos, cuánto pesan, de qué versión y de qué día
    /// es el libro. Nunca un nombre de archivo ni un valor.
    static func textoDeResumen(_ r: [String: Any]?) -> String? {
        guard ok(r), let s = r?["resumen"] as? [String: Any], let n = s["archivos"] as? Int else { return nil }
        var partes = ["\(n) archivos (\(bytesLegibles(s["bytes"] as? Int ?? 0)))"]
        if let v = s["version"] as? String, Versiones.esVersion(v) { partes.append("de finco \(v)") } else { partes.append("sin versión de finco conocida") }
        if let f = s["fecha"] as? String, f.count >= 10 { partes.append("del \(f.prefix(10))") }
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

    static func enUso(_ r: [String: Any]?) -> Bool {
        guard let u = (r?["resumen"] as? [String: Any])?["enUso"] as? [String: Any] else { return false }
        return u["libro"] as? Bool == true || (u["archivos"] as? Int ?? 0) > 0
    }

    static let textoDeSegundoSi = "Ya tienes datos en finco. Antes de cambiarlos guardo un .zip de lo que tienes en la carpeta antes-de-importar de finco, y después los reemplazo por lo que elegiste. ¿Seguro?"

    /// Lo que se dice al terminar una importación: «N archivos, iguales al .zip» y «Lo que falta».
    static func textoDeImportado(_ r: [String: Any]?) -> String {
        var t = "Importé tus datos: \(r?["texto"] as? String ?? "listo")."
        if let f = r?["falta"] as? [String], !f.isEmpty { t += " Lo que falta: " + f.joined(separator: "; ") + "." }
        return t
    }
}

// MARK: los dos actos de la ventana (sólo ella los pide: no hay ruta HTTP)

extension Ventana {
    /// «Exportar mis datos»: panel de guardar, aviso si la carpeta se sincroniza, y `datos exportar`.
    func exportarDatos() {
        guard let datos = datos, !cambiandoVersion, !trabajandoDatos else { return }
        guard let destino = elegirDestino(Datos.nombreDeZip(Date())) else { return }
        trabajandoDatos = true
        DispatchQueue.global().async { [weak self] in
            let (_, salida) = Ventana.correr(datos, ["aviso-destino", destino.path])
            let servicio = Datos.servicioQueSincroniza(Datos.leerRespuesta(salida))
            DispatchQueue.main.async {
                guard let s = self else { return }
                let seguir = {
                    DispatchQueue.global().async {
                        let (_, fin) = Ventana.correr(datos, ["exportar", destino.path])
                        let r = Datos.leerRespuesta(fin)
                        DispatchQueue.main.async {
                            s.trabajandoDatos = false
                            s.avisar(Datos.ok(r) ? Datos.textoDeExportado(r) : "No exporté tus datos. " + Datos.fallo(r, haciendo: "exportar tus datos"))
                        }
                    }
                }
                guard let servicio = servicio else { seguir(); return }
                s.preguntar("¿Guardar el .zip en \(servicio)?", Datos.textoDeSincronizada(servicio), "Guardar ahí") { si in
                    if si { seguir() } else { s.trabajandoDatos = false }
                }
            }
        }
    }

    /// «Importar una carpeta o un .zip»: `datos inspeccionar` dice qué trae sin tocar nada; la persona confirma (dos
    /// veces si ya hay datos), finco se apaga y `datos importar` hace el cambio.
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
                let pedirSegundoSi = Datos.enUso(r)
                s.preguntar("¿Importar estos datos?", texto, "Importar") { si in
                    guard si else { s.trabajandoDatos = false; return }
                    guard pedirSegundoSi else { s.correrImportacion(datos, origen); return }
                    s.preguntar("Ya tienes datos en finco", Datos.textoDeSegundoSi, "Sí, reemplazar") { otra in
                        if otra { s.correrImportacion(datos, origen) } else { s.trabajandoDatos = false }
                    }
                }
            }
        }
    }

    /// Con finco apagado a propósito (como en un cambio de versión), corre `datos importar` y reabre en «Tu registro».
    func correrImportacion(_ datos: URL, _ origen: URL) {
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
            let (_, salida) = Ventana.correr(datos, ["importar", origen.path])
            let r = Datos.leerRespuesta(salida)
            let texto = Datos.ok(r) ? Datos.textoDeImportado(r) : "No importé tus datos. " + Datos.fallo(r, haciendo: "importar tus datos")
            DispatchQueue.main.async { s.terminarCambio(texto, destino) }
        }
    }
}
