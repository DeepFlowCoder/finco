/// What the app reads from finco's phone door and the «Aparatos» QR. Each value mirrors `IPHONE_APP` in
/// scripts/lib/app-local/contrato-aparatos.mjs, and scripts/lib/aparatos-iphone.test.mjs reads this
/// file to keep both equal and to prove them against the real door: keep one `static let` per line.
public enum DoorContract {
    public static let scheme = "http"
    /// The closed row table of the installations (`FILAS_DE_HOGAR`): row N is `ports[N - 1]` and `cookies[N - 1]`. The QR
    /// names the port; the cookie's name comes from this table and never from the QR.
    public static let ports: [Int] = [8094, 8194]
    public static let entryPath = "/entrar"
    public static let codeField = "codigo"
    public static let codeLength = 8
    public static let codeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    public static let cookies: [String] = ["hogar_sesion", "hogar_sesion_2"]
    public static let home = "/tarjetas"
    public static let households = "/hogares"
    public static let signOut = "/salir"
    public static let signOutStatus = 303
    public static let probe = "/manifest.webmanifest"
    public static let householdField = "hogar"
    /// The contract number this app speaks, and the oldest door number it works with: the door's previous release.
    /// 0 is a door that predates numbering, which names neither number.
    public static let contract = 1
    public static let oldestDoor = 0
    public static let contractField = "contrato"
    public static let oldestField = "contratoMinimo"
    public static let deniedStatus = 403
    public static let deniedPrefix = "No se pudo entrar ("
    public static let pairAgain: Set<String> = ["sin-sesion", "sesion-revocada", "sesion-caducada", "nodo-cambio", "dispositivo-distinto"]
}
