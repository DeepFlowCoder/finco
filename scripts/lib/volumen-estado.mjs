// Where the encrypted household volume is and what state it is in. A device change means a mount exists, not that it belongs to this installation.
//
// On disk, all of it outside the volume and none of it household data:
//   <raiz>/volumen/estado.json       {formato, activo}: `activo` is the switch that routes the household into the volume
//   <raiz>/volumen/hogar.sparsebundle  the encrypted bands (what the daily backup uploads)
//   <raiz>/volumen/llave.blob        the chip key's wrapped blob, 0600: useless without this Mac's chip and a fingerprint
//   <raiz>/volumen/codigo.envuelto   the recovery code wrapped by that key, 0600
//   <raiz>/volumen/uso               its mtime is the last time something used the household
// The volume mounts at `<raiz>/hogares`, so `hogares/<id>/…` is where the household already is, and what stays with the
// installation but holds household data (restore points, the advisor's log, personas.json, the write-act logs) sits beside the generations, in `_retenido/`.
import { closeSync, lstatSync, openSync, readFileSync, utimesSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tomarCandados, liberarAlSalir } from "./candado-escritura.mjs";
import { encryptedEntry } from "./hogar-retenido.mjs";
import { join, resolve, sep } from "node:path";

const DIR_VOLUMEN = "volumen";
const PUNTO_DE_MONTAJE = "hogares";
export const CARPETA_RETENIDA = "_retenido";
const falloEstado = (codigo, texto) => Object.assign(new Error(texto), { codigo });
const tipo = (ruta) => { try { return lstatSync(ruta); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

export function rutasDelVolumen(raiz) {
  const dir = join(resolve(raiz), DIR_VOLUMEN);
  return {
    dir,
    imagen: join(dir, "hogar.sparsebundle"),
    blob: join(dir, "llave.blob"),
    envuelto: join(dir, "codigo.envuelto"),
    estado: join(dir, "estado.json"),
    uso: join(dir, "uso"),
    guardia: join(dir, "guardia.pid"),
    sleepPending: join(dir, "cierre-pendiente"),
    punto: join(resolve(raiz), PUNTO_DE_MONTAJE),
  };
}

/**
 * The volume's state, or null when this installation has none. A state file that exists and is not ours is an error,
 * never "no volume": the household would then be read from the plain folders next to an encrypted one.
 */
export function leerEstadoVolumen(raiz) {
  const ruta = rutasDelVolumen(raiz).estado;
  if (!tipo(ruta)) return null;
  let d;
  try { d = JSON.parse(readFileSync(ruta, "utf8")); } catch { d = null; }
  if (d?.formato !== 1 || typeof d.activo !== "boolean") throw falloEstado("volumen-estado-ilegible", "No puedo leer el estado del volumen cifrado: no abro el hogar sin saber dónde está.");
  return { formato: 1, activo: d.activo };
}

/** True once the household lives in the volume (a created volume that nothing was moved into is not active). */
export const volumenActivo = (raiz) => leerEstadoVolumen(raiz)?.activo === true;

/** Is a filesystem mounted on the mount point? A mounted volume has another device number than the folder that holds it. */
export function estaMontado(raiz, punto = rutasDelVolumen(raiz).punto) {
  const a = tipo(punto);
  const b = tipo(resolve(raiz));
  return a !== null && b !== null && a.isDirectory() && a.dev !== b.dev;
}

const propiaVista = new Map();

/** Device numbers tell us whether a mount exists. Only the system's image inventory identifies its backing file. */
export function imagenEnPunto(raiz, punto = rutasDelVolumen(raiz).punto, { reverificar = false } = {}) {
  if (!estaMontado(raiz, punto)) return "ninguna";
  // The inventory costs two synchronous processes and every resolver asks. Only "propia" is remembered, under the mount's
  // device, inode and birth time: another disk changes the device, and a remount of the same image may reuse the key,
  // which is harmless because it is still this installation's image. Open, close and status ask again.
  const t = tipo(punto);
  const clave = `${punto}\0${t.dev}:${t.ino}:${t.birthtimeMs}`;
  if (!reverificar && propiaVista.get(punto) === clave) return "propia";
  propiaVista.delete(punto);
  try {
    const opts = { timeout: 5000, maxBuffer: 4 << 20 };
    const plist = spawnSync("/usr/bin/hdiutil", ["info", "-plist"], opts);
    if (plist.status !== 0) return "ajena";
    const json = spawnSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], { ...opts, input: plist.stdout });
    if (json.status !== 0) return "ajena";
    const imagen = realpathSync(rutasDelVolumen(raiz).imagen), aqui = realpathSync(punto);
    for (const i of JSON.parse(json.stdout).images) {
      if (!i["image-path"]) continue;
      let respaldo;
      try { respaldo = realpathSync(i["image-path"]); } catch { continue; }
      if (respaldo === imagen && i["system-entities"]?.some(e => e["mount-point"] && realpathSync(e["mount-point"]) === aqui)) { propiaVista.set(punto, clave); return "propia"; }
    }
  } catch { /* An unreadable inventory grants no authority over any device. */ }
  return "ajena";
}

/**
 * The folder that holds the entry `nombre` of the installation's `data/`: `<raiz>/data` for everything, except the
 * entries that hold household data once the volume is active, which sit in the volume (`hogares/_retenido`). When the
 * volume is closed that path does not exist yet, and nothing creates it: every writer asks `raizHogar` first.
 */
export function dirRetenidaDeInstalacion(raiz, nombre) {
  raiz = resolve(raiz);
  return nombre && encryptedEntry(`data/${nombre}`) && volumenActivo(raiz)
    ? join(raiz, PUNTO_DE_MONTAJE, CARPETA_RETENIDA)
    : join(raiz, "data");
}

/** Resolve both a logical retained path and a previously resolved one at the I/O boundary, not at module import. */
export function retainedPath(path) {
  const parts = resolve(path).split(sep);
  for (let i = 0; i < parts.length; i++) {
    const existing = parts[i] === PUNTO_DE_MONTAJE && parts[i + 1] === CARPETA_RETENIDA;
    const entry = existing ? parts.slice(i + 2).join(sep) : encryptedEntry(parts.slice(i).join("/"));
    if (!entry) continue;
    const root = parts.slice(0, i).join(sep) || sep;
    if (!existing && !volumenActivo(root)) continue;
    if (imagenEnPunto(root) !== "propia") throw falloEstado("hogar-cerrado", "El hogar está cerrado: no accedo a sus archivos.");
    return join(root, PUNTO_DE_MONTAJE, CARPETA_RETENIDA, entry);
  }
  return path;
}

/** Working copies must share the encrypted filesystem; do not recreate its mount point after a close. */
export function volumeWorkRoot(root, fallback) {
  if (!volumenActivo(root)) return fallback;
  if (imagenEnPunto(root) !== "propia") throw falloEstado("hogar-cerrado", "Abre el hogar antes de copiar sus datos.");
  return rutasDelVolumen(root).punto;
}

/** An idle window receiver must be found by the same graceful close as a writer, even when it has no ledger open. */
export function holdForWindow(root, server) {
  if (!volumenActivo(root)) return;
  const fd = openSync(volumeWorkRoot(root), "r");
  try {
    if (imagenEnPunto(root) !== "propia") throw falloEstado("hogar-cerrado", "El hogar está cerrado.");
    server.once("close", () => closeSync(fd));
  } catch (e) { closeSync(fd); throw e; }
}

/** The household was just used. Throttled by the marker's own mtime, so a busy window writes it a few times a minute at most. */
export function marcarUso(raiz, { ahora = Date.now(), cadaMs = 10000 } = {}) {
  try {
    const { uso } = rutasDelVolumen(raiz);
    const t = tipo(uso);
    if (!t) { closeSync(openSync(uso, "a", 0o600)); return; }
    if (ahora - t.mtimeMs < cadaMs) return;
    utimesSync(uso, new Date(ahora), new Date(ahora));
  } catch { /* with no volume there is no marker to keep */ }
}

/** The regular lock family publishes its owner atomically and never touches the mount or image directory. */
export function conCerrojo(raiz, nombre, fn, { esperaMs = 60000 } = {}) {
  const recurso = join(rutasDelVolumen(raiz).dir, nombre);
  const limite = performance.now() + esperaMs;
  let lock;
  for (;;) {
    try { lock = tomarCandados([recurso], { acto: `volumen.${nombre}` }, [], { sinVerificarHogar: true }); break; }
    catch (e) {
      if (e.codigo !== "escritura-en-curso") throw e;
      if (e.huerfano || performance.now() >= limite) throw falloEstado("volumen-ocupado-por-otro-acto", "Otro acto tiene el candado del hogar. Comprueba los candados antes de repetir.");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  const desarmar = liberarAlSalir(lock);
  try { return fn(); } finally { desarmar(); lock.liberar(); }
}
