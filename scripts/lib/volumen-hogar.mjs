// The encrypted household volume: create it, open it with a fingerprint, close it, recover it with the code.
//
// An AES-256 APFS sparse bundle made with `diskutil image` (`hdiutil` is deprecated in macOS 27) and attached with
// `hdiutil attach`, the only attach that can refuse auto-open. Its
// passphrase IS the recovery code (`volumen-codigo.mjs`); the Secure Enclave key wraps that passphrase, so a
// fingerprint opens the volume in about a second and the code alone opens it on any other Mac. It mounts at
// `<raiz>/hogares` and only there, only when that folder is empty: a file written under a mount point while the volume
// is closed lands in clear and is hidden when the volume mounts.
//
// Closing stops finco's own processes first (they hold the ledger), then ejects, and never forces: a program that is
// not finco's and holds the volume keeps it open, and the person is told which one.
import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync, lstatSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, join } from "node:path";
import { codigoNuevo, codigoParaMostrar, normalizarCodigo } from "./volumen-codigo.mjs";
import { crearLlave, desenvolverSecreto, envolverSecreto, falloVolumen } from "./volumen-llave.mjs";
import { conCerrojo, estaMontado, imagenEnPunto, leerEstadoVolumen, rutasDelVolumen } from "./volumen-estado.mjs";
import { razonDeApertura } from "./hogares-mac.mjs";

export { falloVolumen };

/**
 * What `volumen.mjs abrir` prints, one line each. The Mac window reads them from its server's output
 * (`scripts/ventana-mac/Destino.swift`): it does not time its start while the household opens, because opening waits for a
 * touch, and starts timing again once the household is open.
 */
export const LINEAS_DE_APERTURA = Object.freeze({
  empieza: "volumen: abriendo tu hogar",
  abierto: "volumen: abierto",
  yaAbierto: "volumen: ya estaba abierto",
});

export const TAMANO_POR_DEFECTO = "64g";
const NOMBRE_DEL_VOLUMEN = "finco-hogar";
const INTENTOS_DEL_CODIGO = 3;

function ejecutarProceso(programa, args, { entrada, plazoMs = 120000 } = {}) {
  const r = spawnSync(programa, args, { input: entrada, timeout: plazoMs, maxBuffer: 4 << 20, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  return { estado: r.status ?? 1, salida: r.stdout ?? "", errores: r.stderr ?? "" };
}

const unaLinea = (t) => String(t).trim().split("\n")[0].replace(/\s+/g, " ").slice(0, 200);

/** Writes a private file whose bytes the caller wipes: 0600 from creation, so no other reader ever sees it wider. */
function escribirPrivado(ruta, bytes) {
  writeFileSync(ruta, bytes, { mode: 0o600, flag: "wx" });
  chmodSync(ruta, 0o600);
}

/**
 * Refuses unless `punto` is an empty folder (it is created, private, when it does not exist) and says what is there:
 * mounting over files would hide them and a later write under it would land in clear.
 */
function exigirPuntoVacio(punto) {
  let t = null;
  try { t = lstatSync(punto); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (t === null) { mkdirSync(punto, { recursive: true, mode: 0o700 }); return; }
  if (t.isSymbolicLink() || !t.isDirectory()) throw falloVolumen("volumen-punto-ocupado", `El punto de montaje no es una carpeta vacía (es ${t.isSymbolicLink() ? "un enlace" : "un archivo"}): no monto encima.`);
  const nombres = readdirSync(punto);
  if (nombres.length === 0) return;
  const vistos = nombres.slice(0, 5).join(", ");
  throw falloVolumen("volumen-punto-ocupado", `El punto de montaje no está vacío: tiene ${nombres.length} ${nombres.length === 1 ? "entrada" : "entradas"} (${vistos}${nombres.length > 5 ? `, y ${nombres.length - 5} más` : ""}). No monto encima para no esconderlas.`);
}

function exigirPropia(identidad, raiz, punto) {
  if (identidad(raiz, punto) !== "propia") throw falloVolumen("volumen-punto-ajeno", "En el punto de montaje hay otro disco, no el hogar de finco: no lo toco.");
}

function adjuntar(raiz, passphrase, ejecutar, punto, montado, identidad) {
  const { imagen } = rutasDelVolumen(raiz);
  // diskutil image can hide a mount, but has no option to disable auto-open explicitly.
  const r = ejecutar("hdiutil", ["attach", "-plist", "-stdinpass", "-noautoopen", "-nobrowse", "-mountpoint", punto, imagen], { entrada: passphrase });
  if (montado(raiz, punto)) { exigirPropia(identidad, raiz, punto); return; }
  const texto = `${r.errores}\n${r.salida}`;
  if (/incorrect passphrase|authentication error/i.test(texto)) throw falloVolumen("volumen-codigo-incorrecto", "El código no abre el volumen.");
  throw falloVolumen("volumen-no-monto", `El volumen no se montó: ${unaLinea(r.errores || r.salida) || "sin detalle"}.`);
}

/** The state of the volume for a person or a script: no volume, closed, or open. */
export function estadoDelVolumen(raiz) {
  const e = leerEstadoVolumen(raiz);
  if (e === null) return { configurado: false, activo: false, abierto: false };
  return { configurado: true, activo: e.activo, abierto: identidadFresca(raiz) === "propia" };
}

/**
 * Creates the volume. Nothing is created until the person has typed the code back correctly; a failure removes what was
 * made, so there is never a half volume with a code nobody saw. `mostrarCodigo(texto)` must put the code on the
 * person's screen and nowhere else (`pantalla.mjs`); `pedirCodigo()` returns what they typed.
 */
export function crearVolumen(options) {
  return conCerrojo(options.raiz, "operacion", () => createUnderLock(options));
}

function createUnderLock({ raiz, mostrarCodigo, pedirCodigo, tamano = TAMANO_POR_DEFECTO, ejecutar = ejecutarProceso, azar, opcionesLlave = {} }) {
  const r = rutasDelVolumen(raiz);
  if (leerEstadoVolumen(raiz) !== null) throw falloVolumen("volumen-ya-existe", "Ya hay un volumen cifrado en esta instalación: no creo otro encima.");
  if (!/^\d+[kmgtKMGT]$/.test(tamano)) throw falloVolumen("volumen-tamano-invalido", "El tamaño del volumen no es válido (ejemplo: 64g).");
  const canonico = codigoNuevo(azar);
  mostrarCodigo(codigoParaMostrar(canonico));
  let confirmado = false;
  for (let i = 0; i < INTENTOS_DEL_CODIGO && !confirmado; i++) confirmado = normalizarCodigo(pedirCodigo()) === canonico;
  if (!confirmado) throw falloVolumen("volumen-codigo-distinto", "El código que tecleaste no es el que te mostré: no creé nada.");

  mkdirSync(r.dir, { mode: 0o700 });
  const secreto = Buffer.from(canonico);
  try {
    const hecho = ejecutar("diskutil", ["image", "--stdinpassphrase", "create", "blank", "--encrypt", "--format", "UDSB", "--size", tamano, "--volumeName", NOMBRE_DEL_VOLUMEN, r.imagen], { entrada: secreto });
    if (hecho.estado !== 0) throw falloVolumen("volumen-no-creado", `No pude crear el volumen: ${unaLinea(hecho.errores || hecho.salida) || "sin detalle"}.`);
    crearLlave(r.blob, { raiz, ...opcionesLlave });
    envolverSecreto(r.blob, r.envuelto, secreto, { raiz, ...opcionesLlave });
    escribirPrivado(r.estado, JSON.stringify({ formato: 1, activo: false }) + "\n");
  } catch (e) {
    rmSync(r.dir, { recursive: true, force: true });
    throw e;
  } finally { secreto.fill(0); }
  return { creado: true };
}

/** Makes the volume the household's home: from here the restore points and the advisor's log are read from it. */
export function activarVolumen(raiz) {
  const r = rutasDelVolumen(raiz);
  if (leerEstadoVolumen(raiz) === null) throw falloVolumen("volumen-no-configurado", "No hay un volumen cifrado que activar.");
  const tmp = `${r.estado}.tmp-${process.pid}`;
  escribirPrivado(tmp, JSON.stringify({ formato: 1, activo: true }) + "\n");
  renameSync(tmp, r.estado);
}

// Opening, closing and the status line ask the system again; the resolvers on every request use the remembered attach.
const identidadFresca = (raiz, punto) => imagenEnPunto(raiz, punto, { reverificar: true });

/**
 * What the window's launcher runs: nothing when the volume does not own the household yet, otherwise the same locked
 * open as every other caller. Whether it is mounted is read only under the lock a close holds, so a window opened
 * during a close waits for the eject and then asks for the touch instead of trusting a mount that is about to go.
 */
export function abrirSiHaceFalta(options) {
  const e = leerEstadoVolumen(options.raiz);
  if (e === null || !e.activo) return { sinVolumen: true };
  return abrirVolumen(options);
}

/**
 * Opens the volume with a touch. `sinInteraccion` is what a scheduled job uses: it fails at once, with no prompt, and
 * mounts nothing. Returns `{yaAbierto}`; the passphrase lives in memory for the length of one `hdiutil` or `diskutil` call.
 * `alEmpezar` runs once, before the lock and the touch: from there the open can take as long as a close in progress and
 * the person's touch.
 */
export function abrirVolumen({ raiz, sinInteraccion = false, razon = razonDeApertura(raiz), punto, ejecutar = ejecutarProceso, montado = estaMontado, identidad = identidadFresca, opcionesLlave = {}, alEmpezar = () => {} }) {
  const r = rutasDelVolumen(raiz);
  punto ??= r.punto;
  if (leerEstadoVolumen(raiz) === null) throw falloVolumen("volumen-no-configurado", "Esta instalación no tiene un volumen cifrado.");
  alEmpezar();
  return conCerrojo(raiz, "operacion", () => {
    if (montado(raiz, punto)) { exigirPropia(identidad, raiz, punto); return { yaAbierto: true }; }
    exigirPuntoVacio(punto);
    const secreto = desenvolverSecreto(r.blob, r.envuelto, { sinInteraccion, razon, raiz, ...opcionesLlave });
    try {
      // The touch can take as long as the person likes: what was in the folder before it is not what is there now.
      if (montado(raiz, punto)) throw falloVolumen("volumen-punto-ocupado", "El punto se montó mientras esperaba tu huella: no monto encima.");
      exigirPuntoVacio(punto);
      adjuntar(raiz, secreto, ejecutar, punto, montado, identidad);
    } finally { secreto.fill(0); }
    return { yaAbierto: false };
  }, sinInteraccion ? { esperaMs: 0 } : {});
}

/**
 * The fingerprint path is gone (another Mac, or a fingerprint was added or removed and the chip key stopped working):
 * the code opens the volume and a NEW chip key wraps it. The old pair is replaced only after the new one is whole, and
 * a crash between the two renames leaves a pair that does not match, which the code repairs by running this again.
 */
export function recuperarVolumen({ raiz, pedirCodigo, punto, ejecutar = ejecutarProceso, montado = estaMontado, identidad = identidadFresca, opcionesLlave = {} }) {
  const r = rutasDelVolumen(raiz);
  punto ??= r.punto;
  if (leerEstadoVolumen(raiz) === null) throw falloVolumen("volumen-no-configurado", "Esta instalación no tiene un volumen cifrado.");
  return conCerrojo(raiz, "operacion", () => {
    if (montado(raiz, punto)) { exigirPropia(identidad, raiz, punto); throw falloVolumen("volumen-abierto", "El volumen está abierto: ciérralo antes de recuperarlo con el código."); }
    const canonico = normalizarCodigo(pedirCodigo());
    if (canonico === null) throw falloVolumen("volumen-codigo-invalido", "El código no tiene el formato de 32 caracteres: revísalo y repite.");
    exigirPuntoVacio(punto);
    const secreto = Buffer.from(canonico);
    let acquired = false;
    const nuevoBlob = `${r.blob}.nuevo`, nuevoEnvuelto = `${r.envuelto}.nuevo`;
    try {
      adjuntar(raiz, secreto, ejecutar, punto, montado, identidad);
      acquired = true;
      rmSync(nuevoBlob, { force: true });
      rmSync(nuevoEnvuelto, { force: true });
      crearLlave(nuevoBlob, { raiz, ...opcionesLlave });
      envolverSecreto(nuevoBlob, nuevoEnvuelto, secreto, { raiz, ...opcionesLlave });
      renameSync(nuevoBlob, r.blob);
      renameSync(nuevoEnvuelto, r.envuelto);
    } catch (e) {
      if (acquired && montado(raiz, punto)) {
        exigirPropia(identidad, raiz, punto);
        ejecutar("diskutil", ["eject", punto]);
        if (montado(raiz, punto)) throw falloVolumen("volumen-recuperacion-abierta", "No pude renovar la llave ni cerrar el hogar; sigue abierto.");
      }
      throw e;
    } finally { secreto.fill(0); }
    return { recuperado: true };
  });
}

// ---- close -------------------------------------------------------------------------------------------------------

/** The processes that hold files open on the mounted volume: `lsof -F pc` gives `p<pid>` and `c<command>` per process. */
function tenedoresPorDefecto(punto) {
  const r = ejecutarProceso("lsof", ["-nP", "-F", "pc", "--", punto]);
  const lista = [];
  for (const linea of r.salida.split("\n")) {
    if (linea.startsWith("p")) lista.push({ pid: Number(linea.slice(1)), comando: "" });
    else if (linea.startsWith("c") && lista.length) lista.at(-1).comando = linea.slice(1);
  }
  return lista.filter((t) => Number.isInteger(t.pid) && t.pid !== process.pid);
}

/** A finco process: node running one of this installation's scripts, by the absolute path or from its working folder. */
function leerProcesoPorDefecto(pid) {
  const ps = (key) => ejecutarProceso("/bin/ps", ["-ww", "-o", `${key}=`, "-p", String(pid)]).salida.trim();
  const cwd = ejecutarProceso("lsof", ["-a", "-d", "cwd", "-F", "n", "-p", String(pid)]).salida.split("\n").find(l => l.startsWith("n"))?.slice(1) ?? "";
  return { executable: ps("comm"), comando: ps("command"), cwd };
}

function esProcesoDeFinco({ executable, comando, cwd }, raiz) {
  if (!executable || basename(executable) !== "node") return false;
  const argv0 = [executable, "node"].find(n => comando.startsWith(n + " "));
  if (!argv0) return false;
  const args = comando.slice(argv0.length + 1).replace(/^(?:--no-warnings +)*/, "");
  const absolute = join(raiz, "scripts") + "/";
  const script = args.startsWith(absolute) ? args.slice(absolute.length) : cwd === raiz && /^(?:\.\/)?scripts\//.test(args) ? args.replace(/^(?:\.\/)?scripts\//, "") : "";
  return /^[\w-]+\.mjs(?: |$)/.test(script);
}

const esperarPor = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Closes the volume. finco's own processes that hold it get SIGTERM and are waited for (the app and its jobs finish
 * what they are writing); anything else that holds it stops the close, and is named. Nothing is ever forced: forcing
 * the detach under an open ledger damages what its holder sees.
 */
export function cerrarVolumen({ raiz, ejecutar = ejecutarProceso, montado = estaMontado, identidad = identidadFresca, tenedores = tenedoresPorDefecto, leerProceso = leerProcesoPorDefecto, terminar = (pid) => process.kill(pid, "SIGTERM"), esperar = esperarPor, esperaMs = 10000 }) {
  const r = rutasDelVolumen(raiz);
  return conCerrojo(raiz, "operacion", () => cerrarSinCerrojo({ raiz, r, ejecutar, montado, identidad, tenedores, leerProceso, terminar, esperar, esperaMs }));
}

function cerrarSinCerrojo({ raiz, r, ejecutar, montado, identidad, tenedores, leerProceso, terminar, esperar, esperaMs }) {
  if (!montado(raiz, r.punto)) return { yaCerrado: true };
  exigirPropia(identidad, raiz, r.punto);
  const ajenos = () => {
    const propios = [], otros = [];
    for (const t of tenedores(r.punto)) (esProcesoDeFinco(leerProceso(t.pid), raiz) ? propios : otros).push(t);
    return { propios, otros };
  };
  let { propios, otros } = ajenos();
  for (const t of propios) {
    if (!esProcesoDeFinco(leerProceso(t.pid), raiz)) continue;
    try { terminar(t.pid); } catch (e) { if (e.code !== "ESRCH") throw e; }
  }
  for (let t = 0; propios.length && t < esperaMs; t += 250) {
    esperar(250);
    ({ propios, otros } = ajenos());
  }
  if (propios.length || otros.length) {
    const nombres = [...new Set([...propios, ...otros].map((t) => basename(t.comando || "un programa")))].slice(0, 5).join(", ");
    throw falloVolumen("volumen-ocupado", `El hogar sigue abierto porque ${nombres} lo está usando. No fuerzo el cierre: termínalo y repite.`);
  }
  for (let intento = 0; intento < 3; intento++) {
    exigirPropia(identidad, raiz, r.punto);
    const e = ejecutar("diskutil", ["eject", r.punto]);
    if (!montado(raiz, r.punto)) return { yaCerrado: false };
    const quien = /dissented by PID \d+ \(([^)]*)\)/.exec(e.errores + e.salida)?.[1];
    if (intento === 2) throw falloVolumen("volumen-ocupado", `No se pudo cerrar el hogar${quien ? `: ${basename(quien)} lo tiene abierto` : ""}. No fuerzo el cierre.`);
    esperar(1000);
  }
  return { yaCerrado: false };
}
