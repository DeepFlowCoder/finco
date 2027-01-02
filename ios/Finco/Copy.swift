/// Everything the person reads that the app draws itself; the pages inside the web view are the Mac's own.
enum Copy {
    static let pairTitle = "Empareja este iPhone con tu Mac"
    static let pairAgainTitle = "Empareja este iPhone otra vez"
    static let pairHelp = "En finco de tu Mac, abre «Aparatos» y pulsa «Emparejar un aparato» con tu nombre. Escanea el código QR que aparece o escribe su código de 8 caracteres."
    // Shown for a refusal at the door and for a pairing this iPhone can no longer read or hand to its page, so it says
    // only what the person needs: the app does not know whether the Mac closed the session.
    static func pairAgainHelp(household: String?) -> String {
        let of = household.map { " el hogar «\($0)»" } ?? " finco"
        return "Este iPhone necesita un código nuevo para abrir\(of) de tu Mac. Pide uno en «Aparatos»."
    }
    static let pairAnother = "Emparejar otro hogar"
    static let pairBack = "Volver a mi hogar"
    static let householdsTitle = "Tus hogares en este iPhone"
    static let householdPeople = "Personas de este hogar"
    static let closeList = "Cerrar"
    static let pairAnotherInfo = "Cómo emparejar otro hogar"
    static let pairAnotherHelp = "Para el segundo hogar de tu Mac, escribe el nombre de tu Mac con el puerto que muestra «Aparatos», como tu-mac.tail0000.ts.net:8194."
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
    // Before «Entrar»: the door has not spent the code.
    static let cannotKeep = "Este iPhone no puede guardar el emparejamiento sin un código de desbloqueo. Activa uno en Ajustes e inténtalo de nuevo: el código de «Aparatos» no se usó."
    static let forgetFailed = "No se pudo borrar el emparejamiento anterior de este iPhone. Inténtalo otra vez."
    // After «Entrar»: the door spent the code and opened a session that this iPhone does not keep.
    static let storeFailedClosed = "Este iPhone no pudo guardar el emparejamiento, así que tu Mac ya cerró esa sesión. Pide otro código en «Aparatos»."
    // A session the door may have opened that this iPhone neither keeps nor saw closed (OpenSessionNotices).
    static let openSessionTitle = "Quizá quedó abierta una sesión de este iPhone"
    static func openSessionRow(host: String, household: String?, sentAt: String, zone: String) -> String {
        let of = household.map { " (hogar «\($0)»)" } ?? ""
        return "Este iPhone mandó «Entrar» a \(host)\(of) el \(sentAt), hora de este iPhone (\(zone))."
    }
    static let openSessionHelp = "Tu Mac pudo abrir una sesión para ese emparejamiento, que no terminó, y este iPhone no confirmó que se cerró. En «Aparatos» de esa Mac, la columna «Emparejado» usa la hora de la Mac: si tu Mac está en otra zona horaria, verás otra hora. Revoca una fila solo si es la única de navegador emparejada en ese momento. Si no la distingues de otra, no revoques ninguna: una sesión que nadie usa caduca sola."
    static let understood = "Entendido"
    static let lockedTitle = "finco está bloqueado"
    static let unlockReason = "Abrir finco"
    static let unlockButton = "Abrir con Face ID"
    static let unlockFailed = "No se pudo confirmar que eres tú."
    static let lockPairAgain = "Emparejar este iPhone otra vez"
    static func lockPairAgainNote(household: String) -> String {
        let of = household.isEmpty ? "" : " de «\(household)»"
        return "Volver a emparejar olvida el emparejamiento\(of) en este iPhone: necesitarás un código nuevo de «Aparatos». No cierra la sesión en tu Mac."
    }
    static let connecting = "Conectando con tu Mac…"
    static let outageTitle = "Tu Mac no contesta"
    static let outageIntro = "Revisa, en este orden:"
    static let outageChecks = [
        "Que tu Mac esté encendida y despierta.",
        "Que Tailscale esté encendido en este iPhone y en tu Mac.",
        "Que el hogar esté abierto en finco de tu Mac.",
        "Que la puerta del teléfono esté encendida en «Aparatos».",
    ]
    static let appTooOldTitle = "Actualiza finco en TestFlight"
    static let appTooOldBody = "Tu Mac ya usa una versión de finco que esta app no entiende. Abre TestFlight en este iPhone y actualiza finco. Tu emparejamiento sigue aquí: no tienes que emparejar otra vez."
    static let doorTooOldTitle = "finco en tu Mac necesita su actualización"
    static let doorTooOldBody = "Esta app es más nueva que la versión de finco de tu Mac. La actualización de la Mac solo la instala el administrador del hogar. Avísale; cuando la instale, pulsa «Intentar otra vez». Tu emparejamiento sigue aquí."
    static let retry = "Intentar otra vez"
    static let ok = "Aceptar"
    static let cancel = "Cancelar"

    // «Anota un gasto»: the native screen, for Siri and for when the Mac does not answer.
    static let gastoOpen = "Anota un gasto"
    static let gastoTitle = "Anota un gasto"
    static let gastoPlaceholder = "230 tacos amex"
    static let gastoSend = "Anotar"
    static let gastoHomeQuestion = "¿En qué hogar?"
    static let gastoChooseHome = "Elige el hogar antes de anotar."
    static let gastoNoHome = "Este iPhone aún no tiene la llave «Gasto». Empareja abajo con el QR de «Aparatos», o pulsa «Conectar el atajo «Gasto»» en finco."
    static let gastoEmpty = "Escribe el gasto, por ejemplo «230 tacos amex»."
    static let gastoInvalid = "Cada gasto va en una línea de hasta 300 caracteres, sin caracteres de control."
    static let gastoCannotKeep = "No se pudo guardar el gasto en este iPhone, así que no se mandó. Desbloquea el iPhone e inténtalo otra vez."
    static let gastoReadOnly = "Tu persona solo puede mirar en este hogar, así que no recibe llave para anotar. Quien administra el hogar puede permitirlo en «Aparatos»."
    static let gastoResend = "Mandar ahora"
    static let gastoNothingWaits = "No espera ningún gasto."
    static let gastoPairTitle = "Llave «Gasto»"
    static let gastoPairHelp = "En «Aparatos» de tu Mac pulsa «Emparejar el atajo «Gasto»» y escanea su QR, o escribe su código. La llave solo puede anotar gastos."
    static let gastoScan = "Escanear el QR de «Gasto»"
    static let gastoPairAgain = "Emparejar otra vez"
    static let gastoPairNow = "Emparejar"
    static let gastoPairOpen = "Emparejar otro hogar"
    static let gastoNotACode = "Ese código no es del atajo «Gasto». Usa el QR de «Emparejar el atajo «Gasto»» en «Aparatos»."
    static let gastoPairFailed = "No se pudo emparejar. Pide otro código en «Aparatos» e inténtalo de nuevo."
    static let gastoPairNotKept = "Este iPhone no pudo guardar la llave y el código ya se usó. Pide otro en «Aparatos»."
    static let gastoNoAnswer = "Tu Mac no contesta. Revisa que esté encendida y que Tailscale esté encendido; el código dura 2 minutos."
    static let gastoClose = "Cerrar"
    static let gastoSiriNoHome = "Este iPhone aún no está emparejado con finco. Abre finco y empareja la llave «Gasto»."
    static func gastoWaiting(_ count: Int) -> String {
        count == 1 ? "En este iPhone espera 1 gasto." : "En este iPhone esperan \(count) gastos."
    }
    /// The screen shows the count once, in its own line; Siri has no such line, so its words carry it.
    static let gastoSavedNote = "Guardado en este iPhone. Se manda cuando tu Mac conteste."
    static func gastoNotPairedNote(home: String) -> String {
        "Este iPhone dejó de estar emparejado con finco en \(home). Empareja otra vez y se mandan."
    }
    static func gastoSaved(_ count: Int) -> String { "\(gastoSavedNote) \(gastoWaiting(count))" }
    static func gastoNotPaired(home: String, waiting: Int) -> String {
        "Este iPhone dejó de estar emparejado con finco en \(home). \(gastoWaiting(waiting)) Empareja otra vez y se mandan."
    }
    static func gastoPaired(_ home: String) -> String { "Listo: este iPhone ya anota gastos en \(home)." }
    static func gastoRefused(_ reason: String) -> String {
        switch reason {
        case "sin-ventana": return "El código venció o ya se usó. Pide otro en «Aparatos»."
        case "codigo-incorrecto": return "El código no es el correcto. Revísalo: tres fallos lo cierran."
        case "ventana-cerrada": return "Tres fallos cerraron el código. Pide otro en «Aparatos»."
        case "nodo-desconocido": return "Este iPhone no aparece en Tailscale. Abre Tailscale, conéctalo e inténtalo otra vez."
        case "otro-nodo": return "Ese código era de otro aparato y se cerró. Pide otro en finco de este iPhone."
        default: return gastoPairFailed
        }
    }
}
