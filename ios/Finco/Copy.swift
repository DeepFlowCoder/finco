/// Everything the person reads that the app draws itself; the pages inside the web view are the Mac's own.
enum Copy {
    static let pairTitle = "Empareja este iPhone con tu Mac"
    static let pairAgainTitle = "Empareja este iPhone otra vez"
    static let pairHelp = "En finco de tu Mac, abre «Aparatos» y pulsa «Emparejar un aparato» con tu nombre. Escanea el código QR que aparece o escribe su código de 8 caracteres."
    static let pairAgainHelp = "Tu Mac ya no reconoce la sesión de este iPhone: se revocó en «Aparatos» o caducó. Pide un código nuevo en «Aparatos»."
    static let scanButton = "Escanear el código"
    static let codeLabel = "O escribe el código de 8 caracteres"
    static let codePlaceholder = "ABCD-EFGH"
    static let addressLabel = "Nombre de tu Mac en Tailscale"
    static let addressPlaceholder = "tu-mac.tail0000.ts.net"
    static let openEntry = "Abrir la entrada"
    static let cameraDenied = "finco no puede usar la cámara. Actívala en Ajustes → finco, o escribe el código."
    static let notFincoCode = "Ese código no es de finco. Usa el QR que aparece en «Aparatos» de tu Mac."
    static let invalidCode = "El código tiene 8 caracteres, como aparece en «Aparatos»."
    static let invalidAddress = "Escribe el nombre completo de tu Mac en Tailscale, el que termina en .ts.net."
    static let entryHelp = "Pulsa «Entrar» para emparejar este iPhone."
    static let pairFailed = "No se pudo emparejar. Pide otro código en «Aparatos» e inténtalo de nuevo."
    static let storeFailed = "No se pudo guardar el emparejamiento en este iPhone. Revisa que tenga un código de desbloqueo."
    static let lockedTitle = "finco está bloqueado"
    static let unlockReason = "Abrir finco"
    static let unlockButton = "Abrir con Face ID"
    static let unlockFailed = "No se pudo confirmar que eres tú."
    static let connecting = "Conectando con tu Mac…"
    static let outageTitle = "Tu Mac no contesta"
    static let outageIntro = "Revisa, en este orden:"
    static let outageChecks = [
        "Que tu Mac esté encendida y despierta.",
        "Que Tailscale esté encendido en este iPhone y en tu Mac.",
        "Que el hogar esté abierto en finco de tu Mac.",
        "Que la puerta del teléfono esté encendida en «Aparatos».",
    ]
    static let retry = "Intentar otra vez"
    static let ok = "Aceptar"
    static let cancel = "Cancelar"
}
