// finco                 la app (lo que corre el doble clic en finco.app)
import AppKit

let yo = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
let aqui = yo.deletingLastPathComponent()
// `--tras-cambio <texto>` lo pasa la ventana anterior al relanzarse desde el paquete rehecho (Ventana.lanzarAlSalir).
let tras = CommandLine.arguments.firstIndex(of: "--tras-cambio").map { $0 + 1 }
let trasCambio = tras.flatMap { $0 < CommandLine.arguments.count ? CommandLine.arguments[$0] : nil }
let app = NSApplication.shared
// FC_VENTANA_OCULTA lo pone la prueba que abre el bundle de verdad (falsar-ventana-mac): la ventana queda casi
// transparente, sin foco, y la app no entra al Dock. Sin esa variable, la app se ve como siempre.
let oculta = ProcessInfo.processInfo.environment["FC_VENTANA_OCULTA"] != nil
// Los programas que la ventana lanza están junto al ejecutable (finco.app built by ops/dev/empaquetar.sh) o, en el
// instalador, en Resources/programas: un paquete firmado sólo admite programas de Mach-O dentro de MacOS.
func programa(_ nombre: String) -> URL {
    let junto = aqui.appendingPathComponent(nombre)
    if FileManager.default.fileExists(atPath: junto.path) { return junto }
    return aqui.deletingLastPathComponent().appendingPathComponent("Resources/programas/\(nombre)")
}
let ventana = Ventana(servidor: programa("servidor"), apagar: programa("apagar"),
                      ofertas: programa("ofertas"), cambiar: programa("cambiar"),
                      reinstalar: programa("reinstalar"), datos: programa("datos"), ejecutable: yo, trasCambio: trasCambio,
                      mostrar: !oculta)
app.delegate = ventana
app.setActivationPolicy(oculta ? .accessory : .regular)
app.run()
