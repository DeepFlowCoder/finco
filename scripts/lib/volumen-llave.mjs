// The Node side of the chip helper (`llave-chip.swift`): finds or builds the binary and turns its answers into the
// refusals the rest of finco speaks. The helper is generic (any secret, any context label, and a signing key too),
// so another key that must live in the chip, such as the release-signing one, calls it the same way.
//
// The secret leaves the helper only on its stdout, and only into a pipe: it goes straight to the `diskutil` that
// needs it and is never written to a file or to the person's screen.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const CONTEXTO_DEL_HOGAR = "finco-hogar-v1";
const FUENTE = join(dirname(fileURLToPath(import.meta.url)), "llave-chip.swift");

export const falloVolumen = (codigo, texto) => Object.assign(new Error(texto), { codigo });

/** What the helper's error names mean for the person; one place, so every caller refuses in the same words. */
const MENSAJES = Object.freeze({
  "interaccion-no-permitida": ["llave-sin-interaccion", "Abrir el hogar pide tu huella y aquí no se puede pedir: ábrelo desde la ventana de finco."],
  "autenticacion-cancelada": ["llave-cancelada", "No se confirmó tu huella: el hogar sigue cerrado."],
  "biometria-bloqueada": ["llave-cancelada", "Touch ID está bloqueado; desbloquéalo con la contraseña de la Mac y repite."],
  "biometria-no-disponible": ["llave-sin-biometria", "Esta Mac no tiene una huella registrada para abrir el hogar. Usa el código de recuperación."],
  "llave-no-abre": ["llave-invalida", "La llave del chip ya no abre el hogar (cambió una huella o es otra Mac). Usa el código de recuperación."],
  "secure-enclave-no-disponible": ["llave-sin-chip", "Esta Mac no tiene Secure Enclave."],
  "envuelto-ajeno": ["llave-envuelto-ajeno", "El archivo del código envuelto no es de finco: no lo abro."],
});

function ejecutarPorDefecto(bin, args, { entrada, plazoMs }) {
  const r = spawnSync(bin, args, { input: entrada, timeout: plazoMs, maxBuffer: 1 << 20, stdio: ["pipe", "pipe", "pipe"] });
  return { estado: r.status, salida: r.stdout ?? Buffer.alloc(0), errores: String(r.stderr ?? ""), senal: r.signal };
}

/** The helper's last JSON line on stderr, or null: that line is its whole diagnosis. */
function diagnostico(errores) {
  for (const linea of errores.trim().split("\n").reverse()) {
    try { return JSON.parse(linea); } catch { /* not the diagnosis line */ }
  }
  return null;
}

/**
 * The helper's binary. `FC_LLAVE_BIN` is the one the app's package carries (a Mac without the developer tools has no
 * `swiftc`); otherwise it is built from the source beside this file and cached by the source's hash, so a changed
 * source can never be answered by an old binary. The build is renamed into place: two processes building at once
 * cannot leave half a binary at the good path.
 */
export function binarioLlave({ raiz, env = process.env, compilar = compilarFuente } = {}) {
  if (env.FC_LLAVE_BIN) {
    if (!existsSync(env.FC_LLAVE_BIN)) throw falloVolumen("llave-sin-ayudante", "No encuentro el ayudante de la llave del chip.");
    return env.FC_LLAVE_BIN;
  }
  const sha = createHash("sha256").update(readFileSync(FUENTE)).digest("hex").slice(0, 16);
  const carpeta = join(raiz, "volumen", "bin");
  const bin = join(carpeta, `llave-chip-${sha}`);
  if (existsSync(bin)) return bin;
  mkdirSync(carpeta, { recursive: true, mode: 0o700 });
  const tmp = `${bin}.${process.pid}`;
  try {
    compilar(FUENTE, tmp);
    chmodSync(tmp, 0o700);
    renameSync(tmp, bin);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw falloVolumen("llave-sin-ayudante", e.codigo === "llave-sin-swiftc" ? e.message : "No pude compilar el ayudante de la llave del chip.");
  }
  return bin;
}

function compilarFuente(fuente, destino) {
  const r = spawnSync("swiftc", ["-O", "-swift-version", "5", `-target`, `${process.arch === "x64" ? "x86_64" : "arm64"}-apple-macos12.0`, fuente, "-o", destino], { stdio: ["ignore", "ignore", "pipe"], timeout: 300000 });
  if (r.error?.code === "ENOENT") throw falloVolumen("llave-sin-swiftc", "Falta swiftc (xcode-select --install) para compilar el ayudante de la llave del chip.");
  if (r.status !== 0) throw new Error("swiftc falló");
}

/** One call of the helper; throws the refusal its diagnosis names. Returns what it wrote to stdout. */
export function llamarLlave(args, { raiz, bin = binarioLlave({ raiz }), entrada, plazoMs = 120000, ejecutar = ejecutarPorDefecto } = {}) {
  const r = ejecutar(bin, args, { entrada, plazoMs });
  if (r.estado === 0) return r.salida;
  const d = diagnostico(r.errores);
  const [codigo, texto] = MENSAJES[d?.error] ?? ["llave-fallo", "La llave del chip no respondió."];
  throw falloVolumen(codigo, texto);
}

export const crearLlave = (blob, opciones) => llamarLlave(["crear", blob], opciones);

/** Wraps `secreto` under the chip key of `blob`; needs no touch, only the key's public half. */
export const envolverSecreto = (blob, envuelto, secreto, opciones) =>
  llamarLlave(["envolver", blob, envuelto, "--contexto", CONTEXTO_DEL_HOGAR], { ...opciones, entrada: secreto });

/** The secret behind a touch, as a Buffer the caller must wipe. `sinInteraccion` fails at once, with no prompt. */
export const desenvolverSecreto = (blob, envuelto, { sinInteraccion = false, razon = "abrir tu hogar de finco", ...opciones } = {}) =>
  llamarLlave(["desenvolver", blob, envuelto, "--contexto", CONTEXTO_DEL_HOGAR, "--razon", razon, ...(sinInteraccion ? ["--sin-interaccion"] : [])], opciones);
