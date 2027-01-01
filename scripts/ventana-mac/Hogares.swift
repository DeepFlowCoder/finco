import Foundation

/// The other households of this Mac, as the window sees them. The package's `hogares` program (instalador/hogares.sh,
/// scripts/hogares.mjs) decides where a household lives and what happened when a version went into it; the window only reads
/// its replies, and never shows the program's own output, which may name household paths.
enum Hogares {
    /// The row `finco-ventana:cambiarhogar?fila=2` asks for; anything else is nil.
    static func fila(_ url: URL) -> Int? {
        guard let c = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let f = c.queryItems?.first(where: { $0.name == "fila" })?.value,
              f.range(of: #"^[1-9]$"#, options: .regularExpression) != nil else { return nil }
        return Int(f)
    }

    /// Where the other household opens: the window of its own finco.app, on its own folder.
    struct Destino: Equatable {
        let app: URL
        let carpeta: URL
        let nombre: String?
    }

    /// The reply of `hogares destino <fila>`: one JSON line, `{"ok":true,"app":…,"carpeta":…,"nombre":…}` or
    /// `{"ok":false,"motivo":…}`. Returns the destination, or the reason there is none (nil when the reply cannot be read).
    static func leerDestino(_ salida: String) -> (destino: Destino?, motivo: String?) {
        for linea in salida.split(separator: "\n").reversed() {
            guard let d = linea.data(using: .utf8), let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
                  let ok = j["ok"] as? Bool else { continue }
            guard ok else { return (nil, j["motivo"] as? String) }
            guard let app = j["app"] as? String, app.hasPrefix("/"), let carpeta = j["carpeta"] as? String, carpeta.hasPrefix("/") else { return (nil, nil) }
            return (Destino(app: URL(fileURLWithPath: app), carpeta: URL(fileURLWithPath: carpeta), nombre: j["nombre"] as? String), nil)
        }
        return (nil, nil)
    }

    static func fraseDeDestino(_ motivo: String?) -> String {
        switch motivo {
        case "hogar-sin-terminar": return "Ese hogar todavía se está creando. Termínalo con «Terminar de crear» en «Tus hogares»."
        case "hogar-sin-carpeta": return "No encuentro la carpeta de ese hogar en esta Mac."
        case "hogar-sin-paquete": return "No encuentro el finco que abre ese hogar. Pon finco en Aplicaciones e inténtalo otra vez."
        case "hogar-desconocido": return "Ese hogar ya no está en la lista de esta Mac."
        default: return "No pude leer la lista de hogares de esta Mac, así que sigues en este."
        }
    }

    /// What happened in the other households when `version` went into each of them, one sentence per household, from the
    /// JSON lines of `hogares actualizar`. Empty when this Mac has no other household.
    static func desenlaceEnLosDemas(_ salida: String, version: String) -> String {
        var frases: [String] = []
        for linea in salida.split(separator: "\n") {
            guard let d = linea.data(using: .utf8), let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
                  let ok = j["ok"] as? Bool else { continue }
            let quien = (j["nombre"] as? String).map { "«\($0)»" } ?? "Tu otro hogar"
            let codigo = j["codigo"] as? String
            if ok { frases.append("\(quien) ya tiene \(version).") }
            else if codigo == "version-ya-instalada" { frases.append("\(quien) ya tenía \(version).") }
            else { frases.append("\(quien) sigue en su versión. \(fraseDeHogar(codigo))") }
        }
        return frases.joined(separator: " ")
    }

    static func fraseDeHogar(_ codigo: String?) -> String {
        switch codigo {
        case "hogar-sin-terminar": return "Todavía se está creando."
        case "hogar-sin-paquete": return "No encuentro el finco que lo abre."
        case "version-hogar-cerrado": return "No se abrió con tu huella."
        case "version-paquete-ajeno": return "Su carpeta se abre con otro finco."
        default: return Versiones.frase(codigo)
        }
    }

    /// Leaves a `sh` waiting for process `pid` to end, then runs the other household's window on its own folder. It waits
    /// because two windows would fight over the Mac's board door; it runs the binary, not `open`, so the new window inherits
    /// this one's environment with only the folder changed. No background service is touched: each household's services run
    /// under their own labels.
    static func abrirAlSalir(_ d: Destino, pid: Int32) -> Bool {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", #"while kill -0 "$1" 2>/dev/null; do sleep 0.1; done; FINCO_CARPETA="$3" exec "$2""#,
                       "abrir-hogar", String(pid), d.app.path, d.carpeta.path]
        p.standardInput = FileHandle.nullDevice
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return false }
        return true
    }
}
