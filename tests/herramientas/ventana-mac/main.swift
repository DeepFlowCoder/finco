// Arnés de la ventana de finco: corre la clase `Ventana` de verdad (WKWebView, menú y ventana reales)
// con lo que toca la Mac de la persona —navegador, paneles, avisos— cambiado por registradores, y la
// maneja desde dentro del proceso: ni permisos de Accesibilidad ni un clic humano. Lo corre
// `tests/herramientas/falsar-ventana-mac.sh`.
//
//   arnes <escenario> <servidor> <apagar> <carpeta> [nombre de marco]
//
// Imprime un objeto JSON por la salida estándar cuando el escenario termina.
import AppKit
import ObjectiveC
import WebKit

// The window frame's autosave goes to the standard defaults, which cfprefsd writes under the real ~/Library whatever
// CFFIXED_USER_HOME or CFPREFERENCES_AVOID_DAEMON say. A suite named by an absolute path keeps its plist there, so the
// run's standard defaults are that suite, in the run's own folder.
let preferenciasDeLaCorrida = UserDefaults(suiteName: CommandLine.arguments[4] + "/preferencias")!
let estandar: @convention(block) (AnyObject) -> UserDefaults = { _ in preferenciasDeLaCorrida }
method_setImplementation(class_getClassMethod(UserDefaults.self, NSSelectorFromString("standardUserDefaults"))!, imp_implementationWithBlock(estandar))
let args = CommandLine.arguments
let escenario = args[1]
let carpeta = URL(fileURLWithPath: args[4])
let nombreMarco = args.count > 5 ? args[5] : "finco-prueba"
var registro: [String: Any] = ["externos": [String](), "fallos": [String](), "avisos": [String]()]

func imprimirYSalir(_ code: Int32 = 0) -> Never {
    registro["escenario"] = escenario
    let d = try! JSONSerialization.data(withJSONObject: registro, options: [.sortedKeys])
    FileHandle.standardOutput.write(d + Data("\n".utf8))
    exit(code)
}
func anotar(_ k: String, _ v: String) { registro[k, default: [String]()] = ((registro[k] as? [String]) ?? []) + [v] }

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
// Oculta siempre: el arnés ordena la ventana casi transparente y sin foco (ni la ve la persona).
let entorno = ProcessInfo.processInfo.environment
let deVersiones = ["versiones", "rehacer-real", "datos", "volver-sin-servidor", "hogares-cambiar", "hogares-actualizar"].contains(escenario)
func ruta(_ clave: String) -> URL? { deVersiones ? entorno[clave].map { URL(fileURLWithPath: $0) } : nil }
// A previous version is saved from the start: the failure sheet reads it from disk before it says what it offers.
if escenario == "volver-sin-servidor", let e = entorno["FC_ESTADO_VERSION"] {
    try! #"{"estado":"al-dia","version":null,"actual":"v1.1","puede_volver":true}"#.write(toFile: e + "/oferta.json", atomically: true, encoding: .utf8)
}
// «ya-encendida» and «ya-encendida-otro-*»: finco is already running when the window opens, as after a window that did not
// quit cleanly. The pipe is kept open for the whole run: a server whose output is closed would die at its next line.
var yaEncendida: (Process, Pipe)?
if escenario.hasPrefix("ya-encendida") {
    let p = Process(); p.executableURL = URL(fileURLWithPath: args[2])
    let tubo = Pipe(); p.standardOutput = tubo; p.standardError = FileHandle.nullDevice
    try! p.run()
    yaEncendida = (p, tubo)
    var salida = ""
    while !salida.contains("/entrar?t=") {
        let d = tubo.fileHandleForReading.availableData
        if d.isEmpty { break }
        salida += String(decoding: d, as: UTF8.self)
    }
}
// The «huella-*» scenarios hold the household's open longer than the wait for the entry link: a short wait keeps them short.
let plazoEntrada: TimeInterval = escenario.hasPrefix("huella-") ? Double(entorno["FC_PLAZO_ENTRADA"] ?? "") ?? 25 : 25
let v = Ventana(servidor: URL(fileURLWithPath: args[2]), apagar: URL(fileURLWithPath: args[3]),
                ofertas: ruta("FC_OFERTAS"), cambiar: ruta("FC_CAMBIAR"), datos: ruta("FC_DATOS"),
                ejecutable: ruta("FC_EJECUTABLE"), hogares: ruta("FC_HOGARES"), trasCambio: escenario == "tras-cambio" ? entorno["FC_TRAS_CAMBIO"] : nil,
                plazoEntrada: plazoEntrada, nombreMarco: nombreMarco, mostrar: false, almacenEfimero: true)
/// Las respuestas que la persona daría a los diálogos de versión, en orden; cada pregunta se anota.
var respuestas: [Bool] = []
/// Runs while a question is open, before it is answered: where the harness changes what the page draws behind the question.
var mientrasPregunta: (() -> Void)?
v.preguntar = { titulo, cuerpo, _, responder in anotar("preguntas", titulo); anotar("cuerpos", cuerpo); mientrasPregunta?(); responder(respuestas.isEmpty ? false : respuestas.removeFirst()) }
v.abrirExterno = { anotar("externos", $0.absoluteString) }
v.elegirDestino = { nombre in anotar("pidioGuardar", nombre); return carpeta.appendingPathComponent("guardado.pdf") }
v.elegirOrigen = { anotar("pidioOrigen", "si"); return carpeta.appendingPathComponent("origen.zip") }
v.elegirArchivos = { _ in anotar("pidioArchivo", "si"); return [carpeta.appendingPathComponent("subir.pdf")] }
v.mostrarFallo = { anotar("fallos", $0) }
v.avisar = { anotar("avisos", $0) }
v.copiar = { anotar("copiados", $0) }
v.terminar = { registro["pidioSalir"] = true }
v.abrirOtroHogar = { d in anotar("abiertos", "\(d.app.path)|\(d.carpeta.path)|\(d.nombre ?? "")"); return true }
// Salvo en «rehacer-real», el arnés no sale ni lanza otro finco: anota el relanzo y hace lo que haría la ventana
// nueva (abrir en «Novedades» y decirlo) en esta misma, para seguir el escenario.
if escenario != "rehacer-real" {
    v.relanzar = { texto in anotar("relanzos", texto); v.terminarCambio(texto, v.urlDe(Destino.novedades)) }
}
app.delegate = v

@MainActor func js(_ s: String) async -> String {
    await withCheckedContinuation { c in v.web.evaluateJavaScript(s) { r, _ in c.resume(returning: "\(r ?? "")") } }
}
@MainActor func esperar(_ segundos: Double = 15, _ cond: () async -> Bool) async -> Bool {
    let fin = Date().addingTimeInterval(segundos)
    while Date() < fin { if await cond() { return true }; try? await Task.sleep(nanoseconds: 100_000_000) }
    return false
}
@MainActor func cargada(_ titulo: String) async -> Bool { await esperar { await js("document.title") == titulo } }
/// The text of the page element with that id, or "" while it is not there.
@MainActor func textoDe(_ id: String) async -> String { await js("document.getElementById('\(id)')?.textContent ?? ''") }
/// Waits for the page with that title whose element `id` reads `valor`.
@MainActor func paginaCon(_ titulo: String, _ id: String, _ valor: String) async -> Bool {
    await esperar { let t = await js("document.title"); let v = await textoDe(id); return t == titulo && v == valor }
}
@MainActor func enRuta(_ ruta: String, _ segundos: Double = 15) async -> Bool { await esperar(segundos) { v.web.url?.path == ruta && !v.web.isLoading } }
/// ¿Contesta el servidor? Cualquier respuesta HTTP cuenta (sin cookie contesta 403).
func vivo(_ base: URL) async -> Bool {
    var c = URLRequest(url: base); c.timeoutInterval = 2; c.httpShouldHandleCookies = false
    return ((try? await URLSession.shared.data(for: c))?.1) != nil
}
@MainActor func items() -> [NSMenuItem] { NSApp.mainMenu!.items.flatMap { $0.submenu?.items ?? [] } }
@MainActor func pulsar(_ titulo: String) -> Bool {
    guard let i = items().first(where: { $0.title == titulo }), let a = i.action else { return false }
    return NSApp.sendAction(a, to: i.target, from: i)
}
/// The Go menu's ⌘1 to ⌘4, each as «title|key».
@MainActor func menuIr() -> [String] { items().filter { ["1", "2", "3", "4"].contains($0.keyEquivalent) }.map { "\($0.title)|\($0.keyEquivalent)" } }
/// The titles of the Go menu's items only a shared book shows (`Destino.sinEnlaceEnElLibro`) that are visible now.
@MainActor func visiblesDelLibro() -> [String] {
    items().filter { i in !i.isHidden && Destino.sinEnlaceEnElLibro.contains { $0.nombre == i.title } }.map(\.title)
}
/// The loaded page's path; "" while it loads.
@MainActor func direccionCargada() -> String {
    guard let u = v.web.url, !v.web.isLoading else { return "" }
    return u.path
}


/// Un cuadro de la grabación: la ventana real (cacheDisplay, sin permiso de grabación de pantalla) con
/// un pie que dice qué pasó; con `ventana: false`, una tarjeta sólo con el pie.
@MainActor func cuadro(_ n: Int, _ pie: String, ventana: Bool = true) async {
    var base: NSBitmapImageRep? = nil
    if ventana {
        v.frente()
        try? await Task.sleep(nanoseconds: 1_200_000_000)
        let marco = v.window.contentView!.superview!
        base = marco.bitmapImageRepForCachingDisplay(in: marco.bounds)
        marco.cacheDisplay(in: marco.bounds, to: base!)
    }
    let ancho = base?.pixelsWide ?? 2560, alto = base?.pixelsHigh ?? 1640, pieAlto = 120
    let lienzo = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: ancho, pixelsHigh: alto + pieAlto, bitsPerSample: 8,
                                  samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: lienzo)
    NSColor(calibratedWhite: 0.11, alpha: 1).setFill()
    NSRect(x: 0, y: 0, width: ancho, height: alto + pieAlto).fill()
    base?.draw(in: NSRect(x: 0, y: pieAlto, width: ancho, height: alto))
    let atributos: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 44, weight: .medium), .foregroundColor: NSColor.white]
    NSAttributedString(string: pie, attributes: atributos).draw(in: NSRect(x: 48, y: ventana ? 30 : alto / 2, width: ancho - 96, height: ventana ? 70 : 200))
    NSGraphicsContext.restoreGraphicsState()
    try? lienzo.representation(using: .png, properties: [:])!.write(to: carpeta.appendingPathComponent(String(format: "cuadro-%02d.png", n)))
}

/// La persona vuelve a finco (Cmd-Tab o clic en el Dock): macOS avisa con esta notificación.
@MainActor func volver() { v.applicationDidBecomeActive(Notification(name: NSApplication.didBecomeActiveNotification)) }

@MainActor func ir(_ titulo: String, _ ruta: String) async -> Bool { pulsar(titulo) ? await enRuta(ruta) : false }
/// A page of the real app loaded: with an empty household `/entrar` opens «Tu registro», with movements the board.
@MainActor func paginaDeFinco() async -> Bool {
    await esperar(30) { guard let u = v.web.url, u.path != "/entrar", !v.web.isLoading else { return false }; return await js("document.title").hasPrefix("finco") }
}

/// Runs a program to its end off the main thread, so the window keeps reading its server's output meanwhile.
func correr(_ programa: URL) async {
    await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
        DispatchQueue.global().async {
            let p = Process(); p.executableURL = programa
            p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
            try? p.run(); p.waitUntilExit(); c.resume()
        }
    }
}

/// A program that is not finco, listening on finco's port: `otro-programa.mjs` (its path in `FC_OTRO_PROGRAMA`), run with
/// node. Its output says when it listens and how many requests it got.
final class OtroPrograma {
    let proceso = Process()
    var escucha = false
    var pedidos = 0
    private var resto = ""
    init(_ programa: String, _ puerto: Int) throws {
        proceso.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        proceso.arguments = ["node", programa, String(puerto)]
        let tubo = Pipe()
        proceso.standardOutput = tubo; proceso.standardError = FileHandle.nullDevice
        tubo.fileHandleForReading.readabilityHandler = { h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil; return }
            DispatchQueue.main.async { self.leer(String(decoding: d, as: UTF8.self)) }
        }
        try proceso.run()
    }
    /// A line can arrive in two reads: only whole lines count.
    private func leer(_ texto: String) {
        resto += texto
        while let fin = resto.firstIndex(of: "\n") {
            switch resto[..<fin] {
            case "listening": escucha = true
            case "request": pedidos += 1
            default: break
            }
            resto.removeSubrange(...fin)
        }
    }
}

Task { @MainActor in
    // Casi transparente (ver `mostrar: false`): un alfa de 0 no se dibuja y las páginas nunca cargarían.
    while v.window == nil { try? await Task.sleep(nanoseconds: 50_000_000) }
    v.window.alphaValue = 0.01
    v.window.ignoresMouseEvents = true
    switch escenario {
    case "real":
        // La app local de verdad, con su servidor, su entrada de un solo uso y su ledger sintético.
        registro["cargo"] = await enRuta("/tablero", 30)
        registro["titulo"] = v.window.title
        let base = v.inicio.map { u -> URL in var c = URLComponents(url: u, resolvingAgainstBaseURL: false)!; c.path = "/"; c.query = nil; return c.url! }!
        registro["menu"] = items().map { "\($0.title)|\($0.keyEquivalent)" }
        for (i, d) in Destino.destinos.enumerated() {
            registro["destino\(i + 1)"] = await ir(d.nombre, d.ruta)
        }
        registro["novedades"] = await ir("Novedades", "/novedades")
        registro["atras"] = await ir("Atrás", "/registro")
        registro["adelante"] = await ir("Adelante", "/novedades")
        // Cerrar la ventana la deja en el Dock con el servidor vivo.
        v.window.performClose(nil)
        try? await Task.sleep(nanoseconds: 300_000_000)
        registro["visibleTrasCerrar"] = v.window.isVisible
        registro["terminaAlCerrarUltima"] = (v as NSApplicationDelegate).applicationShouldTerminateAfterLastWindowClosed?(NSApp) ?? false
        registro["servidorTrasCerrar"] = await vivo(base)
        _ = v.applicationShouldHandleReopen(NSApp, hasVisibleWindows: v.window.isVisible)
        registro["visibleTrasDock"] = v.window.isVisible
        // El reloj apaga el servidor con la ventana abierta en «Tu gasto»: la ventana lo reabre y vuelve.
        _ = pulsar("Tu gasto")
        registro["enGasto"] = await enRuta("/gasto")
        let apagar = Process(); apagar.executableURL = URL(fileURLWithPath: args[3]); apagar.standardOutput = FileHandle.nullDevice; try? apagar.run(); apagar.waitUntilExit()
        registro["sinServidor"] = !(await vivo(base))
        // Sin nadie mirando, el servidor se queda apagado: el reloj de la app conserva su sentido.
        try? await Task.sleep(nanoseconds: 4_000_000_000)
        registro["sigueApagadoSinVolver"] = !(await vivo(base)) && !v.iniciando
        // La persona vuelve a finco: se enciende y regresa a «Tu gasto».
        volver()
        registro["volvio"] = await esperar(40) { guard v.web.url?.path == "/gasto", !v.web.isLoading, v.inicio != nil else { return false }; return await vivo(base) }
        // Apagado otra vez, ⌘3 (Plan) lo enciende y lleva a lo que se pidió, no a la página de antes.
        let apagar2 = Process(); apagar2.executableURL = URL(fileURLWithPath: args[3]); apagar2.standardOutput = FileHandle.nullDevice; try? apagar2.run(); apagar2.waitUntilExit()
        registro["sinServidor2"] = !(await vivo(base))
        _ = pulsar("Plan")
        registro["destinoTrasApagar"] = await enRuta("/presupuesto", 40)
        // ⌘Q: apagar corre y el puerto queda libre.
        _ = v.applicationShouldTerminate(NSApp)
        registro["servidorTrasSalir"] = await vivo(base)
        imprimirYSalir()
    case "grabacion":
        // Los cuadros de la grabación (abrir, navegar, cerrar y reabrir) con la app real y datos sintéticos.
        registro["cargo"] = await enRuta("/tablero", 30)
        let base = v.inicio.map { u -> URL in var c = URLComponents(url: u, resolvingAgainstBaseURL: false)!; c.path = "/"; c.query = nil; return c.url! }!
        await cuadro(1, "1 · finco abre en su ventana, en el tablero (datos sintéticos)")
        _ = await ir("Tu gasto", "/gasto"); await cuadro(2, "2 · ⌘2: Tu gasto")
        _ = await ir("Plan", "/presupuesto"); await cuadro(3, "3 · ⌘3: Plan")
        _ = await ir("Novedades", "/novedades"); await cuadro(4, "4 · Menú Ir › Novedades")
        _ = await ir("Atrás", "/presupuesto"); await cuadro(5, "5 · Atrás (⌘[): vuelve a Plan")
        v.window.performClose(nil)
        try? await Task.sleep(nanoseconds: 300_000_000)
        await cuadro(6, "6 · Cerrar la ventana: finco sigue en el Dock y el servidor responde: \(await vivo(base))", ventana: false)
        _ = v.applicationShouldHandleReopen(NSApp, hasVisibleWindows: v.window.isVisible)
        await cuadro(7, "7 · Clic en el Dock: la misma ventana, en la misma página")
        _ = await ir("Tu gasto", "/gasto")
        let apagar = Process(); apagar.executableURL = URL(fileURLWithPath: args[3]); apagar.standardOutput = FileHandle.nullDevice; try? apagar.run(); apagar.waitUntilExit()
        try? await Task.sleep(nanoseconds: 3_500_000_000)
        await cuadro(8, "8 · El reloj apagó el servidor y nadie lo mira: sigue apagado (¿responde? \(await vivo(base)))", ventana: false)
        volver()
        registro["volvio"] = await esperar(40) { guard v.web.url?.path == "/gasto", !v.web.isLoading, v.inicio != nil else { return false }; return await vivo(base) }
        await cuadro(9, "9 · Al volver a finco: la ventana lo enciende y regresa a Tu gasto")
        _ = v.applicationShouldTerminate(NSApp)
        await cuadro(10, "10 · ⌘Q: apaga el servidor (ops/app.sh cerrar). Responde: \(await vivo(base))", ventana: false)
        imprimirYSalir()
    case "apagado-a-proposito":
        // El botón «apagar la app» de la página: la ventana sale (como ⌘Q) y no reabre el servidor.
        registro["cargo"] = await enRuta("/tablero", 30)
        let base = v.inicio.map { u -> URL in var c = URLComponents(url: u, resolvingAgainstBaseURL: false)!; c.path = "/"; c.query = nil; return c.url! }!
        _ = await js("var f=document.createElement('form');f.method='post';f.action='/apagar';document.body.appendChild(f);f.submit()")
        // El botón es ⌘Q: la ventana pide salir y la página «apagada» nunca se muestra.
        registro["pidioSalir"] = await esperar(15) { (registro["pidioSalir"] as? Bool) == true }
        registro["paginaApagadaVista"] = v.web.url?.path == "/apagar"
        try? await Task.sleep(nanoseconds: 4_000_000_000)
        registro["servidorApagado"] = !(await vivo(base))
        registro["noReabrio"] = !v.iniciando
        // Con el servidor ya apagado a propósito, volver a la ventana y un clic que falla tampoco lo encienden.
        volver()
        _ = await js("location.href='/presupuesto'")
        // Se mira durante varios segundos: un arranque corto no debe escaparse entre dos lecturas.
        var reabrio = false
        for _ in 0..<30 { if v.iniciando { reabrio = true }; try? await Task.sleep(nanoseconds: 100_000_000) }
        let sigueApagado = !(await vivo(base))
        registro["noReabrioAlVolver"] = !reabrio && sigueApagado
        // Pedir finco otra vez (⌘R) sí lo enciende.
        _ = pulsar("Recargar")
        registro["volvio"] = await esperar(40) { guard v.inicio != nil, v.web.url?.path == "/tablero" else { return false }; return await vivo(base) }
        _ = v.applicationShouldTerminate(NSApp)
        imprimirYSalir()
    case "clic-tras-apagar":
        // Con el servidor apagado por el reloj, un clic y un formulario regresan a lo pedido y a la
        // última página, no a la dirección de un POST («no se pide así»).
        registro["cargo"] = await enRuta("/tablero", 30)
        let base = v.inicio.map { u -> URL in var c = URLComponents(url: u, resolvingAgainstBaseURL: false)!; c.path = "/"; c.query = nil; return c.url! }!
        func apagarReloj() async {
            let p = Process(); p.executableURL = URL(fileURLWithPath: args[3]); p.standardOutput = FileHandle.nullDevice; try? p.run(); p.waitUntilExit()
            _ = await esperar(10) { !(await vivo(base)) }
        }
        await apagarReloj()
        _ = await js("location.href='/presupuesto'")
        registro["clicVolvio"] = await enRuta("/presupuesto", 40)
        await apagarReloj()
        _ = await js("var f=document.createElement('form');f.method='post';f.action='/anotar';document.body.appendChild(f);f.submit()")
        _ = await esperar(10) { v.iniciando }
        registro["regresoDelFormulario"] = v.regreso?.path ?? ""
        registro["formularioVolvio"] = await esperar(40) { v.inicio != nil && v.web.url?.path == "/presupuesto" && !v.web.isLoading }
        registro["urlFinal"] = v.web.url?.path ?? ""
        _ = v.applicationShouldTerminate(NSApp)
        imprimirYSalir()
    case "otro-en-el-puerto-volver", "otro-en-el-puerto-ir", "otro-en-el-puerto-recargar", "otro-en-el-puerto-clic",
         "ya-encendida-otro-volver", "ya-encendida-otro-ir", "ya-encendida-otro-recargar", "ya-encendida-otro-clic":
        // The real app's server stops (`apagar`: `ops/app.sh cerrar`, or a program that waits for the idle clock), and then
        // another program listens on its port. In «otro-en-el-puerto» the window started that server; in «ya-encendida-otro»
        // it only reused the finco already running. Returning to finco, ⌘1, ⌘R and a click on the page still shown start
        // finco again, which refuses the taken port, and the window asks nothing of that program. Exits 1 when a check fails.
        registro["cargo"] = await paginaDeFinco()
        guard let puerto = v.inicio?.port, let programa = entorno["FC_OTRO_PROGRAMA"] else { imprimirYSalir(1) }
        var exigidos = ["cargo", "seApago", "otroEscucha", "reabrioYFallo"]
        if yaEncendida != nil {
            registro["reusado"] = v.cola.contains { $0.hasPrefix("ya estaba encendida") }
            exigidos.append("reusado")
        }
        await correr(URL(fileURLWithPath: args[3]))
        if let servidor = yaEncendida?.0 {
            // The running finco says APAGADO on the output the harness holds: its app.sh ends after its server.
            registro["seApago"] = await esperar(90) { !servidor.isRunning }
        } else {
            // app.sh says APAGADO as it exits, after its server: only then is the port free for good.
            registro["seApago"] = await esperar(90) { v.cola.contains { $0.hasPrefix("APAGADO") } }
        }
        let otro = try! OtroPrograma(programa, puerto)
        registro["otroEscucha"] = await esperar(10) { otro.escucha }
        switch escenario.components(separatedBy: "-").last! {
        case "volver": volver()
        case "ir": _ = pulsar(Destino.destinos[0].nombre)
        case "recargar": _ = pulsar("Recargar")
        default: _ = await js("document.querySelector('a[href=\"\(Destino.destinos[1].ruta)\"]').click()")
        }
        func fallos() -> [String] { (registro["fallos"] as? [String]) ?? [] }
        _ = await esperar(20) { !fallos().isEmpty || otro.pedidos > 0 }
        // A request could still follow the failure, so the requests are counted after a further two seconds.
        _ = await esperar(2) { otro.pedidos > 0 }
        registro["reabrioYFallo"] = fallos().last?.hasPrefix("No se pudo abrir finco.") == true
        registro["pedidosAlOtro"] = otro.pedidos
        otro.proceso.terminate(); otro.proceso.waitUntilExit()
        let bien = exigidos.allSatisfy { registro[$0] as? Bool == true } && otro.pedidos == 0
        imprimirYSalir(bien ? 0 : 1)
    case "ya-encendida":
        // The window's `servidor` only reused the running finco and ended at once: that end says nothing about the server,
        // so returning to finco does not start it again. Exits 1 when a check fails.
        registro["cargo"] = await paginaDeFinco()
        registro["reusado"] = v.cola.contains { $0.hasPrefix("ya estaba encendida") }
        volver()
        var reabrio = false
        for _ in 0..<30 { if v.iniciando { reabrio = true }; try? await Task.sleep(nanoseconds: 100_000_000) }
        registro["noReabrio"] = !reabrio
        _ = v.applicationShouldTerminate(NSApp)
        let bien = ["cargo", "reusado", "noReabrio"].allSatisfy { registro[$0] as? Bool == true }
        imprimirYSalir(bien ? 0 : 1)
    case "versiones":
        // Instalar y volver desde «Novedades»: los enlaces `finco-ventana:` los atiende la ventana y nadie más.
        let estado = URL(fileURLWithPath: entorno["FC_ESTADO_VERSION"]!)
        func oferta(_ json: String) { try! json.write(to: estado.appendingPathComponent("oferta.json"), atomically: true, encoding: .utf8) }
        func clic(_ id: String) async { _ = await js("document.getElementById('\(id)').click()"); try? await Task.sleep(nanoseconds: 700_000_000) }
        func registroCambios() -> [String] { ((try? String(contentsOf: estado.appendingPathComponent("cambiar.log"), encoding: .utf8)) ?? "").split(separator: "\n").map(String.init) }
        func preguntas() -> [String] { (registro["preguntas"] as? [String]) ?? [] }
        func avisos() -> [String] { (registro["avisos"] as? [String]) ?? [] }
        func listo() async -> Bool { await esperar(40) { !v.cambiandoVersion && !v.iniciando && v.inicio != nil && v.web.url?.path == "/novedades" && !v.web.isLoading && !v.buscando } }
        // La oferta la dejó escrita el guion antes de abrir la ventana: la lectura que ésta hace al abrirse la encuentra.
        registro["cargo"] = await cargada("Inicio")
        _ = await esperar(20) { v.oferta?.lista == true }
        registro["ofertaAlAbrir"] = v.oferta?.version ?? ""
        _ = await ir("Novedades", "/novedades")
        registro["marcaVentana"] = await js("document.documentElement.getAttribute('data-ventana') ?? 'no'")
        // Lo que no es un clic de la persona sobre una página de finco no pide nada.
        _ = await js("location.href='finco-ventana:instalar'")
        try? await Task.sleep(nanoseconds: 500_000_000)
        await clic("otro")
        _ = await esperar { await js("document.getElementById('marco').contentDocument.getElementById('dentro') ? 'si' : 'no'") == "si" }
        _ = await js("document.getElementById('marco').contentDocument.getElementById('dentro').click()")
        try? await Task.sleep(nanoseconds: 700_000_000)
        registro["sinClicNoPide"] = preguntas().isEmpty && registroCambios().isEmpty && v.web.url?.path == "/novedades"
        // La página dice QUÉ versión mostraba: si la oferta de la ventana ya es otra, no se confirma nada.
        respuestas = [true]; await clic("inst-viejo")
        _ = await esperar(20) { !v.buscando && !v.web.isLoading }
        registro["ofertaCambio"] = preguntas().isEmpty && registroCambios().isEmpty && avisos().last?.hasPrefix("La oferta cambió: ya no es v9.9") == true
        respuestas = [false]; await clic("inst-v")
        registro["pideLaMostrada"] = preguntas() == ["¿Instalar v1.1?"] && registroCambios().isEmpty
        // La búsqueda es observable: la oferta cambia ANTES del clic y la ventana sólo la toma si consulta (--consultar) y vuelve a Novedades.
        func consultas() -> Int { ((try? String(contentsOf: estado.appendingPathComponent("consultas.log"), encoding: .utf8)) ?? "").split(separator: "\n").count }
        let consultasAntes = consultas()
        oferta(#"{"estado":"lista","version":"v1.3","actual":"v1.0","puede_volver":false}"#)
        await clic("busc")
        _ = await esperar(20) { v.oferta?.version == "v1.3" && !v.buscando && !v.web.isLoading && v.web.url?.path == "/novedades" }
        registro["buscaYVaANovedades"] = v.oferta?.version == "v1.3" && consultas() == consultasAntes + 1 && v.web.url?.path == "/novedades"
        oferta(#"{"estado":"lista","version":"v1.1","actual":"v1.0","puede_volver":false}"#)
        v.buscarVersion(); _ = await esperar(20) { v.oferta?.version == "v1.1" && !v.buscando && !v.web.isLoading }
        registro["menuBuscar"] = "\(NSApp.mainMenu?.items.first?.submenu?.items.prefix(3).map { $0.title } ?? [])"
        registro["atajoIr"] = NSApp.mainMenu?.items.compactMap { $0.submenu }.flatMap { $0.items }.filter { $0.title == "Buscar versión nueva" }.map { $0.keyEquivalent }.first ?? ""
        registro["preguntas"] = [String]()
        // Instalar: se dice que no, no corre nada; se dice que sí, se apaga finco y corre `cambiar`.
        respuestas = [false]; await clic("inst")
        registro["noInstala"] = preguntas() == ["¿Instalar v1.1?"] && registroCambios().isEmpty
        respuestas = [true]; await clic("inst")
        registro["instalo"] = await listo()
        registro["cambios1"] = registroCambios()
        registro["ofertaTrasInstalar"] = "\(v.oferta?.actual ?? "")|\(v.oferta?.puedeVolver ?? false)"
        registro["avisoInstalo"] = avisos().last ?? ""
        // Una comprobación falla: sigue la versión que se tenía y se dice por qué en palabras.
        oferta(#"{"estado":"lista","version":"v1.2","actual":"v1.1","puede_volver":true}"#)
        _ = await js("true"); v.buscarVersion(); _ = await esperar(20) { v.oferta?.version == "v1.2" }
        FileManager.default.createFile(atPath: estado.appendingPathComponent("fallo").path, contents: Data())
        respuestas = [true]; await clic("inst")
        registro["fallo"] = await listo()
        registro["avisoFallo"] = avisos().last ?? ""
        // Volver con el esquema distinto: las DOS confirmaciones de la terminal llegan como diálogos.
        FileManager.default.createFile(atPath: estado.appendingPathComponent("esquema").path, contents: Data())
        oferta(#"{"estado":"al-dia","version":null,"actual":"v1.1","puede_volver":true}"#)
        v.buscarVersion(); _ = await esperar(20) { v.oferta?.puedeVolver == true && !v.buscando }
        let antes = preguntas().count
        respuestas = [true, true]; await clic("volv")
        registro["volvio"] = await listo()
        registro["preguntasVolver"] = Array(preguntas().dropFirst(antes))
        registro["avisoVolvio"] = avisos().last ?? ""
        // Un «no» al segundo sí no cambia nada.
        oferta(#"{"estado":"al-dia","version":null,"actual":"v1.1","puede_volver":true}"#)
        v.buscarVersion(); _ = await esperar(20) { v.oferta?.puedeVolver == true && !v.buscando }
        respuestas = [true, false]; await clic("volv")
        registro["cancelo"] = await listo()
        registro["avisoCancelo"] = avisos().last ?? ""
        // Quitting during a swap must not interrupt the installer.
        try? FileManager.default.removeItem(at: estado.appendingPathComponent("esquema"))
        FileManager.default.createFile(atPath: estado.appendingPathComponent("lento").path, contents: Data())
        oferta(#"{"estado":"lista","version":"v1.2","actual":"v1.1","puede_volver":true}"#)
        v.buscarVersion(); _ = await esperar(20) { v.oferta?.version == "v1.2" && !v.buscando }
        respuestas = [true]; await clic("inst")
        registro["cambiando"] = v.cambiandoVersion
        registro["qCancelada"] = v.applicationShouldTerminate(NSApp) == .terminateCancel
        registro["avisoQ"] = avisos().last ?? ""
        volver()
        try? await Task.sleep(nanoseconds: 500_000_000)
        registro["volverNoEnciende"] = v.cambiandoVersion && !v.iniciando
        registro["terminoLento"] = await listo()
        registro["cambiosTotales"] = registroCambios()
        _ = v.applicationShouldTerminate(NSApp)
        imprimirYSalir()
    case "datos":
        // «Exportar mis datos» and «Importar» in «Tu registro», against the REAL `datos` program on a synthetic tree
        // (see datos-real.sh): only the window's own links start them, the zip is saved only after the question about a
        // syncing folder (and never when that cannot be checked), and importing asks twice when data exists, once over the
        // empty ledger of a fresh install.
        let estado = URL(fileURLWithPath: entorno["FC_ESTADO_VERSION"]!)
        func bandera(_ n: String, _ puesta: Bool) {
            let f = estado.appendingPathComponent(n)
            if puesta { FileManager.default.createFile(atPath: f.path, contents: Data()) } else { try? FileManager.default.removeItem(at: f) }
        }
        func hay(_ n: String) -> Bool { FileManager.default.fileExists(atPath: estado.appendingPathComponent(n).path) }
        let nube = estado.appendingPathComponent("casa/Library/Mobile Documents/com~apple~CloudDocs")
        v.elegirDestino = { nombre in
            anotar("pidioGuardar", nombre)
            // «falla» points the save panel at a folder that does not exist, so the real exporter fails.
            if hay("falla") { return estado.appendingPathComponent("no-existe/\(nombre)") }
            return (hay("nube") ? nube : estado.appendingPathComponent("salida")).appendingPathComponent(nombre)
        }
        v.elegirOrigen = { anotar("pidioOrigen", "si"); return estado.appendingPathComponent(hay("ilegible") ? "origen-malo.zip" : hay("carpeta") ? "origen-carpeta" : hay("ajustes") ? "origen-ajustes.zip" : "origen.zip") }
        func clic(_ id: String) async { _ = await js("document.getElementById('\(id)').click()"); try? await Task.sleep(nanoseconds: 1_500_000_000) }
        func corridas() -> [String] { ((try? String(contentsOf: estado.appendingPathComponent("datos.log"), encoding: .utf8)) ?? "").split(separator: "\n").map(String.init) }
        func preguntas() -> [String] { (registro["preguntas"] as? [String]) ?? [] }
        func avisos() -> [String] { (registro["avisos"] as? [String]) ?? [] }
        func cuerpos() -> [String] { (registro["cuerpos"] as? [String]) ?? [] }
        func argumentos() -> [String] { ((try? String(contentsOf: estado.appendingPathComponent("argumentos.log"), encoding: .utf8)) ?? "").split(separator: "\n").map(String.init) }
        func enRegistro() async -> Bool { await esperar(40) { !v.cambiandoVersion && !v.trabajandoDatos && v.inicio != nil && v.web.url?.path == "/registro" && !v.web.isLoading } }
        func sinTrabajo() async -> Bool { await esperar(40) { !v.trabajandoDatos } }
        registro["cargo"] = await cargada("Inicio")
        v.web.load(URLRequest(url: v.urlDe("/registro")!))
        registro["cargoRegistro"] = await cargada("Registro")
        // Whatever is not a click of the person on the main page asks for nothing.
        _ = await js("location.href='finco-ventana:exportar'")
        try? await Task.sleep(nanoseconds: 500_000_000)
        _ = await esperar { await js("document.getElementById('marco').contentDocument.getElementById('dentro') ? 'si' : 'no'") == "si" }
        _ = await js("document.getElementById('marco').contentDocument.getElementById('dentro').click()")
        try? await Task.sleep(nanoseconds: 700_000_000)
        registro["sinClicNoPide"] = (registro["pidioGuardar"] == nil) && registro["pidioOrigen"] == nil && corridas().isEmpty
        // The synthetic tree holds data to export.
        bandera("en-uso", true)
        // A folder that does not sync: it runs without asking, and says «iguales a tu libro».
        _ = await js("1")
        let antesAL = avisos().count
        await clic("exp")
        _ = await sinTrabajo()
        registro["exportoLimpio"] = avisos().count == antesAL + 1 && (avisos().last ?? "").hasPrefix("Exporté tus datos") && corridas().filter { $0.hasPrefix("sub=aviso") || $0.hasPrefix("sub=exportar") } == ["sub=aviso-destino servidor-escuchando=si", "sub=exportar servidor-escuchando=si"] && preguntas().isEmpty
        registro["avisoExporto"] = avisos().last ?? ""
        registro["autorizadaLibre"] = argumentos().last ?? ""
        // A syncing folder: with «no» nothing is written; with «sí» it is exported.
        bandera("nube", true)
        let antesN = corridas().count, avisosN = avisos().count, preguntasN = preguntas().count
        respuestas = [false]; await clic("exp")
        _ = await sinTrabajo()
        registro["nubeNoExporta"] = corridas().dropFirst(antesN).map { $0.prefix(14) } == ["sub=aviso-dest"] && preguntas().dropFirst(preguntasN).count == 1 && preguntas().last?.contains("iCloud Drive") == true && !avisos().dropFirst(avisosN).contains { $0.hasPrefix("Exporté tus datos") }
        // The «sí» is its own attempt: it must ask again, run the export and announce its own success.
        let antesS = corridas().count, avisosS = avisos().count, preguntasS = preguntas().count
        respuestas = [true]; await clic("exp")
        _ = await sinTrabajo()
        registro["nubeSiExporta"] = preguntas().dropFirst(preguntasS).count == 1 && preguntas().last?.contains("iCloud Drive") == true && corridas().dropFirst(antesS).last == "sub=exportar servidor-escuchando=si" && avisos().count == avisosS + 1 && (avisos().last ?? "").hasPrefix("Exporté tus datos")
        // What the person approved travels with the export: the service for a syncing folder, `-` for a free one.
        registro["autorizadaNube"] = argumentos().last ?? ""
        bandera("nube", false)
        // If the warning cannot be checked, the clear zip is NOT saved: no `exportar` runs, and the person is told.
        bandera("aviso-falla", true)
        let antesF = corridas().count, avisosF = avisos().count
        await clic("exp")
        _ = await sinTrabajo()
        registro["avisoFallaNoExporta"] = corridas().dropFirst(antesF).map { $0.prefix(14) } == ["sub=aviso-dest"] && avisos().count == avisosF + 1
        registro["textoAvisoFalla"] = avisos().last ?? ""
        bandera("aviso-falla", false)
        // An export that fails says it with the program's own sentence.
        bandera("falla", true); await clic("exp"); _ = await sinTrabajo(); bandera("falla", false)
        registro["avisoFallaExport"] = avisos().last ?? ""
        // «Paquete para tu contador»: the link names the year and the person; the window offers finco-contador-AAAA.zip in
        // the same save panel, asks the same question about a syncing folder, and hands the approved service, the year and
        // the person to the real `datos contador`. A link whose year it cannot read asks for nothing.
        bandera("contador", true)
        func pedidosDeGuardar() -> [String] { (registro["pidioGuardar"] as? [String]) ?? [] }
        let antesK = corridas().count, avisosK = avisos().count, guardarK = pedidosDeGuardar().count
        await clic("cont-malo")
        _ = await sinTrabajo()
        registro["contadorMaloNoPide"] = corridas().count == antesK && avisos().count == avisosK && pedidosDeGuardar().count == guardarK
        await clic("cont")
        _ = await sinTrabajo()
        registro["contadorGuardo"] = pedidosDeGuardar().last == "finco-contador-2025.zip" && Array(corridas().dropFirst(antesK)) == ["sub=aviso-destino servidor-escuchando=si", "sub=contador servidor-escuchando=si"] && avisos().count == avisosK + 1 && (avisos().last ?? "").hasPrefix("Guardé el paquete de 2025 para Ana")
        registro["avisoContador"] = avisos().last ?? ""
        registro["argumentosContador"] = argumentos().last ?? ""
        registro["contadorEnSalida"] = FileManager.default.fileExists(atPath: estado.appendingPathComponent("salida/finco-contador-2025.zip").path)
        // A syncing folder answered «no»: only the check ran, and nothing is in the cloud folder.
        bandera("nube", true)
        let antesKN = corridas().count, preguntasKN = preguntas().count
        respuestas = [false]; await clic("cont")
        _ = await sinTrabajo()
        registro["contadorNubeNo"] = Array(corridas().dropFirst(antesKN)) == ["sub=aviso-destino servidor-escuchando=si"] && preguntas().count == preguntasKN + 1 && preguntas().last?.contains("iCloud Drive") == true && !FileManager.default.fileExists(atPath: nube.appendingPathComponent("finco-contador-2025.zip").path)
        bandera("nube", false); bandera("contador", false)
        // Importing with no previous data: one «sí»; finco shuts down BEFORE importing and returns to «Tu registro».
        bandera("en-uso", false)
        let antesI = corridas().count, antesP = preguntas().count, antesAI = avisos().count
        respuestas = [true]; await clic("imp")
        registro["importoLimpio"] = await enRegistro()
        registro["corridasImportar"] = Array(corridas().dropFirst(antesI))
        registro["preguntasImportar"] = Array(preguntas().dropFirst(antesP))
        // The preview the person confirmed: what it said (count, version, whether the source's own fingerprints were checked).
        registro["cuerpoVistaPrevia"] = cuerpos().dropFirst(antesP).first ?? ""
        registro["avisoImporto"] = avisos().last ?? ""
        // «Back in Tu registro» is not enough: the program must have said it imported, after inspecting and then importing.
        registro["importoDeVerdad"] = avisos().count == antesAI + 1 && (avisos().last ?? "").hasPrefix("Importé tus datos") && registro["corridasImportar"] as? [String] == ["sub=inspeccionar servidor-escuchando=si", "sub=importar servidor-escuchando=no"]
        // A fresh install holds only the empty ledger its first open made: that is not data in use, so one «sí» imports and
        // no .zip of it is saved. A second question would be answered «no» and import nothing.
        bandera("primera-vez", true)
        let antesPV = corridas().count, antesPVQ = preguntas().count, antesPVA = avisos().count
        respuestas = [true]; await clic("imp")
        let volvioPV = await enRegistro()
        registro["preguntasPrimeraVez"] = Array(preguntas().dropFirst(antesPVQ))
        registro["primeraVezUnSi"] = volvioPV && preguntas().count == antesPVQ + 1 && Array(corridas().dropFirst(antesPV)) == ["sub=inspeccionar servidor-escuchando=si", "sub=importar servidor-escuchando=no"] && avisos().count == antesPVA + 1 && (avisos().last ?? "").hasPrefix("Importé tus datos")
        registro["primeraVezSinRespaldo"] = !FileManager.default.fileExists(atPath: estado.appendingPathComponent("arbol/antes-de-importar").path)
        bandera("primera-vez", false)
        // With data already in use: the second «no» imports nothing.
        bandera("en-uso", true)
        let antesD = corridas().count, antesQ = preguntas().count, antesAD = avisos().count
        respuestas = [true, false]; await clic("imp")
        let volvioNo = await enRegistro()
        registro["corridasSegundoNo"] = Array(corridas().dropFirst(antesD))
        registro["preguntasSegundoNo"] = Array(preguntas().dropFirst(antesQ))
        registro["segundoNoSinPuntero"] = !FileManager.default.fileExists(atPath: estado.appendingPathComponent("arbol/hogar-actual").path)
        registro["segundoNoImporta"] = volvioNo && preguntas().count == antesQ + 2 && (registro["corridasSegundoNo"] as? [String]) == ["sub=inspeccionar servidor-escuchando=si"] && !avisos().dropFirst(antesAD).contains { $0.hasPrefix("Importé tus datos") }
        let antesE = corridas().count, antesQE = preguntas().count, antesAE = avisos().count
        respuestas = [true, true]; await clic("imp")
        let volvioSi = await enRegistro()
        registro["corridasSegundoSi"] = Array(corridas().dropFirst(antesE))
        registro["segundoSiImporta"] = volvioSi && preguntas().count == antesQE + 2 && (registro["corridasSegundoSi"] as? [String]) == ["sub=inspeccionar servidor-escuchando=si", "sub=importar servidor-escuchando=no"] && avisos().count == antesAE + 1 && (avisos().last ?? "").hasPrefix("Importé tus datos")
        registro["segundoSiUnidad"] = FileManager.default.fileExists(atPath: estado.appendingPathComponent("arbol/hogar-actual").path)
        registro["avisoSegundoSi"] = avisos().last ?? ""
        bandera("en-uso", false)
        // A folder with its fingerprint list is the other kind of source: same preview, same single «sí».
        bandera("carpeta", true)
        let antesC = corridas().count, antesCP = preguntas().count, antesAC = avisos().count
        respuestas = [true]; await clic("imp")
        registro["importoCarpeta"] = await enRegistro()
        registro["corridasCarpeta"] = Array(corridas().dropFirst(antesC))
        registro["cuerpoCarpeta"] = cuerpos().dropFirst(antesCP).first ?? ""
        // A notice of its own: the zip's «Importé…» that came before must not satisfy it.
        registro["importoCarpetaDeVerdad"] = avisos().count == antesAC + 1 && (avisos().last ?? "").hasPrefix("Importé tus datos") && (registro["corridasCarpeta"] as? [String]) == ["sub=inspeccionar servidor-escuchando=si", "sub=importar servidor-escuchando=no"]
        bandera("carpeta", false)
        // The backup of a home with settings and no ledger, restored over an install in use: the preview says so, the
        // second «no» changes nothing and the second «sí» restores it.
        bandera("ajustes", true); bandera("en-uso", true)
        let antesAjD = corridas().count, antesAjA = avisos().count, antesAjC = cuerpos().count
        respuestas = [true, false]; await clic("imp")
        let volvioAjNo = await enRegistro()
        registro["ajustesCuerpo"] = cuerpos().dropFirst(antesAjC).first ?? ""
        registro["ajustesSegundoNo"] = volvioAjNo && (registro["ajustesCuerpo"] as? String)?.contains("No trae libro") == true && Array(corridas().dropFirst(antesAjD)) == ["sub=inspeccionar servidor-escuchando=si"] && avisos().count == antesAjA
        let antesAjE = corridas().count, antesAjB = avisos().count
        respuestas = [true, true]; await clic("imp")
        let volvioAjSi = await enRegistro()
        registro["ajustesSegundoSi"] = volvioAjSi && Array(corridas().dropFirst(antesAjE)) == ["sub=inspeccionar servidor-escuchando=si", "sub=importar servidor-escuchando=no"] && avisos().count == antesAjB + 1 && (avisos().last ?? "").hasPrefix("Importé tus datos")
        bandera("ajustes", false); bandera("en-uso", false)
        // A source that does not pass the judgement is said and shuts nothing down.
        bandera("ilegible", true)
        let antesL = corridas().count
        await clic("imp")
        _ = await sinTrabajo()
        registro["ilegible"] = Array(corridas().dropFirst(antesL))
        registro["avisoIlegible"] = avisos().last ?? ""
        bandera("ilegible", false)
        registro["siguePresente"] = v.web.url?.path == "/registro" && !v.cambiandoVersion
        // A recovery that stays pending, in its two answers of the REAL importer (see importar-a-medias.mjs): the window says the
        // importer's own sentence without «No importé tus datos», stays on the «a medias» page, does not reopen finco, and keeps
        // not reopening it when the person comes back (focus, Dock click, reload) or tries to change version. A failure of any of it ends the run non-zero.
        var fallos: [String] = []
        // «Borrar la copia anterior»: the window acts only while its page draws the link that exists for who administers; with
        // the link gone it says so and runs no program. (The confirmed single-copy deletion itself is the Node suite's.)
        let antesBC = corridas().count, avisosBC = avisos().count
        _ = await js("document.querySelector('[data-borrar-copia]')?.remove()")
        v.borrarCopiaAnterior()
        _ = await sinTrabajo()
        let sinEnlaceBien = avisos().count == avisosBC + 1 && (avisos().last ?? "").hasPrefix("Sólo quien administra") && corridas().count == antesBC
        registro["borrarSinEnlaceBien"] = sinEnlaceBien
        if !sinEnlaceBien { fallos.append("borrarSinEnlace") }
        // The button's flow with the link present, against a stand-in for `copias` and `borrar-copia` (the real deletion is the Node suite's):
        // the question names the first copy and says another stays; «no» runs nothing; a «sí» after the link went while the question was open
        // runs nothing and leaves one notice; a «sí» with the link runs `borrar-copia` once with the first id and says it was done.
        bandera("copias-falsas", true)
        func flujoDelBoton(_ si: Bool, quitandoElEnlace: Bool) async -> (preguntas: [String], cuerpos: [String], corridas: [String], avisos: [String], argumentos: [String]) {
            // Loading the URL the page already shows keeps «Registro» as the title until the new document replaces the old one, which a
            // step before may have left without the link: wait for a document that does not carry the mark set on the old one.
            _ = await js("window.__documentoViejo = true")
            v.web.load(URLRequest(url: v.urlDe("/registro")!))
            _ = await esperar { await js("window.__documentoViejo === undefined && document.title") == "Registro" }
            let p0 = preguntas().count, c0 = cuerpos().count, r0 = corridas().count, a0 = avisos().count, g0 = argumentos().count
            respuestas = [si]
            mientrasPregunta = quitandoElEnlace ? { v.web.evaluateJavaScript("document.querySelector('[data-borrar-copia]')?.remove()", completionHandler: nil) } : nil
            v.borrarCopiaAnterior()
            _ = await sinTrabajo()
            mientrasPregunta = nil
            return (Array(preguntas().dropFirst(p0)), Array(cuerpos().dropFirst(c0)), Array(corridas().dropFirst(r0)), Array(avisos().dropFirst(a0)), Array(argumentos().dropFirst(g0)))
        }
        let pregunta = "¿Borrar la copia anterior de tu hogar?"
        let cancela = await flujoDelBoton(false, quitandoElEnlace: false)
        let nombraLaPrimera = cancela.cuerpos.first?.contains("3 mar 2026") == true && cancela.cuerpos.first?.contains("Queda otra copia") == true
        let cancelaBien = cancela.preguntas == [pregunta] && nombraLaPrimera && cancela.corridas.count == 1 && cancela.corridas[0].hasPrefix("sub=copias") && cancela.avisos.isEmpty && cancela.argumentos.isEmpty
        registro["borrarCancelaBien"] = cancelaBien
        if !cancelaBien { fallos.append("borrarCancela") }
        let sinEnlaceAlConfirmar = await flujoDelBoton(true, quitandoElEnlace: true)
        let sinEnlaceBien2 = sinEnlaceAlConfirmar.preguntas == [pregunta] && sinEnlaceAlConfirmar.corridas.count == 1 && sinEnlaceAlConfirmar.corridas[0].hasPrefix("sub=copias") && sinEnlaceAlConfirmar.avisos.count == 1 && sinEnlaceAlConfirmar.avisos[0].hasPrefix("Sólo quien administra") && sinEnlaceAlConfirmar.argumentos.isEmpty
        registro["borrarSinEnlaceAlConfirmarBien"] = sinEnlaceBien2
        if !sinEnlaceBien2 { fallos.append("borrarSinEnlaceAlConfirmar") }
        let confirma = await flujoDelBoton(true, quitandoElEnlace: false)
        let confirmaBien = confirma.preguntas == [pregunta] && confirma.corridas.count == 2 && confirma.corridas[0].hasPrefix("sub=copias") && confirma.corridas[1].hasPrefix("sub=borrar-copia") && confirma.argumentos == ["borrar-copia 00000000-0000-4000-8000-0000000000a1"] && confirma.avisos == ["Borré la copia anterior de tu hogar."]
        registro["borrarConfirmaBien"] = confirmaBien
        if !confirmaBien { fallos.append("borrarConfirma") }
        bandera("copias-falsas", false)
        for (caso, clave) in [("activo", "recuperacionActiva"), ("indeterminado", "recuperacionIndeterminada")] {
            // Each case starts as a window that never saw a pending closing, with the server up (the harness's stand-in for a new session).
            v.cierreDeImportacionPendiente = false
            volver()
            _ = await cargada("Inicio")
            v.web.load(URLRequest(url: v.urlDe("/registro")!))
            _ = await cargada("Registro")
            let base = v.inicio.map { u -> URL in var c = URLComponents(url: u, resolvingAgainstBaseURL: false)!; c.path = "/"; c.query = nil; return c.url! }!
            bandera("en-uso", true); bandera("recuperacion-\(caso)", true)
            let antesR = corridas().count, antesRA = avisos().count
            respuestas = [true, true]; await clic("imp")
            _ = await esperar(40) { !v.trabajandoDatos && !v.cambiandoVersion }
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            let aviso = avisos().last ?? ""
            let corridasDelCaso = Array(corridas().dropFirst(antesR))
            // The importer's own sentence, as the fake `datos` kept it when it printed it.
            let impreso = (try? Data(contentsOf: URL(fileURLWithPath: entorno["FC_ESTADO_VERSION"]! + "/salida-recuperacion.json"))).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            let esperado = (impreso?["texto"] as? String) ?? ""
            // Each case says its own thing: the confirmed activation claims the imported household, the undecided one claims none.
            let propio = caso == "activo" ? esperado.hasPrefix("El hogar importado está activo") : esperado.hasPrefix("No pude confirmar qué hogar quedó activo.") && !esperado.contains("está activo")
            var ok = !esperado.isEmpty && propio && avisos().count == antesRA + 1 && aviso == esperado && !aviso.contains("No importé tus datos")
                && corridasDelCaso == ["sub=inspeccionar servidor-escuchando=si", "sub=importar servidor-escuchando=no"]
            var tras: [[String: Any]] = []
            // The state after the import and after each way the person comes back, taken once and judged together: the action
            // really dispatched, the heading and the detail exactly, the server still down and no second notice.
            for accion in ["importar", "volver", "dock", "recargar"] {
                var despachada = true
                switch accion {
                case "volver": volver()
                case "dock": despachada = v.applicationShouldHandleReopen(NSApp, hasVisibleWindows: true)
                case "recargar": despachada = pulsar("Recargar")
                default: break
                }
                try? await Task.sleep(nanoseconds: 3_000_000_000)
                let titulo = await js("document.querySelector('main h1')?.textContent ?? ''")
                let detalle = await js("document.querySelector('main p')?.textContent ?? ''")
                let caido = !(await vivo(base))
                let sinOtroAviso = avisos().count == antesRA + 1
                tras.append(["accion": accion, "despachada": despachada, "titulo": titulo, "detalle": detalle, "servidorCaido": caido, "avisos": avisos().count - antesRA])
                ok = ok && despachada && caido && sinOtroAviso && titulo == "Importación por cerrar" && detalle == esperado
            }
            // Changing version during the pending closing, with a version offered and a previous one saved: AppKit's own update leaves
            // «Volver a la versión anterior…» disabled, and forcing it or installing the offer asks no question, shows no notice,
            // starts no change and no server.
            try? #"{"estado":"lista","version":"v1.2","actual":"v1.1","puede_volver":true}"#.write(toFile: entorno["FC_ESTADO_VERSION"]! + "/oferta.json", atomically: true, encoding: .utf8)
            v.buscarVersion()
            let hayOferta = await esperar(20) { v.oferta?.version == "v1.2" && !v.buscando }
            let cambiosAntes = (try? String(contentsOf: URL(fileURLWithPath: entorno["FC_ESTADO_VERSION"]! + "/cambiar.log"), encoding: .utf8)) ?? ""
            let preguntasAntes = preguntas().count, avisosAntes = avisos().count
            NSApp.mainMenu?.items.forEach { $0.submenu?.update() }
            let noDisponible = items().first(where: { $0.title == "Volver a la versión anterior…" }).map { !$0.isEnabled } ?? false
            _ = pulsar("Volver a la versión anterior…")
            v.instalarOferta()
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            let cambiosDespues = (try? String(contentsOf: URL(fileURLWithPath: entorno["FC_ESTADO_VERSION"]! + "/cambiar.log"), encoding: .utf8)) ?? ""
            let caidoTrasVolver = !(await vivo(base))
            let sinPreguntas = preguntas().count == preguntasAntes && avisos().count == avisosAntes
            tras.append(["accion": "version", "ofertaLista": hayOferta, "menuNoDisponible": noDisponible, "sinPreguntasNiAvisos": sinPreguntas, "cambiosIguales": cambiosAntes == cambiosDespues, "servidorCaido": caidoTrasVolver, "cambiando": v.cambiandoVersion])
            ok = ok && hayOferta && noDisponible && sinPreguntas && cambiosAntes == cambiosDespues && caidoTrasVolver && !v.cambiandoVersion
            registro[clave] = ["aviso": aviso, "esperado": esperado, "corridas": corridasDelCaso, "despues": tras] as [String: Any]
            registro[clave + "Bien"] = ok
            if !ok { fallos.append(clave) }
            bandera("recuperacion-\(caso)", false)
        }
        registro["recuperacionFallos"] = fallos
        if !fallos.isEmpty { _ = v.applicationShouldTerminate(NSApp); imprimirYSalir(1) }
        _ = v.applicationShouldTerminate(NSApp)
        imprimirYSalir()
    case "tras-cambio":
        // La ventana que la anterior relanzó desde el paquete rehecho: abre en «Novedades» y dice lo que pasó.
        registro["enNovedades"] = await enRuta("/novedades", 30)
        imprimirYSalir()
    case "rehacer-real":
        // Relaunch the changed bundle only after the previous window has released the server.
        registro["cargo"] = await cargada("Inicio")
        _ = await esperar(20) { v.oferta?.lista == true }
        _ = await ir("Novedades", "/novedades")
        respuestas = [true]
        _ = await js("document.getElementById('inst').click()")
        registro["pidioSalir"] = await esperar(600) { (registro["pidioSalir"] as? Bool) == true }
        registro["cambiandoAlSalir"] = v.cambiandoVersion
        // Mientras este proceso vive, el finco rehecho no arranca.
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        let pgrep = Process()
        pgrep.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
        pgrep.arguments = ["-f", "--", entorno["FC_EJECUTABLE"]! + " --tras-cambio"]
        pgrep.standardOutput = FileHandle.nullDevice
        try? pgrep.run(); pgrep.waitUntilExit()
        registro["nadieMientrasVive"] = pgrep.terminationStatus == 1
        imprimirYSalir()
    case "arranque-unico":
        registro["cargo"] = await cargada("Inicio")
        let base = v.inicio.map { u -> URL in var c = URLComponents(url: u, resolvingAgainstBaseURL: false)!; c.path = "/"; c.query = nil; return c.url! }!
        // El reloj apaga el servidor; mientras la ventana lo reabre (tarda 2 s), se pulsa ⌘R varias veces.
        let apagar = Process(); apagar.executableURL = URL(fileURLWithPath: args[3]); try? apagar.run(); apagar.waitUntilExit()
        registro["sinServidor"] = await esperar(10) { !(await vivo(base)) }
        volver()
        _ = await esperar(10) { v.iniciando }
        for _ in 0..<3 { _ = pulsar("Recargar"); try? await Task.sleep(nanoseconds: 200_000_000) }
        registro["volvio"] = await cargada("Inicio")
        try? await Task.sleep(nanoseconds: 3_000_000_000)
        registro["arranques"] = ((try? String(contentsOfFile: ProcessInfo.processInfo.environment["FC_ARRANQUES"] ?? "", encoding: .utf8)) ?? "").split(separator: "\n").count
        imprimirYSalir()
    case "enlaces":
        registro["cargo"] = await cargada("Inicio")
        for id in ["ext", "mail", "script", "interno"] {
            _ = await js("document.getElementById('\(id)').click()")
            try? await Task.sleep(nanoseconds: 600_000_000)
        }
        registro["urlTrasInterno"] = v.web.url?.path ?? ""
        registro["tituloTrasInterno"] = await js("document.title")
        imprimirYSalir()
    case "copiar":
        // «Copiar enlace» de «Aparatos»: sólo la dirección de entrada de un teléfono y sólo con un clic de la persona.
        registro["cargo"] = await cargada("Inicio")
        v.web.load(URLRequest(url: v.urlDe("/aparatos")!))
        registro["cargoAparatos"] = await cargada("Aparatos")
        for id in ["ok", "otra-ruta", "esquema"] {
            _ = await js("document.getElementById('\(id)').click()")
            try? await Task.sleep(nanoseconds: 500_000_000)
        }
        _ = await esperar { await js("document.getElementById('marco').contentDocument.getElementById('dentro') ? 'si' : 'no'") == "si" }
        _ = await js("document.getElementById('marco').contentDocument.getElementById('dentro').click()")
        try? await Task.sleep(nanoseconds: 500_000_000)
        registro["tituloTrasCopiar"] = v.window.title
        imprimirYSalir()
    case "descarga":
        let destino = carpeta.appendingPathComponent("guardado.pdf")
        registro["cargo"] = await cargada("Inicio")
        _ = await js("document.getElementById('adj').click()")
        registro["guardo"] = await esperar { (try? String(contentsOf: destino, encoding: .utf8)) == "%PDF-1.4 sintetico" }
        registro["siguePagina"] = await js("document.title")
        registro["restos"] = ((try? FileManager.default.contentsOfDirectory(atPath: carpeta.path)) ?? []).filter { $0.contains(".finco-") }
        imprimirYSalir()
    case "subida":
        registro["cargo"] = await cargada("Inicio")
        _ = await js("document.getElementById('arch').click()")
        try? await Task.sleep(nanoseconds: 800_000_000)
        _ = await js("document.getElementById('enviar').click()")
        registro["subio"] = await esperar { await js("document.getElementById('out')?.textContent ?? ''") == "subir.pdf:contenido-ok" }
        imprimirYSalir()
    case "marco-guardar":
        registro["cargo"] = await cargada("Inicio")
        v.window.setFrame(NSRect(x: 140, y: 160, width: 910, height: 640), display: true)
        try? await Task.sleep(nanoseconds: 500_000_000)
        registro["guardado"] = UserDefaults.standard.string(forKey: "NSWindow Frame \(nombreMarco)") ?? ""
        imprimirYSalir()
    case "volver-sin-servidor":
        // The server never comes up (`servidor-roto.sh` exits without a link) while a previous version is saved: the
        // failure sheet offers going back, and so does the finco menu, with no server and no network at any point.
        let estado = URL(fileURLWithPath: entorno["FC_ESTADO_VERSION"]!)
        func oferta(_ json: String) { try! json.write(to: estado.appendingPathComponent("oferta.json"), atomically: true, encoding: .utf8) }
        func registroCambios() -> [String] { ((try? String(contentsOf: estado.appendingPathComponent("cambiar.log"), encoding: .utf8)) ?? "").split(separator: "\n").map(String.init) }
        func lista(_ clave: String) -> [String] { (registro[clave] as? [String]) ?? [] }
        func relanzado(_ n: Int) async -> Bool { await esperar(40) { lista("relanzos").count == n && !v.cambiandoVersion } }
        // Every relaunch starts the broken server stand-in again, which presents its own failure a moment later: wait until
        // none arrives for two seconds, so the next step reads only the failure it caused.
        func calmar() async {
            var antes = -1
            while antes != lista("fallos").count { antes = lista("fallos").count; try? await Task.sleep(nanoseconds: 2_000_000_000) }
        }
        // With real sheets: wait for the relaunch's own failure sheet and end it without quitting, so exactly one is up later.
        func despejarHoja() async {
            if await esperar(15, { v.window.attachedSheet != nil }), let hoja = v.window.attachedSheet { v.hojaDeFalloSoltada = true; v.window.endSheet(hoja) }
            try? await Task.sleep(nanoseconds: 1_000_000_000)
        }
        _ = await esperar(40) { !lista("fallos").isEmpty }
        registro["ofreceVolverAlFallar"] = v.ofreceVolverEnFallo
        registro["textoFallo"] = lista("fallos").first ?? ""
        registro["menuTieneVolver"] = items().contains { $0.title == "Volver a la versión anterior…" }
        registro["servidorNuncaVivo"] = v.inicio == nil
        // Nothing saved: the menu item only says why, and nothing runs.
        oferta(#"{"estado":"al-dia","version":null,"actual":"v1.1","puede_volver":false}"#)
        registro["pulsoSinAnterior"] = pulsar("Volver a la versión anterior…")
        _ = await esperar(20) { lista("avisos").last == Versiones.sinAnterior }
        registro["avisoSinAnterior"] = lista("avisos").last ?? ""
        registro["cambiosSinAnterior"] = registroCambios()
        // A saved version whose data must be restored: the menu runs the go-back with BOTH confirmations.
        oferta(#"{"estado":"al-dia","version":null,"actual":"v1.1","puede_volver":true}"#)
        FileManager.default.createFile(atPath: estado.appendingPathComponent("esquema").path, contents: Data())
        respuestas = [true, true]
        registro["pulsoConAnterior"] = pulsar("Volver a la versión anterior…")
        registro["volvioDesdeMenu"] = await relanzado(1)
        registro["preguntasMenu"] = lista("preguntas")
        registro["cambiosMenu"] = registroCambios()
        // The same go-back from the failure sheet's second button.
        oferta(#"{"estado":"al-dia","version":null,"actual":"v1.1","puede_volver":true}"#)
        respuestas = [true, true]
        v.volverDesdeFallo()
        registro["volvioDesdeFallo"] = await relanzado(2)
        registro["cambiosTotales"] = registroCambios()
        await calmar()
        // A failure with no saved version offers nothing to go back to: the body carries no go-back sentence.
        oferta(#"{"estado":"al-dia","version":null,"actual":"v1.1","puede_volver":false}"#)
        v.fallado = false
        v.buscarVersion(); _ = await esperar(20) { !v.buscando && v.oferta?.puedeVolver == false }
        let antesFallos = lista("fallos").count
        v.fallo("finco no volvió a encender.")
        _ = await esperar(40) { lista("fallos").count > antesFallos }
        registro["ofreceVolverSinAnterior"] = v.ofreceVolverEnFallo
        registro["textoFalloSinAnterior"] = lista("fallos").last ?? ""
        // The harness normally replaces the failure sheet. Here the real one attaches, and the menu's go-back must end it
        // without quitting finco, ask its confirmations, and bring the sheet back when it stops at a message.
        await calmar()
        v.mostrarFallo = nil
        oferta(#"{"estado":"al-dia","version":null,"actual":"v1.1","puede_volver":true}"#)
        v.buscarVersion(); _ = await esperar(20) { !v.buscando && v.oferta?.puedeVolver == true }
        v.fallado = false
        v.fallo("finco no volvió a encender.")
        _ = await esperar(40) { v.window.attachedSheet != nil }
        registro["hojaReal"] = v.window.attachedSheet != nil
        respuestas = [true, true]
        registro["pulsoConHoja"] = pulsar("Volver a la versión anterior…")
        // Read right after the press, before the relaunch's own failure can attach another sheet.
        registro["hojaSoltada"] = v.window.attachedSheet == nil
        registro["volvioConHoja"] = await relanzado(3)
        await despejarHoja()
        oferta(#"{"estado":"al-dia","version":null,"actual":"v1.1","puede_volver":false}"#)
        v.buscarVersion(); _ = await esperar(20) { !v.buscando && v.oferta?.puedeVolver == false }
        v.fallado = false
        v.fallo("finco no volvió a encender.")
        _ = await esperar(40) { v.window.attachedSheet != nil }
        _ = pulsar("Volver a la versión anterior…")
        _ = await esperar(40) { lista("avisos").last == Versiones.sinAnterior }
        registro["avisoConHoja"] = lista("avisos").last ?? ""
        // The failure sheet is back after the message, so the reason and «Cerrar» are not lost.
        registro["hojaVuelve"] = await esperar(40) { v.window.attachedSheet != nil }
        if let hoja = v.window.attachedSheet { v.hojaDeFalloSoltada = true; v.window.endSheet(hoja) }
        v.mostrarFallo = { anotar("fallos", $0) }
        // The window says why a refused version was refused, one sentence per refusal code of the new checks.
        oferta(#"{"estado":"lista","version":"v1.2","actual":"v1.1","puede_volver":true}"#)
        v.buscarVersion(); _ = await esperar(20) { !v.buscando && v.oferta?.version == "v1.2" }
        for codigo in ["version-ensayo-migracion", "version-ensayo-arranque", "version-no-abrio-hogar"] {
            try! codigo.write(to: estado.appendingPathComponent("fallo"), atomically: true, encoding: .utf8)
            let antes = lista("avisos").count
            respuestas = [true]
            v.cambiarVersion(["instalar", "v1.2"], version: "v1.2", volver: false)
            _ = await esperar(40) { lista("avisos").count > antes && !v.cambiandoVersion }
            anotar("avisosRechazo", lista("avisos").last ?? "")
        }
        imprimirYSalir()
    case "atras":
        // Back and Forward to pages drawn before «Ocultar montos» changed: each page counts its visits, and both buttons
        // must ask the server again (visit 2) instead of showing the copy WebKit kept in its back-forward cache (still 1).
        registro["cargo"] = await cargada("Inicio")
        _ = await js("document.getElementById('interno').click()")
        registro["segunda"] = await cargada("Segunda")
        registro["atras"] = pulsar("Atrás")
        registro["volvio"] = await paginaCon("Inicio", "visitas", "2")
        registro["visitasInicio"] = await textoDe("visitas")
        registro["adelante"] = pulsar("Adelante")
        registro["avanzo"] = await paginaCon("Segunda", "visitas", "2")
        registro["visitasSegunda"] = await textoDe("visitas")
        imprimirYSalir()
    case "atras-formulario":
        // Back to a form's result brings its section's page (Inicio, visit 2) and never sends the form again (still 1
        // POST), even from the entry that an in-page link on the result added. Recargar on a result opens that page too
        // (visit 4) instead of sending the form again, even when Inicio was last opened at an address with a fragment,
        // as Back or a reload can leave it.
        let marcada = "String(!!(history.state && history.state.fincoFormulario))"
        registro["cargo"] = await cargada("Inicio")
        _ = await js("document.querySelector('#formulario button').click()")
        registro["resultado"] = await paginaCon("Resultado", "envios", "1")
        registro["marcado"] = await esperar(5) { await js(marcada) == "true" }
        _ = await js("document.getElementById('ancla').click()")
        registro["anclaMarcada"] = await esperar(5) { let h = await js("location.hash"); let m = await js(marcada); return h == "#abajo" && m == "true" }
        _ = await js("document.getElementById('interno').click()")
        registro["segunda"] = await cargada("Segunda")
        registro["atras"] = pulsar("Atrás")
        registro["volvio"] = await paginaCon("Inicio", "visitas", "2")
        registro["enviosTrasAtras"] = await textoDe("envios")
        _ = await js("location.assign('/segunda')")
        _ = await cargada("Segunda")
        _ = await js("location.assign('/#abajo')")
        registro["conAncla"] = await esperar { let t = await js("document.title"); let h = await js("location.hash"); return t == "Inicio" && h == "#abajo" }
        _ = await js("document.querySelector('#formulario button').click()")
        registro["resultado2"] = await paginaCon("Resultado", "envios", "2")
        registro["recargar"] = pulsar("Recargar")
        registro["recargo"] = await paginaCon("Inicio", "visitas", "4")
        registro["enviosTrasRecargar"] = await textoDe("envios")
        imprimirYSalir()
    case "marco-leer":
        registro["cargo"] = await cargada("Inicio")
        registro["tamano"] = "\(Int(v.window.frame.width))x\(Int(v.window.frame.height))"
        registro["posicion"] = "\(Int(v.window.frame.origin.x)),\(Int(v.window.frame.origin.y))"
        imprimirYSalir()
    case "hogares-cambiar":
        // «Abrir» in «Tus hogares»: the window asks `hogares` where the household lives, stops this server, and leaves the other
        // household's window to open once it quits. A household that cannot open, or a row out of range, changes nothing.
        let estado = URL(fileURLWithPath: entorno["FC_ESTADO_VERSION"]!)
        func llamadas() -> [String] { ((try? String(contentsOf: estado.appendingPathComponent("hogares.log"), encoding: .utf8)) ?? "").split(separator: "\n").map(String.init) }
        func clic(_ id: String) async { _ = await js("document.getElementById('\(id)').click()"); try? await Task.sleep(nanoseconds: 700_000_000) }
        registro["cargo"] = await cargada("Inicio")
        let base = v.inicio!
        v.web.load(URLRequest(url: v.urlDe("/hogares")!))
        _ = await cargada("Hogares")
        await clic("abrir-x")
        registro["filaFueraNoPide"] = llamadas().isEmpty
        await clic("abrir-1")
        _ = await esperar { !((registro["avisos"] as? [String]) ?? []).isEmpty && !v.cambiandoVersion }
        registro["sinTerminarSigueVivo"] = await vivo(base)
        registro["pidioSalirSinTerminar"] = registro["pidioSalir"] as? Bool ?? false
        await clic("abrir-2")
        _ = await esperar(30) { registro["pidioSalir"] as? Bool == true }
        registro["servidorTrasCambiar"] = await vivo(base)
        registro["llamadas"] = llamadas()
        imprimirYSalir()
    case "hogares-actualizar":
        // «Actualizar a vX»: after this household's own install, the window asks `hogares` to put the same version into the
        // others in turn, and says what happened in each, whether the install here worked or not.
        let estado = URL(fileURLWithPath: entorno["FC_ESTADO_VERSION"]!)
        func llamadas() -> [String] { ((try? String(contentsOf: estado.appendingPathComponent("hogares.log"), encoding: .utf8)) ?? "").split(separator: "\n").map(String.init) }
        func otro(_ linea: String) { try! (linea + "\n").write(to: estado.appendingPathComponent("otro-hogar"), atomically: true, encoding: .utf8) }
        func clic(_ id: String) async { _ = await js("document.getElementById('\(id)').click()"); try? await Task.sleep(nanoseconds: 700_000_000) }
        func listo() async -> Bool { await esperar(40) { !v.cambiandoVersion && !v.iniciando && v.inicio != nil && v.web.url?.path == "/novedades" && !v.web.isLoading && !v.buscando } }
        registro["cargo"] = await cargada("Inicio")
        _ = await esperar(20) { v.oferta?.lista == true }
        _ = await ir("Novedades", "/novedades")
        otro(#"{"nombre":"Casa padres sint","ok":true,"codigo":null}"#)
        respuestas = [true]; await clic("inst")
        _ = await esperar(40) { ((registro["relanzos"] as? [String]) ?? []).count == 1 }
        _ = await listo()
        registro["relanzoAmbos"] = (registro["relanzos"] as? [String])?.last ?? ""
        try! #"{"estado":"lista","version":"v1.2","actual":"v1.1","puede_volver":true}"#.write(to: estado.appendingPathComponent("oferta.json"), atomically: true, encoding: .utf8)
        v.buscarVersion(); _ = await esperar(20) { v.oferta?.version == "v1.2" && !v.buscando }
        otro(#"{"nombre":"Casa padres sint","ok":false,"codigo":"version-ensayo-migracion"}"#)
        FileManager.default.createFile(atPath: estado.appendingPathComponent("fallo").path, contents: Data("version-sin-conexion".utf8))
        respuestas = [true]; await clic("inst")
        _ = await esperar(40) { ((registro["avisos"] as? [String]) ?? []).contains { $0.hasPrefix("No se instaló v1.2") } }
        registro["avisoFalloAqui"] = (registro["avisos"] as? [String])?.last ?? ""
        registro["llamadas"] = llamadas()
        _ = v.applicationShouldTerminate(NSApp)
        imprimirYSalir()
    case "sin-enlace":
        _ = await esperar(40) { !((registro["fallos"] as? [String]) ?? []).isEmpty }
        imprimirYSalir()
    case "libro":
        // The Go menu follows the household's kind each page says (`Destino.cabeceraDelHogar`): a shared book's cards, sheets
        // and «Tu registro» at ⌘1 to ⌘4 and its «Aparatos», each opening its own page, and the finance destinations again once a page
        // says another kind.
        registro["cargo"] = await cargada("Inicio")
        registro["menuAntes"] = menuIr()
        registro["delLibroAntes"] = visiblesDelLibro()
        v.web.load(URLRequest(url: v.urlDe(Destino.destinosDelLibro[0].ruta)!))
        registro["cargoLibro"] = await enRuta(Destino.destinosDelLibro[0].ruta)
        registro["menuLibro"] = menuIr()
        registro["delLibro"] = visiblesDelLibro()
        var abiertas: [String] = []
        for d in Array(Destino.destinosDelLibro.reversed()) + Destino.sinEnlaceEnElLibro {
            _ = pulsar(d.nombre)
            _ = await esperar { await direccionCargada() == d.ruta }
            abiertas.append(direccionCargada())
        }
        registro["abiertas"] = abiertas
        v.web.load(URLRequest(url: v.urlDe("/tablero")!))
        registro["cargoTablero"] = await enRuta("/tablero")
        registro["menuDespues"] = menuIr()
        registro["delLibroDespues"] = visiblesDelLibro()
        imprimirYSalir()
    case "huella-lenta":
        // `servidor-huella.sh`: the household opens with a touch slower than the wait for the entry link, then finco serves.
        registro["cargo"] = await esperar(60) { await js("document.title") == "Inicio" }
        imprimirYSalir()
    case "huella-sin-entrada":
        // The same slow touch, then a server that never prints the entry link: the wait runs again once the household is open.
        let desde = Date()
        _ = await esperar(60) { !((registro["fallos"] as? [String]) ?? []).isEmpty }
        registro["segundosHastaElFallo"] = Date().timeIntervalSince(desde)
        imprimirYSalir()
    default:
        imprimirYSalir(2)
    }
}
app.run()
