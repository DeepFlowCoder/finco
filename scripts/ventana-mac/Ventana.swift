// La ventana propia de finco: las mismas páginas que ya sirve la app local, en el WebKit de la Mac.
// Enciende el servidor con `servidor` (el `ops/app.sh abrir` de siempre, que levanta la app o reusa la
// viva) y de su salida lee el enlace de entrada. Cerrar la ventana la deja en el Dock con el servidor
// encendido; salir (⌘Q) corre `apagar` (`ops/app.sh cerrar`). Si el reloj de la app la apagó mientras
// nadie la miraba, la ventana la enciende cuando la persona vuelve (al activar finco, ⌘R, ⌘1 a ⌘4 o un
// clic que falla) y regresa a la página donde estaba o a la que pidió: sin sondeo, los relojes de la
// app conservan su sentido.
// Version changes are not HTTP routes. Only the window handles the links, stops the server and relays
// the package command’s confirmations. The window relaunches from the replaced bundle.
import AppKit
import Network
import WebKit

final class Ventana: NSObject, NSApplicationDelegate, NSWindowDelegate, NSToolbarDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let servidor: URL
    let apagar: URL
    let plazoEntrada: TimeInterval
    let nombreMarco: String
    /// Si la persona la ve. Con `false` (el arnés de pruebas, o la app con FC_VENTANA_OCULTA) la ventana se
    /// ordena casi transparente y sin foco: WebKit la carga y la pinta, y no aparece ni roba el foco.
    let mostrar: Bool
    /// WebKit keeps a persistent store under ~/Library (WebKit, Caches, HTTPStorages) named after the program; a harness run
    /// that is not finco must leave nothing there, so it asks for a store that lives only in memory.
    let almacenEfimero: Bool
    var window: NSWindow!
    var web: WKWebView!
    /// El enlace de entrada vigente: de él salen el host y el puerto que cuentan como «dentro».
    var inicio: URL?
    var cola: [String] = []
    var pendiente = ""
    var fallado = false
    var senales: [DispatchSourceSignal] = []
    var botonAtras: NSToolbarItem?
    var botonAdelante: NSToolbarItem?
    var observadores: [NSKeyValueObservation] = []
    var descargas: [ObjectIdentifier: (temporal: URL, destino: URL)] = [:]
    /// The household's kind the last page of finco said (`Destino.cabeceraDelHogar`), and the ⌘1 to ⌘4 items that follow it.
    var tipoDeHogar: String?
    var atajosDeIr: [NSMenuItem] = []
    /// The Go menu's items only a shared book shows (`Destino.sinEnlaceEnElLibro`).
    var soloDelLibro: [NSMenuItem] = []

    /// The last page asked for with GET that loaded: the window returns to it after reopening the server, and it is the
    /// section's page a form's result stands for in history. A page that came from a POST is not kept here, because
    /// asking for it with GET would answer «no se pide así».
    var ultima: URL?
    var regreso: URL?
    var metodoDePagina = "GET"
    /// Cada arranque lleva su número: la salida, el fin de salida y el plazo de un arranque viejo no
    /// cuentan en el siguiente (el servidor de antes sigue teniendo el tubo abierto hasta que muere).
    var intento = 0
    /// Hay un arranque en curso (sin enlace de entrada todavía): no se empieza otro encima.
    var iniciando = false
    /// What the start in progress says if its server prints no entry link in time.
    var siTarda = ""
    /// The wait for that link (`esperarEntrada`); none while the household opens.
    var plazo: DispatchWorkItem?
    /// `ops/app.sh abrir` found finco already running: this start did not launch the server, so the end of its output
    /// says nothing about when that server stops; the window watches that server's process instead (`vigilar`).
    var reusado = false
    /// The server in force has stopped: the one this start launched (its output ended) or the one it reused (its
    /// process ended). Its address is no longer finco's, so finco starts again before anything loads from it.
    var terminado = false
    /// The watch on the reused server's process (`vigilar`), held here: a dispatch source that is released stops
    /// watching.
    var vigilancia: DispatchSourceProcess?
    /// El botón «apagar la app» de la página pidió apagar: entre la respuesta y la salida, volver a
    /// finco o un clic que falla no deben encender el servidor otra vez.
    var apagadoAPropósito = false
    /// Without the package helpers, the window cannot offer a version change.
    let ofertas: URL?
    let cambiar: URL?
    /// `datos` is `scripts/datos.mjs`: «Exportar mis datos» and «Importar» of «Tu registro». Without it the window does not offer them.
    let datos: URL?
    /// A window without a relaunch target stays open after a package change.
    let ejecutable: URL?
    /// `hogares` answers where another household of this Mac opens and puts a version into the others after this one.
    /// Without it the window neither switches households nor updates the others.
    let hogares: URL?
    /// An export or the reading of a source is under way: another is not started on top of it.
    var trabajandoDatos = false
    /// Lo que la ventana anterior dejó dicho al relanzarse tras un cambio de versión: se dice al abrir y se
    /// abre en «Novedades» (`primeraRuta`, que se usa una vez, con la primera entrada).
    let trasCambio: String?
    var primeraRuta: String?
    /// Lo que `ofertas` dijo la última vez. Sólo esta oferta, leída por la ventana, se instala: el enlace
    /// de la página no elige la versión.
    var oferta: Versiones.Oferta?
    var buscando = false
    /// While a package swap is in progress, neither reopening nor refreshing may start the server; quitting must wait.
    var cambiandoVersion = false
    /// An import left its closing pending (the imported household may be active, or finco cannot tell which one is): focus, reopening and
    /// reload must not start the server over it. Unlike `cambiandoVersion` it never holds back quitting.
    var cierreDeImportacionPendiente = false
    /// La salida de la app; se cambia en las pruebas para no cerrar el arnés.
    var terminar: () -> Void = { NSApp.terminate(nil) }

    // Lo que toca la Mac de la persona fuera de esta ventana. La app usa estos valores;
    // tests/herramientas/ventana-mac los reemplaza para observar el mismo código sin paneles ni navegador.
    var abrirExterno: (URL) -> Void = { NSWorkspace.shared.open($0) }
    var copiar: (String) -> Void = { NSPasteboard.general.clearContents(); NSPasteboard.general.setString($0, forType: .string) }
    var elegirDestino: (String) -> URL? = { nombre in
        let p = NSSavePanel()
        p.nameFieldStringValue = nombre
        return p.runModal() == .OK ? p.url : nil
    }
    /// «Importar una carpeta o un .zip»: a single choice, of a file or of a folder.
    var elegirOrigen: () -> URL? = {
        let p = NSOpenPanel()
        p.allowsMultipleSelection = false
        p.canChooseFiles = true
        p.canChooseDirectories = true
        p.message = "Elige la carpeta de finco o el .zip que exportaste"
        return p.runModal() == .OK ? p.url : nil
    }
    var elegirArchivos: (WKOpenPanelParameters) -> [URL]? = { o in
        let p = NSOpenPanel()
        p.allowsMultipleSelection = o.allowsMultipleSelection
        p.canChooseDirectories = o.allowsDirectories
        return p.runModal() == .OK ? p.urls : nil
    }
    var mostrarFallo: ((String) -> Void)?
    lazy var avisar: (String) -> Void = { [unowned self] texto in
        let a = NSAlert(); a.messageText = "finco"; a.informativeText = texto; a.addButton(withTitle: "Aceptar")
        // La hoja no hereda el alfa de su ventana: con FC_VENTANA_OCULTA (el finco relanzado del arnés) se vería.
        a.window.alphaValue = self.window.alphaValue
        a.beginSheetModal(for: self.window, completionHandler: nil)
    }

    /// After the package change: leaves the changed finco launched for when this one quits, and quits. If it could not
    /// dejarlo lanzado, sigue esta ventana. El arnés lo reemplaza para observarlo sin salir.
    lazy var relanzar: (String) -> Void = { [unowned self] texto in
        guard let e = self.ejecutable, Ventana.lanzarAlSalir(e, pid: getpid(), texto) else {
            self.terminarCambio(texto, self.urlDe(Destino.novedades)); return
        }
        self.cambiandoVersion = false
        self.terminar()
    }

    /// After this household's server stopped: leaves the other household's window launched for when this one quits.
    /// The harness replaces it to observe the switch without quitting.
    var abrirOtroHogar: (Hogares.Destino) -> Bool = { d in Hogares.abrirAlSalir(d, pid: getpid()) }

    /// Una pregunta de dos botones como hoja de la ventana (el primero confirma). El arnés la reemplaza.
    lazy var preguntar: (String, String, String, @escaping (Bool) -> Void) -> Void = { [unowned self] titulo, texto, boton, respuesta in
        self.frente()
        let a = NSAlert(); a.messageText = titulo; a.informativeText = texto
        a.addButton(withTitle: boton); a.addButton(withTitle: "Cancelar")
        a.beginSheetModal(for: self.window) { respuesta($0 == .alertFirstButtonReturn) }
    }

    // `plazoEntrada`: `app.sh` waits 10 s for the entry and, if it does not appear, never prints it later; waiting longer
    // only leaves a blank window before the notice. The 2 s more cover the shell's start. It counts from the start, or from
    // the moment the household is open (`linea`).
    init(servidor: URL, apagar: URL, ofertas: URL? = nil, cambiar: URL? = nil, datos: URL? = nil, ejecutable: URL? = nil, hogares: URL? = nil,
         trasCambio: String? = nil, plazoEntrada: TimeInterval = 12, nombreMarco: String = "finco", mostrar: Bool = true, almacenEfimero: Bool = false) {
        self.servidor = servidor
        self.apagar = apagar
        self.ofertas = ofertas
        self.cambiar = cambiar
        self.datos = datos
        self.ejecutable = ejecutable
        self.hogares = hogares
        self.trasCambio = trasCambio
        self.primeraRuta = trasCambio == nil ? nil : Destino.novedades
        self.plazoEntrada = plazoEntrada
        self.nombreMarco = nombreMarco
        self.mostrar = mostrar
        self.almacenEfimero = almacenEfimero
    }

    /// Pone la ventana delante. Oculta, sin activar la app: el alfa ya la dejó casi transparente al crearla.
    /// Un alfa de 0 no la pinta y las páginas no cargarían; fuera de pantalla no sirve porque la Mac la
    /// devuelve a (0, 0).
    func frente() {
        if mostrar {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        } else {
            window.orderFront(nil)
        }
    }

    // MARK: arranque

    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.mainMenu = menu()
        let configuracion = WKWebViewConfiguration()
        if almacenEfimero { configuracion.websiteDataStore = .nonPersistent() }
        // finco's pages show the update control only where someone answers `finco-ventana:`: this window.
        // WebKit keeps a `Cache-Control: no-store` page in its back-forward cache unless it came over https
        // (BackForwardCache::canCacheFrame), and this window loads http://127.0.0.1: Back would show a page drawn
        // before «Ocultar montos» changed. A page restored from that cache asks finco again. A form's result
        // (`resultadoDeFormulario`) asks for its section's page instead, without its fragment: reloading the result
        // would send the form again, and replacing a page with its own address plus a fragment only scrolls it.
        configuracion.userContentController.addUserScript(WKUserScript(source: "document.documentElement.setAttribute('data-ventana','1');addEventListener('pageshow',function(e){if(e.persisted){if(history.state&&history.state.fincoFormulario)location.replace(location.href.split('#')[0]);else location.reload()}})",
                                                                       injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: configuracion)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "finco"
        // Cerrar solo oculta la ventana: finco sigue en el Dock y el servidor encendido.
        window.isReleasedWhenClosed = false
        // Con `defer: false` la Mac ya la cuenta como ventana a la vista al crearla: el alfa va ANTES de pedirla.
        window.alphaValue = mostrar ? 1 : 0.01
        window.contentView = web
        flechas()
        window.center()
        // Tamaño y posición se guardan solos; con un marco ya guardado, esta llamada lo restaura.
        window.setFrameAutosaveName(nombreMarco)
        frente()
        arrancar("finco tardó demasiado en abrir.")
        buscarVersion()
        if let t = trasCambio { avisar(t) }
        for s in [SIGTERM, SIGINT] {
            signal(s, SIG_IGN)
            let fuente = DispatchSource.makeSignalSource(signal: s, queue: .main)
            // Con una hoja puesta, `terminate` vuelve sin preguntarle al delegado: el aviso con que abre la ventana
            // relanzada tras un cambio dejaría a finco sin salir. Durante un cambio no se cierra ninguna (son las
            // confirmaciones de `cambiar`) porque `applicationShouldTerminate` lo niega igual.
            fuente.setEventHandler { [unowned self] in
                if !self.cambiandoVersion { for w in NSApp.windows { if let h = w.attachedSheet { w.endSheet(h) } } }
                NSApp.terminate(nil)
            }
            fuente.resume()
            senales.append(fuente)
        }
    }

    func menu() -> NSMenu {
        func item(_ t: String, _ s: Selector, _ k: String, _ mask: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: s, keyEquivalent: k)
            i.keyEquivalentModifierMask = mask
            i.target = target
            return i
        }
        func hacer(_ titulo: String, _ items: [NSMenuItem]) -> NSMenuItem {
            let m = NSMenu(title: titulo)
            items.forEach { m.addItem($0) }
            let i = NSMenuItem(); i.submenu = m
            return i
        }
        let barra = NSMenu()
        barra.addItem(hacer("finco", [
            item("Acerca de finco", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), "", target: NSApp),
            // Sin atajo aquí: ⇧⌘U vive en «Ir», y dos elementos con la misma tecla se pelearían.
            item("Buscar versión nueva…", #selector(buscarDesdeMenu), "", target: self),
            // The way out when a new version does not open: it reads the version record from disk and never needs the server.
            item("Volver a la versión anterior…", #selector(volverDesdeMenu), "", target: self),
            .separator(),
            item("Ocultar finco", #selector(NSApplication.hide(_:)), "h"),
            item("Apagar finco", #selector(NSApplication.terminate(_:)), "q"),
        ]))
        barra.addItem(hacer("Edición", [
            item("Deshacer", Selector(("undo:")), "z"), item("Cortar", #selector(NSText.cut(_:)), "x"),
            item("Copiar", #selector(NSText.copy(_:)), "c"), item("Pegar", #selector(NSText.paste(_:)), "v"),
            item("Seleccionar todo", #selector(NSText.selectAll(_:)), "a"),
        ]))
        barra.addItem(hacer("Ver", [
            item("Atrás", #selector(atras), "[", target: self), item("Adelante", #selector(adelante), "]", target: self),
            item("Recargar", #selector(recargar), "r", target: self),
        ]))
        var ir: [NSMenuItem] = []
        for (i, d) in Destino.destinosPara(tipoDeHogar).enumerated() {
            let m = item(d.nombre, #selector(irADestino(_:)), String(i + 1), target: self)
            m.representedObject = d.ruta
            ir.append(m)
        }
        atajosDeIr = ir
        soloDelLibro = Destino.sinEnlaceEnElLibro.map { d -> NSMenuItem in
            let m = item(d.nombre, #selector(irADestino(_:)), "", target: self)
            m.representedObject = d.ruta
            m.isHidden = tipoDeHogar != Destino.libroCompartido
            return m
        }
        ir.append(contentsOf: soloDelLibro)
        ir.append(.separator())
        let nov = item("Novedades", #selector(irADestino(_:)), "n", [.command, .shift], target: self)
        nov.representedObject = Destino.novedades
        ir.append(nov)
        ir.append(item("Buscar versión nueva", #selector(buscarDesdeMenu), "u", [.command, .shift], target: self))
        barra.addItem(hacer("Ir", ir))
        barra.addItem(hacer("Ventana", [
            item("Minimizar", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Cerrar ventana", #selector(NSWindow.performClose(_:)), "w"),
        ]))
        return barra
    }

    /// Atrás y Adelante viven en la barra de título, sin barra de direcciones ni pestañas. WebKit es
    /// dueño del historial: los botones solo reflejan `canGoBack` y `canGoForward`.
    func flechas() {
        func boton(_ id: String, _ simbolo: String, _ ayuda: String, _ accion: Selector) -> NSToolbarItem {
            let i = NSToolbarItem(itemIdentifier: NSToolbarItem.Identifier(id))
            i.image = NSImage(systemSymbolName: simbolo, accessibilityDescription: ayuda)
            i.label = ayuda
            i.toolTip = ayuda
            i.target = self
            i.action = accion
            i.isNavigational = true
            i.autovalidates = false
            i.isEnabled = false
            return i
        }
        botonAtras = boton("atras", "chevron.left", "Atrás", #selector(atras))
        botonAdelante = boton("adelante", "chevron.right", "Adelante", #selector(adelante))
        let barra = NSToolbar(identifier: "navegacion")
        barra.delegate = self
        barra.displayMode = .iconOnly
        barra.allowsUserCustomization = false
        window.toolbar = barra
        window.toolbarStyle = .unifiedCompact
        observadores = [
            web.observe(\.canGoBack, options: [.initial, .new]) { [weak self] w, _ in self?.botonAtras?.isEnabled = w.canGoBack },
            web.observe(\.canGoForward, options: [.initial, .new]) { [weak self] w, _ in self?.botonAdelante?.isEnabled = w.canGoForward },
        ]
    }
    func toolbarDefaultItemIdentifiers(_ t: NSToolbar) -> [NSToolbarItem.Identifier] { [.init("atras"), .init("adelante")] }
    func toolbarAllowedItemIdentifiers(_ t: NSToolbar) -> [NSToolbarItem.Identifier] { toolbarDefaultItemIdentifiers(t) }
    func toolbar(_ t: NSToolbar, itemForItemIdentifier id: NSToolbarItem.Identifier, willBeInsertedIntoToolbar: Bool) -> NSToolbarItem? {
        id.rawValue == "atras" ? botonAtras : id.rawValue == "adelante" ? botonAdelante : nil
    }
    @objc func atras() { web.goBack() }
    @objc func adelante() { web.goForward() }
    @objc func recargar() {
        // Con el servidor apagado, recargar es pedirle a la persona que quiere finco de vuelta.
        if iniciando || cambiandoVersion || cierreDeImportacionPendiente { return }
        if inicio == nil || apagadoAPropósito { apagadoAPropósito = false; reabrir(); return }
        alVolver(siVive: { [weak self] in self?.web.reload() })
    }
    /// A page said its household's kind: when it is another than the menu shows, ⌘1 to ⌘4 take that household's destinations,
    /// and the items only a shared book shows appear or hide.
    func hogarDeLaPagina(_ tipo: String) {
        guard tipo != tipoDeHogar else { return }
        tipoDeHogar = tipo
        for (m, d) in zip(atajosDeIr, Destino.destinosPara(tipo)) {
            m.title = d.nombre
            m.representedObject = d.ruta
        }
        soloDelLibro.forEach { $0.isHidden = tipo != Destino.libroCompartido }
    }
    @objc func irADestino(_ sender: NSMenuItem) {
        guard let ruta = sender.representedObject as? String, let base = inicio,
              var c = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return }
        c.path = ruta; c.query = nil
        if let u = c.url { alVolver(a: u, siVive: { [weak self] in self?.web.load(URLRequest(url: u)) }) }
    }

    // MARK: el servidor

    func arrancar(_ si_tarda: String) {
        guard !iniciando else { return }
        intento += 1
        let id = intento
        iniciando = true
        siTarda = si_tarda
        reusado = false
        terminado = false
        vigilancia?.cancel()
        vigilancia = nil
        pendiente = ""
        let p = Process()
        p.executableURL = servidor
        let tubo = Pipe()
        p.standardOutput = tubo
        p.standardError = tubo
        do { try p.run() } catch {
            iniciando = false
            fallo("No pude abrir el programa que enciende finco:\n\(servidor.path)\n\n\(error.localizedDescription)")
            return
        }
        // Un solo lector hasta el final del tubo: una línea nunca se parte entre dos consumidores.
        let lector = tubo.fileHandleForReading
        Thread.detachNewThread { [weak self] in
            while true {
                let datos = lector.availableData
                if datos.isEmpty { break }
                DispatchQueue.main.async { self?.leer(datos, id) }
            }
            DispatchQueue.main.async { self?.finDeSalida(id) }
        }
        esperarEntrada()
    }

    /// Gives the server of the start in progress `plazoEntrada` from now to print the entry link, replacing any earlier wait.
    func esperarEntrada() {
        plazo?.cancel()
        let id = intento
        let espera = DispatchWorkItem { [weak self] in
            guard let s = self, s.intento == id, s.inicio == nil else { return }
            s.fallo(s.siTarda + "\n\n" + s.cola.joined(separator: "\n"))
        }
        plazo = espera
        DispatchQueue.main.asyncAfter(deadline: .now() + plazoEntrada, execute: espera)
    }

    func leer(_ datos: Data, _ id: Int) {
        guard id == intento else { return }
        pendiente += String(decoding: datos, as: UTF8.self)
        while let corte = pendiente.firstIndex(of: "\n") {
            linea(String(pendiente[..<corte]))
            pendiente = String(pendiente[pendiente.index(after: corte)...])
        }
    }

    func linea(_ l: String) {
        // La entrada es de un solo uso y solo esta ventana la ve: nunca entra en `cola`.
        if inicio == nil, let u = Destino.esEntrada(l) {
            inicio = u
            iniciando = false
            if let r = primeraRuta { primeraRuta = nil; regreso = urlDe(r) }
            web.load(URLRequest(url: u))
            return
        }
        // Opening the household waits for a touch, which takes as long as the person does: no wait runs meanwhile. The open
        // bounds itself (the lock's wait and the chip helper's and hdiutil's deadlines) and a failed open ends the output.
        if inicio == nil, Destino.empiezaAAbrirElHogar(l) { plazo?.cancel(); plazo = nil }
        if inicio == nil, Destino.hogarAbierto(l) { esperarEntrada() }
        if Destino.yaEncendida(l) { reusado = true; vigilar(Destino.procesoReusado(l)) }
        cola.append(Destino.sinEnlaceDeEntrada(l))
        if cola.count > 8 { cola.removeFirst() }
    }

    /// Watches the process of the finco this start reused: once it ends, whatever listens on its port next is not finco
    /// (`terminado`). Without a single process to watch, the window keeps checking the port as before: counting the server
    /// as stopped here, before the entry has loaded, would cancel that entry and start finco again in a loop.
    func vigilar(_ pid: pid_t?) {
        guard let pid else { return }
        let id = intento
        let s = DispatchSource.makeProcessSource(identifier: pid, eventMask: .exit, queue: .main)
        s.setEventHandler { [weak self] in
            guard let self, self.intento == id else { return }
            self.terminado = true
        }
        s.resume()
        vigilancia = s
        // A process that ended before the watch began may send no event.
        if kill(pid, 0) != 0, errno == ESRCH { terminado = true }
    }

    func finDeSalida(_ id: Int) {
        guard id == intento else { return }
        if !pendiente.isEmpty { linea(pendiente); pendiente = "" }
        if inicio == nil {
            iniciando = false
            fallo("No se pudo abrir finco.\n\n" + cola.joined(separator: "\n"))
        } else if !reusado {
            terminado = true
        }
    }

    func fallo(_ texto: String) {
        guard !fallado else { return }
        fallado = true
        textoDeFallo = texto
        // Going back matters exactly when the server did not come up, so what is saved is read from disk (`ofertas` without
        // `--consultar` opens no network and needs no server) before the sheet says what it offers. `ofertas` waits for the
        // code folder of this package; when even that copy failed, the sheet comes after a few seconds without an offer.
        var presentado = false
        let presentar = { [weak self] in if !presentado { presentado = true; self?.presentarFallo(texto) } }
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { presentar() }
        leerVersionesAlDia(presentar)
    }

    /// Reads the version record from disk AFTER any read in progress (the startup read may not have finished when a server
    /// that dies at once asks for the failure sheet).
    func leerVersionesAlDia(_ siguiente: @escaping () -> Void) {
        guard buscando else { buscarVersion(alTerminar: siguiente); return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in self?.leerVersionesAlDia(siguiente) }
    }

    /// A startup failure offers going back only when a previous version is saved and the program that restores it exists.
    var ofreceVolverEnFallo: Bool { oferta?.puedeVolver == true && cambiar != nil && !cambiandoVersion && !cierreDeImportacionPendiente }

    func presentarFallo(_ texto: String) {
        // The menu's go-back already took over while the record was being read: its own sheets must not queue behind this one.
        if menuTomoElRelevo { return }
        let ofrece = ofreceVolverEnFallo
        let cuerpo = ofrece ? texto + "\n\nPuedes volver a la versión anterior. Antes de cambiar algo te pregunto." : texto
        if let mostrar = mostrarFallo { mostrar(cuerpo); return }
        let a = NSAlert()
        a.messageText = "finco"
        a.informativeText = cuerpo
        a.alertStyle = .warning
        a.addButton(withTitle: "Cerrar")
        if ofrece { a.addButton(withTitle: "Volver a la versión anterior…") }
        // Una hoja y no runModal: un bucle modal deja sin atender la cola principal y SIGTERM no podría salir.
        a.beginSheetModal(for: window) { [weak self] r in
            if self?.hojaDeFalloSoltada == true { self?.hojaDeFalloSoltada = false; return }
            if ofrece, r == .alertSecondButtonReturn { self?.volverDesdeFallo() } else { NSApp.terminate(nil) }
        }
    }

    /// Second button of the failure sheet: the same go-back as the menu. The window stays open while it runs, and if it
    /// fails the next failed start can say so again.
    func volverDesdeFallo() {
        fallado = false
        menuTomoElRelevo = true
        leerVersionesAlDia { [weak self] in self?.volverDeVersion() }
    }

    /// ¿Sigue el servidor? Una conexión TCP: acepta o no. Una petición HTTP sin cookie sería un 403
    /// que el receptor escribe en su log cada vez. `resultado` corre en el hilo principal.
    func comprobar(_ resultado: @escaping (Bool) -> Void) {
        guard let base = inicio, let host = base.host, let n = base.port, let puerto = NWEndpoint.Port(rawValue: UInt16(n)) else {
            resultado(false); return
        }
        let con = NWConnection(host: NWEndpoint.Host(host), port: puerto, using: .tcp)
        var resuelto = false
        func resolver(_ vivo: Bool) {
            DispatchQueue.main.async {
                guard !resuelto else { return }
                resuelto = true
                con.cancel()
                resultado(vivo)
            }
        }
        con.stateUpdateHandler = { estado in
            switch estado {
            case .ready: resolver(true)
            case .failed, .waiting: resolver(false)
            default: break
            }
        }
        con.start(queue: .global())
        DispatchQueue.global().asyncAfter(deadline: .now() + 2) { resolver(false) }
    }

    /// The person came back to finco. If the server is gone (the app's clock stopped it), finco starts now and returns to
    /// `destino` (or to the page the person was on); if it is still there, `siVive`. Once the server in force has stopped
    /// (`terminado`), finco starts again without looking at its port.
    func alVolver(a destino: URL? = nil, siVive: @escaping () -> Void = {}) {
        guard inicio != nil, !iniciando, !apagadoAPropósito, !cambiandoVersion, !cierreDeImportacionPendiente, !fallado else { return }
        if terminado { reabrir(volverA: destino); return }
        comprobar { [weak self] vivo in
            if vivo { siVive() } else { self?.servidorCaido(volverA: destino) }
        }
    }

    func servidorCaido(volverA destino: URL? = nil) {
        guard !iniciando, !apagadoAPropósito, !cambiandoVersion, !cierreDeImportacionPendiente, !fallado else { return }
        reabrir(volverA: destino)
    }

    /// Vuelve a encender la app: otro enlace de entrada, y al cargar se regresa a la página donde se estaba.
    func reabrir(volverA destino: URL? = nil) {
        guard !iniciando else { return }
        regreso = destino ?? ultima
        inicio = nil
        cola = []
        arrancar("finco no volvió a encender.")
    }

    /// Apaga el servidor con el mismo `ops/app.sh cerrar` de la terminal. Devuelve si salió bien.
    @discardableResult
    func apagarServidor() -> Bool {
        let p = Process()
        p.executableURL = apagar
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return false }
        let fin = Date().addingTimeInterval(15)
        while p.isRunning && Date() < fin { Thread.sleep(forTimeInterval: 0.05) }
        if p.isRunning { p.terminate(); return false }
        return p.terminationStatus == 0
    }

    func applicationShouldTerminate(_ s: NSApplication) -> NSApplication.TerminateReply {
        if cambiandoVersion {
            avisar("finco está cambiando de versión. Espera a que termine: cerrarlo ahora podría dejarlo a medias.")
            return .terminateCancel
        }
        if !apagarServidor() {
            let a = NSAlert()
            a.messageText = "finco"
            a.informativeText = "No pude apagar el servidor de finco. Apágalo desde la terminal con: sh ops/app.sh cerrar"
            a.addButton(withTitle: "Aceptar")
            if mostrarFallo != nil { mostrarFallo?(a.informativeText) } else { a.runModal() }
        }
        return .terminateNow
    }

    func applicationWillTerminate(_ n: Notification) {
        for (_, d) in descargas { try? FileManager.default.removeItem(at: d.temporal) }
        descargas.removeAll()
    }

    func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows v: Bool) -> Bool {
        if !v { frente() }
        alVolver()
        return true
    }

    func applicationDidBecomeActive(_ n: Notification) { alVolver() }

    // MARK: versiones (FIC-38)

    /// Deja la dirección en el portapapeles y lo dice un momento en el título, sin una hoja que haya que cerrar.
    func enlaceCopiado(_ enlace: String) {
        copiar(enlace)
        window.title = "finco · enlace copiado"
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            if self?.window.title == "finco · enlace copiado" { self?.window.title = "finco" }
        }
    }

    func accionDeVentana(_ a: Versiones.Accion, objetivo: String? = nil, enlace: URL? = nil) {
        switch a {
        case .buscar: buscarDesdeMenu()
        case .instalar: instalarOferta(objetivo: objetivo)
        case .volver: volverDeVersion()
        case .exportar: exportarDatos()
        case .importar: importarDatos()
        case .borrarcopia: borrarCopiaAnterior()
        case .contador: if let p = enlace.flatMap(Datos.pedidoDeContador) { paqueteParaContador(p) }
        case .cambiarhogar: if let f = enlace.flatMap(Hogares.fila) { cambiarDeHogar(f) }
        }
    }

    /// «Abrir» in «Tus hogares»: asks the package where that household lives, stops this household's server, leaves the other
    /// household's window launched for when this one quits, and quits. A step that fails leaves this household open.
    func cambiarDeHogar(_ fila: Int) {
        guard let hogares = hogares, !cambiandoVersion, !cierreDeImportacionPendiente else { return }
        cambiandoVersion = true
        let aqui = ultima
        let quedarse: (String) -> Void = { [weak self] texto in
            guard let s = self else { return }
            s.cambiandoVersion = false
            s.reabrir(volverA: aqui)
            s.avisar(texto)
        }
        DispatchQueue.global().async { [weak self] in
            guard let s = self else { return }
            let (destino, motivo) = Hogares.leerDestino(Ventana.correr(hogares, ["destino", String(fila)]).1)
            guard let d = destino else {
                DispatchQueue.main.async { s.cambiandoVersion = false; s.avisar(Hogares.fraseDeDestino(motivo)) }
                return
            }
            DispatchQueue.main.async {
                s.web.loadHTMLString(Versiones.paginaOcupada(titulo: "Abriendo \(d.nombre.map { "«\($0)»" } ?? "tu otro hogar")…",
                                                           detalle: "Este hogar se cierra y el otro se abre en una ventana nueva. Los avisos y el teléfono de cada hogar siguen como estaban."), baseURL: nil)
            }
            guard s.apagarServidor() else { DispatchQueue.main.async { quedarse("No pude cerrar este hogar, así que sigues en él.") }; return }
            DispatchQueue.main.async {
                guard s.abrirOtroHogar(d) else { quedarse("No pude abrir el otro hogar, así que sigues en este."); return }
                s.cambiandoVersion = false
                s.terminar()
            }
        }
    }

    /// La URL de una ruta de finco, con el host y el puerto del enlace de entrada vigente.
    func urlDe(_ ruta: String) -> URL? {
        guard let base = inicio, var c = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return nil }
        c.path = ruta; c.query = nil
        return c.url
    }

    /// Corre un programa de la ventana hasta que termine; su salida de error se descarta (puede nombrar rutas).
    static func correr(_ programa: URL, _ args: [String] = []) -> (Int32, String) {
        let p = Process()
        p.executableURL = programa
        p.arguments = args
        let tubo = Pipe()
        p.standardOutput = tubo
        p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return (127, "") }
        let datos = tubo.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        return (p.terminationStatus, String(decoding: datos, as: UTF8.self))
    }

    /// Lee la fuente de versiones con `ofertas` y recuerda lo que dijo. Sin `consultar` nunca abre red; con él (sólo
    /// cuando la persona eligió «Buscar versión nueva») el paquete consulta GitHub. `alTerminar` corre en el hilo principal.
    func buscarVersion(consultar: Bool = false, alTerminar: (() -> Void)? = nil) {
        guard let ofertas = ofertas, !buscando, !cambiandoVersion else { alTerminar?(); return }
        buscando = true
        DispatchQueue.global().async { [weak self] in
            let (estado, salida) = Ventana.correr(ofertas, consultar ? ["--consultar"] : [])
            DispatchQueue.main.async {
                guard let s = self else { return }
                s.buscando = false
                s.oferta = estado == 0 ? Versiones.leerOferta(salida) : nil
                if s.web.url?.path == Destino.novedades, !s.cambiandoVersion { s.web.reload() }
                alTerminar?()
            }
        }
    }

    @objc func buscarDesdeMenu() {
        guard ofertas != nil, !cambiandoVersion else { return }
        window.title = "finco · buscando versión nueva…"
        buscarVersion(consultar: true) { [weak self] in
            guard let s = self else { return }
            s.window.title = "finco"
            if let u = s.urlDe(Destino.novedades) { s.alVolver(a: u, siVive: { s.web.load(URLRequest(url: u)) }) }
        }
    }

    /// `objetivo` es la versión que la página mostraba al hacer clic: si la oferta que la ventana tiene ya es otra,
    /// no se confirma nada (la persona vio una cosa y se instalaría otra).
    func instalarOferta(objetivo: String? = nil) {
        // No question is asked for a change that `cambiarVersion` would then ignore.
        guard !cambiandoVersion, !cierreDeImportacionPendiente else { return }
        if buscando { avisar("Estoy leyendo la fuente de versiones. Inténtalo en un momento."); return }
        guard let o = oferta, o.lista, let version = o.version else {
            avisar("No hay una versión lista. Elige «Buscar versión nueva» en el menú de finco."); return
        }
        if let objetivo = objetivo, objetivo != version {
            avisar("La oferta cambió: ya no es \(objetivo). Se actualiza la pantalla; no se instaló nada.")
            buscarVersion { [weak self] in self?.web.reload() }; return
        }
        preguntar("¿Instalar \(version)?", Versiones.textoDeInstalar(), "Instalar") { [weak self] si in
            if si { self?.cambiarVersion(["instalar", version], version: version, volver: false) }
        }
    }

    /// While an import's closing is pending the go-back is shown unavailable rather than offered and ignored; quitting stays available.
    @objc func validateMenuItem(_ item: NSMenuItem) -> Bool {
        item.action == #selector(volverDesdeMenu) ? !cierreDeImportacionPendiente : true
    }

    /// «Volver a la versión anterior…» in finco's menu. It works with the server down: it reads the version record from disk
    /// with `ofertas` (no network) and lets `cambiar` ask the confirmations.
    @objc func volverDesdeMenu() {
        guard ofertas != nil, cambiar != nil, !cambiandoVersion, !cierreDeImportacionPendiente else { return }
        menuTomoElRelevo = fallado
        soltarHojaDeFallo()
        leerVersionesAlDia { [weak self] in self?.volverDeVersion() }
    }

    /// Sheets queue behind one already attached, and its «Cerrar» quits finco: a failure sheet is ended without quitting
    /// before the go-back asks anything, so its confirmations and its reasons are not lost behind it.
    var hojaDeFalloSoltada = false
    /// The text of the failure being handled and whether the go-back has taken it over: when the go-back stops at a message
    /// the failure sheet comes back, so the person keeps the reason and a way to close.
    var textoDeFallo: String?
    var menuTomoElRelevo = false
    func reponerFallo() {
        guard let texto = textoDeFallo else { return }
        menuTomoElRelevo = false
        fallado = false
        fallo(texto)
    }
    func soltarHojaDeFallo() {
        guard fallado, let hoja = window.attachedSheet else { return }
        hojaDeFalloSoltada = true
        fallado = false
        window.endSheet(hoja)
    }

    func volverDeVersion() {
        guard !cambiandoVersion, !cierreDeImportacionPendiente else { return }
        if buscando { avisar("Estoy leyendo la fuente de versiones. Inténtalo en un momento."); reponerFallo(); return }
        guard let oferta else { avisar(Versiones.sinLectura); reponerFallo(); return }
        guard oferta.puedeVolver else { avisar(Versiones.sinAnterior); reponerFallo(); return }
        // The package command owns both confirmations; the window must not prompt in advance.
        cambiarVersion(["volver"], version: nil, volver: true)
    }

    /// Apaga finco, corre `cambiar` y vuelve a abrir finco en «Novedades» con lo que pasó dicho en palabras.
    func cambiarVersion(_ args: [String], version: String?, volver: Bool) {
        guard let cambiar = cambiar, !cambiandoVersion, !cierreDeImportacionPendiente else { return }
        cambiandoVersion = true
        let antes = oferta?.actual
        let destino = urlDe(Destino.novedades)
        web.loadHTMLString(Versiones.paginaOcupada(titulo: volver ? "Volviendo a la versión anterior…" : "Instalando \(version ?? "la versión nueva")…",
                                                   detalle: "finco está apagado mientras tanto. Puede tardar unos minutos; no lo cierres."), baseURL: nil)
        DispatchQueue.global().async { [weak self] in
            guard let s = self else { return }
            // The updater refuses a live server; use the same shutdown path as quitting the app.
            guard s.apagarServidor() else {
                DispatchQueue.main.async { s.terminarCambio("No pude apagar finco, así que no cambié nada.", destino) }
                return
            }
            let (salio, codigo) = s.correrCambio(cambiar, args)
            var texto = Versiones.desenlace(volver: volver, version: version, actual: antes, salio: salio, codigo: codigo)
            // Each other household of this Mac gets the same version in turn, through its own package, whatever happened here:
            // a rehearsal that fails in one says so and keeps that household's version. «Volver» stays each household's own.
            if !volver, let version = version, let hogares = s.hogares {
                DispatchQueue.main.async {
                    s.web.loadHTMLString(Versiones.paginaOcupada(titulo: "Instalando \(version) en tus otros hogares…",
                                                               detalle: "Cada hogar hace su propia prueba previa y guarda su punto de restauración. Puede pedirte la huella de cada uno; no cierres finco."), baseURL: nil)
                }
                let demas = Hogares.desenlaceEnLosDemas(Ventana.correr(hogares, ["actualizar", version]).1, version: version)
                if !demas.isEmpty { texto += " " + demas }
            }
            guard salio == 0 else {
                DispatchQueue.main.async { s.terminarCambio(texto, destino) }
                return
            }
            // Keep the server stopped until the replacement bundle takes over.
            DispatchQueue.main.async { s.relanzar(texto) }
        }
    }

    /// Deja un `sh` esperando a que salga el proceso `pid` para ejecutar entonces `ejecutable` con el texto que
    /// debe decir. Se espera porque dos finco a la vez se pelearían el servidor; se ejecuta el binario y no `open`
    /// para que herede el entorno de esta ventana (el de la Mac de la persona, o el del arnés de pruebas).
    static func lanzarAlSalir(_ ejecutable: URL, pid: Int32, _ texto: String) -> Bool {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", #"while kill -0 "$1" 2>/dev/null; do sleep 0.1; done; exec "$2" --tras-cambio "$3""#,
                       "relanzar", String(pid), ejecutable.path, texto]
        p.standardInput = FileHandle.nullDevice
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        do { try p.run() } catch { return false }
        return true
    }

    /// Corre `cambiar` contestando sus confirmaciones con diálogos. Bloquea el hilo que lo llama, no el principal.
    func correrCambio(_ programa: URL, _ args: [String]) -> (Int32, String?) {
        let p = Process()
        p.executableURL = programa
        p.arguments = args
        let entrada = Pipe(), salida = Pipe()
        p.standardInput = entrada
        p.standardOutput = salida
        p.standardError = salida
        do { try p.run() } catch { return (127, nil) }
        var pendiente = "", bloque: [String] = [], codigo: String? = nil
        func linea(_ l: String) {
            if Versiones.esPregunta(l) {
                let texto = bloque.joined(separator: "\n"), pregunta = Versiones.textoDePregunta(l)
                let espera = DispatchSemaphore(value: 0)
                var si = false
                DispatchQueue.main.async { [weak self] in
                    self?.preguntar(pregunta, texto, "Sí") { r in si = r; espera.signal() }
                }
                espera.wait()
                entrada.fileHandleForWriting.write(Data((si ? "sí\n" : "no\n").utf8))
                bloque = []
            } else if let c = Versiones.codigoDeFallo(l) { codigo = c }
            else if !l.isEmpty { bloque.append(l) }
        }
        let lector = salida.fileHandleForReading
        while true {
            let datos = lector.availableData
            if datos.isEmpty { break }
            pendiente += String(decoding: datos, as: UTF8.self)
            while let corte = pendiente.firstIndex(of: "\n") {
                linea(String(pendiente[..<corte]))
                pendiente = String(pendiente[pendiente.index(after: corte)...])
            }
        }
        if !pendiente.isEmpty { linea(pendiente) }
        p.waitUntilExit()
        return (p.terminationStatus, codigo)
    }

    func terminarCambio(_ texto: String, _ destino: URL?) {
        textoDeFallo = nil
        menuTomoElRelevo = false
        oferta = nil
        cambiandoVersion = false
        // Se relee la fuente antes de reabrir: la página debe nacer ya con lo que quedó instalado.
        buscarVersion { [weak self] in
            guard let s = self else { return }
            // A closing still pending keeps the window on its notice, even when a version change ends without a restart.
            if !s.cierreDeImportacionPendiente { s.reabrir(volverA: destino) }
            s.avisar(texto)
        }
    }

    // MARK: páginas, enlaces y descargas

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // Los enlaces `finco-ventana:` son pedidos a ESTA ventana, y sólo valen si los hizo una página de finco con un clic.
        if let u = a.request.url, u.scheme?.lowercased() == Versiones.esquema {
            decisionHandler(.cancel)
            if a.navigationType == .linkActivated, a.sourceFrame.isMainFrame,
               let origen = a.sourceFrame.request.url, let base = inicio, origen.host == base.host, origen.port == base.port {
                if let accion = Versiones.accion(u) { accionDeVentana(accion, objetivo: Versiones.objetivo(u), enlace: u) }
                else if let enlace = Versiones.enlaceACopiar(u) { enlaceCopiado(enlace) }
            }
            return
        }
        guard let u = a.request.url else { decisionHandler(.allow); return }
        // Without an entry in force (finco is starting, or did not start) no address is finco's: only the window's own
        // busy page loads.
        guard let base = inicio else { decisionHandler(u.scheme == "about" ? .allow : .cancel); return }
        switch Destino.para(u, inicio: base) {
        case .dentro:
            if a.targetFrame == nil { w.load(a.request); decisionHandler(.cancel); return }
            // about: and blob: pages are the window's own, not the server's: they still load.
            if terminado, u.scheme == base.scheme {
                decisionHandler(.cancel)
                if a.targetFrame?.isMainFrame == true { servidorCaido(volverA: a.request.httpMethod == "GET" ? u : nil) }
                return
            }
            // Only the person's own press sends a form. The mark (`resultadoDeFormulario`) already turns Back to a form's
            // result into a GET of its section; reloading a result, or Back to an entry the mark missed, would send the
            // form again (FrameLoader marks those `.formResubmitted`): its section's page opens instead.
            if a.navigationType == .formResubmitted, a.targetFrame?.isMainFrame == true {
                decisionHandler(.cancel)
                if let seccion = seccionDelResultado() { w.load(URLRequest(url: seccion)) }
                return
            }
            if a.targetFrame?.isMainFrame == true { metodoDePagina = a.request.httpMethod ?? "GET" }
            // Se marca al pedirla: el servidor se apaga justo después de contestar y, antes de que la
            // ventana salga, volver a finco no debe encenderlo otra vez.
            if u.path == "/apagar" { apagadoAPropósito = true }
            decisionHandler(a.shouldPerformDownload ? .download : .allow)
        case .navegador: abrirExterno(u); decisionHandler(.cancel)
        case .ignorar: decisionHandler(.cancel)
        }
    }
    func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        // El botón «apagar la app» de la página es ⌘Q: la respuesta ya dice que se apagó, y esa página
        // («cierra la pestaña») no es para esta ventana. Se sale; apagar confirma el servidor apagado.
        if r.isForMainFrame, r.response.url?.path == "/apagar" {
            apagadoAPropósito = true
            decisionHandler(.cancel)
            DispatchQueue.main.async { [weak self] in self?.terminar() }
            return
        }
        if r.isForMainFrame, let tipo = (r.response as? HTTPURLResponse)?.value(forHTTPHeaderField: Destino.cabeceraDelHogar) { hogarDeLaPagina(tipo) }
        let adjunto = Destino.esAdjunto((r.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition"))
        decisionHandler(r.canShowMIMEType && !adjunto ? .allow : .download)
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
        guard let u = w.url, !cambiandoVersion, u.scheme == "http" else { return }
        if u.path == "/entrar" { return }
        if let vuelta = regreso {
            regreso = nil
            if vuelta.path != u.path || vuelta.query != u.query, let base = inicio, vuelta.host == base.host, vuelta.port == base.port {
                w.load(URLRequest(url: vuelta))
                return
            }
        }
        if metodoDePagina == "GET" { ultima = u } else { resultadoDeFormulario(w) }
    }
    /// A form's result stays on screen, but its history entry becomes its section's page (`ultima`). replaceState drops
    /// the entry's form data (HistoryController::updateBackForwardListForReplaceState), so Back to it, kept by WebKit or
    /// not, asks for that page with GET; the start-up script reads `fincoFormulario` because the page itself still holds
    /// the POST that a reload would send. An in-page link, such as Estados' `#bandeja`, adds an entry that WebKit also
    /// fills from that POST (HistoryController::initializeItem), so each `hashchange` marks its new entry the same way.
    /// finco's forms and other links name absolute paths, so the new address moves none of them.
    func resultadoDeFormulario(_ w: WKWebView) {
        guard let seccion = seccionDelResultado() else { return }
        let marca = "history.replaceState({fincoFormulario: true}, '', seccion);"
            + "addEventListener('hashchange', function () { history.replaceState({fincoFormulario: true}, '', location.href) })"
        w.callAsyncJavaScript(marca, arguments: ["seccion": seccion.absoluteString], in: nil, in: .page)
    }
    /// Without its fragment: once replaceState gives a result its section's address, loading that address plus a fragment
    /// only scrolls the result (FrameLoader::shouldPerformFragmentNavigation).
    func seccionDelResultado() -> URL? {
        guard let pagina = ultima ?? urlDe("/"), var c = URLComponents(url: pagina, resolvingAgainstBaseURL: false) else { return nil }
        c.fragment = nil
        return c.url
    }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        let ns = e as NSError
        if ns.code == NSURLErrorCannotConnectToHost || ns.code == NSURLErrorNetworkConnectionLost {
            // Sólo un GET se puede volver a pedir: la dirección de un formulario (POST) daría «no se pide así».
            servidorCaido(volverA: metodoDePagina == "GET" ? ns.userInfo[NSURLErrorFailingURLErrorKey] as? URL : nil)
        }
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url, let base = inicio {
            switch Destino.para(u, inicio: base) {
            case .dentro: w.load(a.request)
            case .navegador: abrirExterno(u)
            case .ignorar: break
            }
        }
        return nil
    }
    func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func webView(_ w: WKWebView, navigationResponse: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }

    /// WKDownload se niega a escribir sobre un archivo que ya existe, pero el panel de guardar deja
    /// confirmar un reemplazo (el panel mismo pregunta). Los bytes caen en un archivo oculto junto al
    /// destino (mismo volumen, el cambio es atómico) y lo reemplazan al terminar.
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping (URL?) -> Void) {
        guard let destino = elegirDestino(name) else { completionHandler(nil); return }
        let temporal = destino.deletingLastPathComponent()
            .appendingPathComponent(".\(destino.lastPathComponent).finco-\(UUID().uuidString)")
        descargas[ObjectIdentifier(d)] = (temporal, destino)
        completionHandler(temporal)
    }
    func downloadDidFinish(_ d: WKDownload) {
        guard let (temporal, destino) = descargas.removeValue(forKey: ObjectIdentifier(d)) else { return }
        let fm = FileManager.default
        do {
            if fm.fileExists(atPath: destino.path) {
                _ = try fm.replaceItemAt(destino, withItemAt: temporal)
            } else {
                try fm.moveItem(at: temporal, to: destino)
            }
        } catch {
            try? fm.removeItem(at: temporal)
            avisar("No pude guardar \(destino.lastPathComponent): \(error.localizedDescription)")
        }
    }
    func download(_ d: WKDownload, didFailWithError e: Error, resumeData: Data?) {
        if let (temporal, destino) = descargas.removeValue(forKey: ObjectIdentifier(d)) {
            try? FileManager.default.removeItem(at: temporal)
            avisar("No se pudo descargar \(destino.lastPathComponent): \(e.localizedDescription)")
        }
    }

    // <input type=file> para subir los estados de cuenta.
    func webView(_ w: WKWebView, runOpenPanelWith o: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        completionHandler(elegirArchivos(o))
    }
}
