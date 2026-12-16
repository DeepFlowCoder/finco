import Foundation

/// Lo puro de instalar y volver de versión desde la ventana. El arnés lo compila solo, sin ventana.
/// La ventana nunca decide qué es una versión instalable: lo dice `ofertas` (scripts/version-ofertas.mjs)
/// y lo hace `ops/version.sh`; aquí sólo se leen sus respuestas y se dicen en palabras.
enum Versiones {
    /// Las acciones que una página de finco puede pedirle a la ventana con un enlace `finco-ventana:`.
    enum Accion: String { case instalar, buscar, volver, exportar, importar }

    static let esquema = "finco-ventana"

    static func accion(_ url: URL) -> Accion? {
        guard url.scheme?.lowercased() == esquema, let c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        return Accion(rawValue: c.path)
    }

    /// La versión que la página mostraba al pedir `instalar` (`finco-ventana:instalar?v=v1.6`). Sin ella, o mal formada, nil:
    /// la ventana entonces instala sólo lo que ella misma leyó (enlaces anteriores sin destino).
    static func objetivo(_ url: URL) -> String? {
        guard let c = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let v = c.queryItems?.first(where: { $0.name == "v" })?.value, esVersion(v) else { return nil }
        return v
    }

    /// Las direcciones que «Copiar enlace» puede dejar en el portapapeles: sólo la dirección del QR del atajo a la puerta del
    /// hogar. La página pide `finco-ventana:copiar?u=<dirección>`; cualquier otra cosa no se copia, para que una página
    /// no pueda poner texto cualquiera en el portapapeles de la persona.
    static let rutasCopiables = ["/atajo/emparejar"]

    static func enlaceACopiar(_ url: URL) -> String? {
        guard url.scheme?.lowercased() == esquema,
              let c = URLComponents(url: url, resolvingAgainstBaseURL: false), c.path == "copiar",
              let valor = c.queryItems?.first(where: { $0.name == "u" })?.value,
              let destino = URL(string: valor), destino.scheme == "http", destino.host != nil,
              rutasCopiables.contains(destino.path) else { return nil }
        return valor
    }

    /// La respuesta de `ofertas`: una línea JSON con `estado`, `version`, `actual` y `puede_volver`.
    struct Oferta: Equatable {
        let estado: String
        let version: String?
        let actual: String?
        let puedeVolver: Bool
        /// `true` cuando finco.app se instaló con el dmg: instalar descarga y cambia el paquete, no hace un checkout.
        let paquete: Bool
        var lista: Bool { estado == "lista" && version != nil }
    }

    static func leerOferta(_ salida: String) -> Oferta? {
        for linea in salida.split(separator: "\n").reversed() {
            guard let d = linea.data(using: .utf8), let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any],
                  let estado = j["estado"] as? String else { continue }
            let version = (j["version"] as? String).flatMap { esVersion($0) ? $0 : nil }
            return Oferta(estado: estado, version: version, actual: (j["actual"] as? String).flatMap { esVersion($0) ? $0 : nil },
                          puedeVolver: j["puede_volver"] as? Bool ?? false, paquete: j["modo"] as? String == "paquete")
        }
        return nil
    }

    /// Lo que se le dice a la persona antes de instalar: lo que de verdad pasará según cómo se instaló finco.
    static func textoDeInstalar(paquete: Bool) -> String {
        if paquete {
            return "finco se apaga unos minutos. Descarga la versión nueva de GitHub, comprueba su huella SHA256, guarda la versión que tienes y un punto de restauración de tus datos, y se vuelve a abrir. Tus datos no se tocan. Si algo falla, te quedas con la versión que tienes."
        }
        return "finco se apaga unos minutos. Se guarda un punto de restauración y se comprueban las notas, las pruebas y los lectores de estados de cuenta con la versión nueva; después finco se vuelve a abrir. Si algo falla, te quedas con la versión que tienes."
    }

    static func esVersion(_ s: String) -> Bool { s.range(of: #"^v\d+\.\d+(\.\d+)?$"#, options: .regularExpression) != nil }

    /// ¿Esta línea de `ops/version.sh` es una de sus confirmaciones? Las dos terminan igual.
    static func esPregunta(_ linea: String) -> Bool { linea.hasSuffix("Escribe sí:") }

    static func textoDePregunta(_ linea: String) -> String {
        String(linea.dropLast("Escribe sí:".count)).trimmingCharacters(in: .whitespaces)
    }

    /// El código de categoría que `ops/version.sh` imprime al fallar (`version: [codigo] …`). Nunca su salida cruda.
    static func codigoDeFallo(_ linea: String) -> String? {
        guard let r = linea.range(of: #"^version: \[([a-z-]+)\]"#, options: .regularExpression) else { return nil }
        return String(linea[r]).replacingOccurrences(of: "version: [", with: "").replacingOccurrences(of: "]", with: "")
    }

    static func frase(_ codigo: String?) -> String {
        switch codigo {
        case "version-cancelada": return "Cancelaste, no se cambió nada."
        case "version-notas-rojas": return "Las notas de esa versión no pasaron la comprobación."
        case "version-pruebas-rojas": return "Las pruebas de esa versión fallaron."
        case "version-lectores-rojos": return "La lectura de estados de cuenta de esa versión dio otros resultados."
        case "version-auditoria-roja": return "La auditoría de esa versión falló."
        case "version-esquema-incompatible": return "Tus datos son más nuevos que esa versión."
        case "version-punto-incompatible": return "El punto de restauración no encaja con la versión anterior."
        case "version-arbol-sucio": return "La carpeta de finco tiene cambios sin guardar."
        case "version-checkout-difiere": return "La carpeta de finco no está en la versión que dice el registro."
        case "version-ya-instalada": return "Esa versión ya está instalada."
        case "version-sin-anterior": return "No hay una versión anterior guardada."
        case "version-tag-no-anotado", "version-tag-invalido", "version-tag-movido": return "La etiqueta de esa versión no es válida."
        case "version-cierra-app-local": return "finco seguía abierto."
        case "version-sin-conexion": return "No pude hablar con GitHub. Revisa tu conexión."
        case "version-sin-paquete": return "Esa versión no trae el instalador de tu Mac."
        case "version-huella-no-coincide", "version-huella-invalida": return "Lo descargado no coincide con su huella SHA256."
        case "version-paquete-invalido": return "El paquete de esa versión no pasó la comprobación."
        case "version-sin-permiso": return "finco no puede reemplazarse donde está. Arrastra finco a Aplicaciones y ábrelo desde ahí."
        case "version-copia-fallo": return "No pude copiar el paquete (¿falta espacio en el disco?)."
        case "escritura-en-curso": return "Algo estaba escribiendo tus datos."
        case "version-recuperacion-pendiente": return "Quedó a medias. En la terminal: sh ops/version.sh estado, y después sh ops/version.sh volver."
        default: return "Falló una comprobación."
        }
    }

    /// El desenlace de una instalación o de un volver, en palabras. `actual` es la versión que había antes.
    static func desenlace(volver: Bool, version: String?, actual: String?, salio: Int32, codigo: String?) -> String {
        if salio == 0 { return volver ? "Volviste a la versión anterior." : "Ya tienes \(version ?? "la versión nueva")." }
        let queda = codigo == "version-recuperacion-pendiente" ? "" : actual.map { " Sigues en \($0)." } ?? " Sigues en la versión que tenías."
        if codigo == "version-cancelada" { return frase(codigo) }
        return (volver ? "No se volvió a la versión anterior. " : "No se instaló \(version ?? "la versión nueva"). ") + frase(codigo) + queda
    }

    /// Un cambio que salió bien pero cuyo paquete no se rehízo: se queda la ventana de antes. `salida` es lo que dijo
    /// `reinstalar` (dónde quedó el detalle); sólo su última línea.
    static func sinRehacer(_ texto: String, detalle salida: String) -> String {
        let donde = salida.split(separator: "\n").last.map { " " + $0.trimmingCharacters(in: .whitespaces) } ?? ""
        return texto + " La ventana de finco sigue siendo la de antes: no pude ponerla al día." + donde
    }

    /// La página que la ventana pone mientras finco está apagado cambiando de versión.
    static func paginaOcupada(titulo: String, detalle: String) -> String {
        func e(_ s: String) -> String { s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;") }
        return """
        <!doctype html><meta charset="utf-8"><title>finco</title>
        <style>:root{color-scheme:light dark}body{font:16px -apple-system,system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0}
        main{max-width:30em;padding:0 24px}h1{font-size:20px}p{color:GrayText;line-height:1.5}</style>
        <main><h1>\(e(titulo))</h1><p>\(e(detalle))</p></main>
        """
    }
}
