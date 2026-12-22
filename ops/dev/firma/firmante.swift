// firmante — the maintainer's signer for a release: a P-256 key that lives in the Mac's Secure Enclave and signs with Touch ID.
//
// Why a helper: `node:crypto` cannot reach the Secure Enclave. The key never leaves the chip; the file the helper keeps
// (`dataRepresentation`) is an opaque handle only that chip can use, so it is not a secret and can sit in the maintainer's
// home. The helper is signed ad hoc (`codesign -s -`): CryptoKit keys held as a handle, not as a keychain item, need no
// entitlement. `prueba-enclave.sh` is the proof of that claim on a real Mac; read it before trusting this file.
//
//   firmante disponible                         exit 0 when this Mac has a Secure Enclave
//   firmante crear <handle> [--sin-huella]      makes the key, writes the handle (0600), prints the public key (DER, base64)
//   firmante publica <handle>                   prints the public key (DER, base64)
//   firmante firmar <handle> <mensaje>          Touch ID, then prints the signature (DER, base64) of the file's bytes
//
// `--sin-huella` exists only for the proof on a Mac with no one at the keyboard; the release key is made without it.
import CryptoKit
import Foundation
import LocalAuthentication
import Security

func salir(_ texto: String, _ codigo: Int32 = 1) -> Never {
    FileHandle.standardError.write(Data((texto + "\n").utf8))
    exit(codigo)
}

let args = CommandLine.arguments
guard args.count >= 2 else { salir("uso: firmante disponible | crear <handle> [--sin-huella] | publica <handle> | firmar <handle> <mensaje>", 2) }

func leer(_ ruta: String) -> Data {
    guard let d = FileManager.default.contents(atPath: ruta) else { salir("no pude leer \(ruta)") }
    return d
}

func abrir(_ ruta: String, motivo: String) -> SecureEnclave.P256.Signing.PrivateKey {
    let contexto = LAContext()
    contexto.localizedReason = motivo
    do { return try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: leer(ruta), authenticationContext: contexto) }
    catch { salir("no pude abrir la llave: \(error)") }
}

switch args[1] {
case "disponible":
    exit(SecureEnclave.isAvailable ? 0 : 1)
case "crear":
    guard args.count >= 3 else { salir("falta el archivo del handle", 2) }
    guard SecureEnclave.isAvailable else { salir("este Mac no tiene Secure Enclave") }
    if FileManager.default.fileExists(atPath: args[2]) { salir("\(args[2]) ya existe: no se sobrescribe una llave") }
    var banderas: SecAccessControlCreateFlags = [.privateKeyUsage]
    if !args.contains("--sin-huella") { banderas.insert(.biometryAny) }
    var error: Unmanaged<CFError>?
    guard let control = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, banderas, &error) else { salir("control de acceso: \(String(describing: error))") }
    do {
        let llave = try SecureEnclave.P256.Signing.PrivateKey(accessControl: control)
        guard FileManager.default.createFile(atPath: args[2], contents: llave.dataRepresentation, attributes: [.posixPermissions: 0o600]) else { salir("no pude escribir el handle") }
        print(llave.publicKey.derRepresentation.base64EncodedString())
    } catch { salir("no pude crear la llave: \(error)") }
case "publica":
    guard args.count >= 3 else { salir("falta el archivo del handle", 2) }
    print(abrir(args[2], motivo: "Leer la llave pública de finco").publicKey.derRepresentation.base64EncodedString())
case "firmar":
    guard args.count >= 4 else { salir("falta el handle o el mensaje", 2) }
    let llave = abrir(args[2], motivo: "Firmar una versión de finco")
    do { print(try llave.signature(for: leer(args[3])).derRepresentation.base64EncodedString()) }
    catch { salir("no pude firmar: \(error)") }
default:
    salir("orden desconocida: \(args[1])", 2)
}
