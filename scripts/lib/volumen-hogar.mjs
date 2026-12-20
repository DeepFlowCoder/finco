// The encrypted household volume: create it, open it with a fingerprint, close it, recover it with the code.
//
// An AES-256 APFS sparse bundle made and attached with `diskutil image` (`hdiutil` is deprecated in macOS 27). Its
// passphrase IS the recovery code (`volumen-codigo.mjs`); the Secure Enclave key wraps that passphrase, so a
// fingerprint opens the volume in about a second and the code alone opens it on any other Mac. It mounts at
// `<raiz>/hogares` and only there, only when that folder is empty: a file written under a mount point while the volume
// is closed lands in clear and is hidden when the volume mounts.
//
// Closing stops finco's own processes first (they hold the ledger), then ejects, and never forces: a program that is
// not finco's and holds the volume keeps it open, and the person is told which one.
import { chmodSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync, lstatSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, join } from "node:path";
import { codigoNuevo, codigoParaMostrar, normalizarCodigo } from "./volumen-codigo.mjs";
import { crearLlave, desenvolverSecreto, envolverSecreto, falloVolumen } from "./volumen-llave.mjs";
import { conCerrojo, estaMontado, leerEstadoVolumen, rutasDelVolumen } from "./volumen-estado.mjs";

export { falloVolumen };

const TAMANO_POR_DEFECTO = "64g";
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
export function exigirPuntoVacio(punto) {
  let t = null;
  try { t = lstatSync(punto); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (t === null) { mkdirSync(punto, { recursive: true, mode: 0o700 }); return; }
  if (t.isSymbolicLink() || !t.isDirectory()) throw falloVolumen("volumen-punto-ocupado", `El punto de montaje no es una carpeta vacía (es ${t.isSymbolicLink() ? "un enlace" : "un archivo"}): no monto encima.`);
  const nombres = readdirSync(punto);
  if (nombres.length === 0) return;
  const vistos = nombres.slice(0, 5).join(", ");
  throw falloVolumen("volumen-punto-ocupado", `El punto de montaje no está vacío: tiene ${nombres.length} ${nombres.length === 1 ? "entrada" : "entradas"} (${vistos}${nombres.length > 5 ? `, y ${nombres.length - 5} más` : ""}). No monto encima para no esconderlas.`);
}

const real = (ruta) => { try { return realpathSync(ruta); } catch { return ruta; } };

/**
 * Whose disk is mounted at `punto`: «propia» (this installation's image), «ajena» (any other filesystem there) or
 * «ninguna». A different device number only proves there IS a disk; this says which. `hdiutil info` is read-only (the
 * deprecated tool is never asked to create or attach); where it cannot answer, only a disk image counts as ours.
 */
export function imagenEnPunto(raiz, punto, ejecutar = ejecutarProceso) {
  if (!estaMontado(raiz, punto)) return "ninguna";
  const info = ejecutar("hdiutil", ["info", "-plist"]);
  const json = info.estado === 0 ? ejecutar("plutil", ["-convert", "json", "-o", "-", "-"], { entrada: info.salida }) : null;
  if (json?.estado === 0) {
    let imagenes = [];
    try { imagenes = JSON.parse(json.salida).images ?? []; } catch { imagenes = []; }
    const nuestra = real(rutasDelVolumen(raiz).imagen), aqui = real(punto);
    const propia = imagenes.some((i) => real(i["image-path"] ?? "") === nuestra && (i["system-entities"] ?? []).some((e) => e["mount-point"] && real(e["mount-point"]) === aqui));
    return propia ? "propia" : "ajena";
  }
  const d = ejecutar("diskutil", ["info", "-plist", punto]);
  const tipo = d.estado === 0 ? ejecutar("plutil", ["-convert", "json", "-o", "-", "-"], { entrada: d.salida }) : null;
  try { return JSON.parse(tipo?.salida ?? "{}").BusProtocol === "Disk Image" ? "propia" : "ajena"; } catch { return "ajena"; }
}

function exigirPropia(identidad, raiz, punto) {
  if (identidad(raiz, punto) !== "propia") throw falloVolumen("volumen-punto-ajeno", "En el punto de montaje hay otro disco, no el hogar de finco: no lo toco.");
}

function adjuntar(raiz, passphrase, ejecutar, punto, montado, identidad) {
  const { imagen } = rutasDelVolumen(raiz);
  const r = ejecutar("diskutil", ["image", "--plist", "--stdinpassphrase", "attach", "--nobrowse", "--mountPoint", punto, imagen], { entrada: passphrase });
  if (montado(raiz, punto)) { exigirPropia(identidad, raiz, punto); return; }
  const texto = `${r.errores}\n${r.salida}`;
  if (/incorrect passphrase/i.test(texto)) throw falloVolumen("volumen-codigo-incorrecto", "El código no abre el volumen.");
  throw falloVolumen("volumen-no-monto", `El volumen no se montó: ${unaLinea(r.errores || r.salida) || "sin detalle"}.`);
}

/** The state of the volume for a person or a script: no volume, closed, or open. */
export function estadoDelVolumen(raiz) {
  const e = leerEstadoVolumen(raiz);
  if (e === null) return { configurado: false, activo: false, abierto: false };
  return { configurado: true, activo: e.activo, abierto: estaMontado(raiz) };
}

/**
 * Creates the volume. Nothing is created until the person has typed the code back correctly; a failure removes what was
 * made, so there is never a half volume with a code nobody saw. `mostrarCodigo(texto)` must put the code on the
 * person's screen and nowhere else (`pantalla.mjs`); `pedirCodigo()` returns what they typed.
 */
export function crearVolumen({ raiz, mostrarCodigo, pedirCodigo, tamano = TAMANO_POR_DEFECTO, ejecutar = ejecutarProceso, azar, opcionesLlave = {} }) {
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

/**
 * Opens the volume with a touch. `sinInteraccion` is what a scheduled job uses: it fails at once, with no prompt, and
 * mounts nothing. Returns `{yaAbierto}`; the passphrase lives in memory for the length of one `diskutil` call.
 */
export function abrirVolumen({ raiz, sinInteraccion = false, razon, punto, ejecutar = ejecutarProceso, montado = estaMontado, identidad = (r, p) => imagenEnPunto(r, p, ejecutar), opcionesLlave = {} }) {
  const r = rutasDelVolumen(raiz);
  punto ??= r.punto;
  if (leerEstadoVolumen(raiz) === null) throw falloVolumen("volumen-no-configurado", "Esta instalación no tiene un volumen cifrado.");
  return conCerrojo(raiz, "operacion", () => {
    if (montado(raiz, punto)) { exigirPropia(identidad, raiz, punto); return { yaAbierto: true }; }
    exigirPuntoVacio(punto);
    const secreto = desenvolverSecreto(r.blob, r.envuelto, { sinInteraccion, razon, raiz, ...opcionesLlave });
    try {
      // The touch can take as long as the person likes: what was in the folder before it is not what is there now.
      exigirPuntoVacio(punto);
      adjuntar(raiz, secreto, ejecutar, punto, montado, identidad);
    } finally { secreto.fill(0); }
    return { yaAbierto: false };
  });
}

/**
 * The fingerprint path is gone (another Mac, or a fingerprint was added or removed and the chip key stopped working):
 * the code opens the volume and a NEW chip key wraps it. The old pair is replaced only after the new one is whole, and
 * a crash between the two renames leaves a pair that does not match, which the code repairs by running this again.
 */
export function recuperarVolumen({ raiz, pedirCodigo, punto, ejecutar = ejecutarProceso, montado = estaMontado, identidad = (r, p) => imagenEnPunto(r, p, ejecutar), opcionesLlave = {} }) {
  const r = rutasDelVolumen(raiz);
  punto ??= r.punto;
  if (leerEstadoVolumen(raiz) === null) throw falloVolumen("volumen-no-configurado", "Esta instalación no tiene un volumen cifrado.");
  return conCerrojo(raiz, "operacion", () => {
    if (montado(raiz, punto)) throw falloVolumen("volumen-abierto", "El volumen está abierto: ciérralo antes de recuperarlo con el código.");
    const canonico = normalizarCodigo(pedirCodigo());
    if (canonico === null) throw falloVolumen("volumen-codigo-invalido", "El código no tiene el formato de 32 caracteres: revísalo y repite.");
    exigirPuntoVacio(punto);
    const secreto = Buffer.from(canonico);
    const nuevoBlob = `${r.blob}.nuevo`, nuevoEnvuelto = `${r.envuelto}.nuevo`;
    try {
      adjuntar(raiz, secreto, ejecutar, punto, montado, identidad);
      rmSync(nuevoBlob, { force: true });
      rmSync(nuevoEnvuelto, { force: true });
      crearLlave(nuevoBlob, { raiz, ...opcionesLlave });
      envolverSecreto(nuevoBlob, nuevoEnvuelto, secreto, { raiz, ...opcionesLlave });
      renameSync(nuevoBlob, r.blob);
      renameSync(nuevoEnvuelto, r.envuelto);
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
  const comando = unaLinea(ejecutarProceso("ps", ["-o", "command=", "-p", String(pid)]).salida);
  const cwd = ejecutarProceso("lsof", ["-a", "-d", "cwd", "-F", "n", "-p", String(pid)]).salida.split("\n").find((l) => l.startsWith("n"))?.slice(1) ?? "";
  return { comando, cwd };
}

export function esProcesoDeFinco({ comando, cwd }, raiz) {
  // The program is node itself and the script is the one node runs: a path of this installation that appears later in
  // another program's arguments (an editor, a `grep`) is not finco. Anything that does not parse is someone else's.
  const m = /^\S*\/node(?: -\S+)* (.+)$/.exec(comando);
  if (!m) return false;
  const guion = m[1];
  return guion.startsWith(join(raiz, "scripts") + "/") || (cwd === raiz && /^(\.\/)?scripts\/[\w-]+\.mjs( |$)/.test(guion));
}

const esperarPor = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Closes the volume. finco's own processes that hold it get SIGTERM and are waited for (the app and its jobs finish
 * what they are writing); anything else that holds it stops the close, and is named. Nothing is ever forced: forcing
 * the detach under an open ledger damages what its holder sees.
 */
export function cerrarVolumen({ raiz, ejecutar = ejecutarProceso, montado = estaMontado, identidad = (r, p) => imagenEnPunto(r, p, ejecutar), tenedores = tenedoresPorDefecto, leerProceso = leerProcesoPorDefecto, terminar = (pid) => process.kill(pid, "SIGTERM"), esperar = esperarPor, esperaMs = 10000 }) {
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
  for (const t of propios) { try { terminar(t.pid); } catch { /* it ended on its own */ } }
  for (let t = 0; propios.length && t < esperaMs; t += 250) {
    esperar(250);
    ({ propios, otros } = ajenos());
  }
  if (propios.length || otros.length) {
    const nombres = [...new Set([...propios, ...otros].map((t) => basename(t.comando || "un programa")))].slice(0, 5).join(", ");
    throw falloVolumen("volumen-ocupado", `El hogar sigue abierto porque ${nombres} lo está usando. No fuerzo el cierre: termínalo y repite.`);
  }
  for (let intento = 0; intento < 3; intento++) {
    const e = ejecutar("diskutil", ["eject", r.punto]);
    if (!montado(raiz, r.punto)) return { yaCerrado: false };
    const quien = /dissented by PID \d+ \(([^)]*)\)/.exec(e.errores + e.salida)?.[1];
    if (intento === 2) throw falloVolumen("volumen-ocupado", `No se pudo cerrar el hogar${quien ? `: ${basename(quien)} lo tiene abierto` : ""}. No fuerzo el cierre.`);
    esperar(1000);
  }
  return { yaCerrado: false };
}
