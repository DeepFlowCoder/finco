/// What the app reads from the «Gasto» key contract of docs/atajo-gasto.md: the pairing route, the line route and the
/// words of their answers. Each value mirrors finco's own source (`scripts/lib/app-local/rutas/anotar-linea.mjs`,
/// `acciones/atajo-gasto.mjs`, `contrato-aparatos.mjs`), and scripts/lib/atajo-gasto-iphone.test.mjs reads this file to
/// keep both equal and to prove them against the real door: keep one `static let` per line.
public enum GastoContract {
    public static let pairPath = "/atajo/emparejar"
    public static let linePath = "/anotar/linea"
    public static let codeField = "codigo"
    public static let keyField = "llave"
    public static let routeField = "ruta"
    public static let pairedState = "emparejado"
    public static let batchSize = 50
    public static let maxTextLength = 300
    public static let minIdLength = 8
    public static let maxIdLength = 64
    public static let idAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ" + "abcdefghijklmnopqrstuvwxyz" + "01234" + "56789" + "-"
    public static let stateNoted = "anotado"
    public static let stateReview = "por-revisar"
    public static let stateDenied = "negado"
    public static let statePending = "pendiente"
    public static let readOnlyReason = "rol-sin-permiso"
    public static let notPaired: Set<String> = ["sin-sesion", "sesion-caducada", "sesion-revocada", "nodo-cambio", "dispositivo-distinto"]
    public static let shortcutScheme = "shortcuts"
    public static let shortcutHost = "run-shortcut"
    public static let shortcutName = "Gasto emparejar"
    public static let shortcutNameField = "name"
    public static let shortcutTextField = "text"
    public static let firstDoorPort = 8094
    public static let secondDoorPort = 8194
}
