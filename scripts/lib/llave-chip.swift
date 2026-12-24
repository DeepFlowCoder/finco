// llave-chip: keeps a secret behind a Secure Enclave key that only this Mac's chip and a fingerprint can use.
//
// The key is a CryptoKit P-256 key made inside the chip. Only its wrapped blob (`dataRepresentation`) leaves it, and
// the blob is useless without this chip. No keychain item and no provisioning profile are involved, so an ad hoc signed
// build should be enough. Neither claim is proven until `ops/dev/volumen-aceptacion.mjs llave` runs on an unlocked Mac:
// that run makes a blob with one build and opens it with another.
//
//   llave-chip crear <blob> [--uso acuerdo|firma] [--politica biometria|presencia]
//   llave-chip envolver <blob> <envuelto> --contexto <texto>      secret on stdin; needs no touch
//   llave-chip desenvolver <blob> <envuelto> --contexto <texto> [--razon <texto>] [--sin-interaccion]
//                                                                 touch, then the secret on stdout (a pipe, never a terminal)
//   llave-chip firmar <blob> [--razon <texto>] [--sin-interaccion]   message on stdin; touch, then a DER signature on stdout
//   llave-chip clave-publica <blob> [--uso acuerdo|firma]         the public key, x9.63 hex
//   llave-chip vigilar-sueno -- <programa> [argumentos]           runs the program, and waits for it, before each sleep
//
// Diagnostics are one JSON line on stderr; stdout carries only what the command returns. Exit codes: 0 done, 2 usage,
// 3 no Secure Enclave, 4 the policy cannot be built, 5 the key was not made, 6 wrapping failed, 7 no fingerprint to ask
// for, 8 the person did not authenticate, 9 the wrapped file is not ours, 10 the key did not open the secret.
import CryptoKit
import Foundation
import IOKit
import IOKit.pwr_mgt
import LocalAuthentication

let VERSION_ENVUELTO: UInt8 = 1

func emitir(_ o: [String: Any]) {
  let d = try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])
  FileHandle.standardError.write(d)
  FileHandle.standardError.write(Data("\n".utf8))
}

func fallar(_ o: [String: Any], _ code: Int32) -> Never {
  var x = o
  x["ok"] = false
  emitir(x)
  exit(code)
}

func leer(_ p: String) -> Data {
  guard let d = FileManager.default.contents(atPath: p) else { fallar(["error": "no-puedo-leer", "ruta": p], 2) }
  return d
}

/// 0600 from the first byte (a rename of a private temporary), so no reader sees the file wider than that.
func escribir(_ d: Data, _ p: String) {
  let tmp = p + ".tmp-\(getpid())"
  let fd = open(tmp, O_WRONLY | O_CREAT | O_EXCL, 0o600)
  guard fd >= 0 else { fallar(["error": "no-puedo-escribir", "ruta": p], 2) }
  let n = d.withUnsafeBytes { write(fd, $0.baseAddress, d.count) }
  guard n == d.count, fsync(fd) == 0, close(fd) == 0, rename(tmp, p) == 0 else {
    unlink(tmp)
    fallar(["error": "no-puedo-escribir", "ruta": p], 2)
  }
}

func opcion(_ nombre: String, _ args: [String]) -> String? {
  guard let i = args.firstIndex(of: nombre), i + 1 < args.count else { return nil }
  return args[i + 1]
}

/// The error name the caller branches on. -1004 is `interactionNotAllowed`, the refusal a scheduled job must get.
func nombreDeError(_ e: Error) -> String {
  let ns = e as NSError
  if ns.domain == LAError.errorDomain {
    switch ns.code {
    case LAError.notInteractive.rawValue: return "interaccion-no-permitida"
    case LAError.userCancel.rawValue, LAError.appCancel.rawValue, LAError.systemCancel.rawValue: return "autenticacion-cancelada"
    case LAError.biometryLockout.rawValue: return "biometria-bloqueada"
    case LAError.biometryNotEnrolled.rawValue, LAError.biometryNotAvailable.rawValue: return "biometria-no-disponible"
    default: break
    }
  }
  return "llave-no-abre"
}

func controlDeAcceso(_ politica: String) -> SecAccessControl {
  let banderas: SecAccessControlCreateFlags
  switch politica {
  case "biometria": banderas = [.privateKeyUsage, .biometryCurrentSet]
  case "presencia": banderas = [.privateKeyUsage, .userPresence]
  default: fallar(["error": "politica-desconocida", "politica": politica], 2)
  }
  var err: Unmanaged<CFError>?
  guard let ac = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, banderas, &err) else {
    fallar(["error": "politica-invalida", "detalle": "\(String(describing: err?.takeRetainedValue()))"], 4)
  }
  return ac
}

/// The context the person's touch is asked in. Touch ID first (a human wait), then the same context signs the chip call,
/// so there is ONE prompt. With `sinInteraccion` it never prompts: a scheduled job gets the refusal at once.
func contexto(razon: String, sinInteraccion: Bool) -> LAContext {
  let ctx = LAContext()
  if sinInteraccion { ctx.interactionNotAllowed = true; return ctx }
  var e: NSError?
  guard ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &e) else {
    fallar(["paso": "autenticar", "error": "biometria-no-disponible", "detalle": e?.localizedDescription ?? ""], 7)
  }
  let sem = DispatchSemaphore(value: 0)
  var exito = false
  var fallo: Error?
  ctx.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: razon) { ok, err in
    exito = ok
    fallo = err
    sem.signal()
  }
  sem.wait()
  guard exito else { fallar(["paso": "autenticar", "error": fallo.map(nombreDeError) ?? "autenticacion-cancelada"], 8) }
  return ctx
}

func llaveDeAcuerdo(_ blob: String, _ ctx: LAContext?) -> SecureEnclave.P256.KeyAgreement.PrivateKey {
  do {
    if let ctx = ctx { return try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: leer(blob), authenticationContext: ctx) }
    return try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: leer(blob))
  } catch { fallar(["paso": "abrir-llave", "error": "llave-no-abre", "detalle": "\(error)"], 10) }
}

func derivar(_ shared: SharedSecret, _ efimera: P256.KeyAgreement.PublicKey, _ destino: P256.KeyAgreement.PublicKey, _ info: String) -> SymmetricKey {
  shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: efimera.x963Representation + destino.x963Representation,
                                 sharedInfo: Data(info.utf8), outputByteCount: 32)
}

func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }

func crear(_ args: [String]) {
  guard SecureEnclave.isAvailable else { fallar(["error": "secure-enclave-no-disponible"], 3) }
  let uso = opcion("--uso", args) ?? "acuerdo"
  let ac = controlDeAcceso(opcion("--politica", args) ?? "biometria")
  do {
    let blob: Data
    switch uso {
    case "acuerdo": blob = try SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl: ac).dataRepresentation
    case "firma": blob = try SecureEnclave.P256.Signing.PrivateKey(accessControl: ac).dataRepresentation
    default: fallar(["error": "uso-desconocido", "uso": uso], 2)
    }
    escribir(blob, args[2])
    emitir(["ok": true, "paso": "crear", "uso": uso, "blob_bytes": blob.count])
  } catch { fallar(["paso": "crear", "error": "llave-no-creada", "detalle": "\(error)"], 5) }
}

func clavePublica(_ args: [String]) {
  do {
    if (opcion("--uso", args) ?? "acuerdo") == "firma" {
      print(hex(try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: leer(args[2])).publicKey.x963Representation))
    } else {
      print(hex(llaveDeAcuerdo(args[2], nil).publicKey.x963Representation))
    }
  } catch { fallar(["paso": "clave-publica", "error": "llave-no-abre", "detalle": "\(error)"], 10) }
}

func envolver(_ args: [String]) {
  guard let info = opcion("--contexto", args) else { fallar(["error": "falta-contexto"], 2) }
  let secreto = FileHandle.standardInput.readDataToEndOfFile()
  guard !secreto.isEmpty else { fallar(["error": "secreto-vacio"], 2) }
  do {
    let destino = llaveDeAcuerdo(args[2], nil).publicKey
    let efimera = P256.KeyAgreement.PrivateKey()
    let shared = try efimera.sharedSecretFromKeyAgreement(with: destino)
    let caja = try AES.GCM.seal(secreto, using: derivar(shared, efimera.publicKey, destino, info))
    escribir(Data([VERSION_ENVUELTO]) + efimera.publicKey.x963Representation + caja.combined!, args[3])
    emitir(["ok": true, "paso": "envolver"])
  } catch { fallar(["paso": "envolver", "error": "no-envuelve", "detalle": "\(error)"], 6) }
}

func desenvolver(_ args: [String]) {
  guard let info = opcion("--contexto", args) else { fallar(["error": "falta-contexto"], 2) }
  // Node's pipe on Darwin is a connected Unix socket pair. Never emit the code to a terminal, file or network socket.
  let fd = FileHandle.standardOutput.fileDescriptor
  var state = stat(), peer = sockaddr()
  var length = socklen_t(MemoryLayout<sockaddr>.size)
  guard fstat(fd, &state) == 0,
        (state.st_mode & S_IFMT) == S_IFIFO || (getpeername(fd, &peer, &length) == 0 && Int32(peer.sa_family) == AF_UNIX)
    else { fallar(["error": "salida-no-es-tuberia"], 2) }
  let d = leer(args[3])
  guard d.count > 66, d[d.startIndex] == VERSION_ENVUELTO else { fallar(["paso": "desenvolver", "error": "envuelto-ajeno"], 9) }
  let ctx = contexto(razon: opcion("--razon", args) ?? "abrir tu hogar de finco", sinInteraccion: args.contains("--sin-interaccion"))
  let llave = llaveDeAcuerdo(args[2], ctx)
  do {
    let efimera = try P256.KeyAgreement.PublicKey(x963Representation: d.dropFirst(1).prefix(65))
    let shared = try llave.sharedSecretFromKeyAgreement(with: efimera)
    let caja = try AES.GCM.SealedBox(combined: Data(d.dropFirst(66)))
    let secreto = try AES.GCM.open(caja, using: derivar(shared, efimera, llave.publicKey, info))
    FileHandle.standardOutput.write(secreto)
  } catch { fallar(["paso": "desenvolver", "error": nombreDeError(error), "detalle": "\(error)"], 10) }
}

func firmar(_ args: [String]) {
  let ctx = contexto(razon: opcion("--razon", args) ?? "firmar con la llave de este Mac", sinInteraccion: args.contains("--sin-interaccion"))
  do {
    let llave = try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: leer(args[2]), authenticationContext: ctx)
    FileHandle.standardOutput.write(try llave.signature(for: FileHandle.standardInput.readDataToEndOfFile()).derRepresentation)
  } catch { fallar(["paso": "firmar", "error": nombreDeError(error), "detalle": "\(error)"], 10) }
}

// ---- vigilar-sueno -----------------------------------------------------------------------------------------------

final class Vigilante {
  var puerto: io_connect_t = 0
  var comando: [String] = []
}
let vigilante = Vigilante()

/// Runs the command and waits for it BEFORE the Mac is allowed to sleep: the volume is closed by the time the lid is.
// IOMessage.h defines these as macros Swift cannot import: iokit_common_msg(0x270) and (0x280).
let MENSAJE_PUEDE_DORMIR: natural_t = 0xE000_0270
let MENSAJE_VA_A_DORMIR: natural_t = 0xE000_0280

func alDormir(_ refcon: UnsafeMutableRawPointer?, _ servicio: io_service_t, _ mensaje: natural_t, _ argumento: UnsafeMutableRawPointer?) {
  switch mensaje {
  case MENSAJE_PUEDE_DORMIR:
    IOAllowPowerChange(vigilante.puerto, Int(bitPattern: argumento))
  case MENSAJE_VA_A_DORMIR:
    let p = Process()
    p.executableURL = URL(fileURLWithPath: vigilante.comando[0])
    p.arguments = Array(vigilante.comando.dropFirst())
    do {
      try p.run(); p.waitUntilExit()
      if p.terminationStatus != 0 { emitir(["error": "sin-cierre-al-dormir"]) }
    }
    catch { emitir(["error": "sin-cierre-al-dormir"]) }
    IOAllowPowerChange(vigilante.puerto, Int(bitPattern: argumento))
  default: break
  }
}

func vigilarSueno(_ args: [String]) {
  guard let i = args.firstIndex(of: "--"), i + 1 < args.count else { fallar(["error": "falta-programa"], 2) }
  vigilante.comando = Array(args[(i + 1)...])
  var aviso: IONotificationPortRef?
  var objeto: io_object_t = 0
  vigilante.puerto = IORegisterForSystemPower(nil, &aviso, alDormir, &objeto)
  guard vigilante.puerto != 0, let aviso = aviso else { fallar(["error": "sin-aviso-de-sueno"], 11) }
  CFRunLoopAddSource(CFRunLoopGetCurrent(), IONotificationPortGetRunLoopSource(aviso).takeUnretainedValue(), .defaultMode)
  emitir(["ok": true, "paso": "vigilar-sueno"])
  CFRunLoopRun()
}

let a = CommandLine.arguments
switch a.count > 1 ? a[1] : "" {
case "crear" where a.count >= 3: crear(a)
case "clave-publica" where a.count >= 3: clavePublica(a)
case "envolver" where a.count >= 4: envolver(a)
case "desenvolver" where a.count >= 4: desenvolver(a)
case "firmar" where a.count >= 3: firmar(a)
case "vigilar-sueno": vigilarSueno(a)
default:
  FileHandle.standardError.write(Data("uso: llave-chip crear|envolver|desenvolver|firmar|clave-publica|vigilar-sueno (ver el encabezado)\n".utf8))
  exit(2)
}
