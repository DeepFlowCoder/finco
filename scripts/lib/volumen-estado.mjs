// Where the encrypted household volume is and what state it is in. Pure reads of a few small files and one `stat`, no
// process, so the household resolvers can ask on every call without a cycle (they import this; it imports nothing of finco).
//
// On disk, all of it outside the volume and none of it household data:
//   <raiz>/volumen/estado.json       {formato, activo}: `activo` is the switch that routes the household into the volume
//   <raiz>/volumen/hogar.sparsebundle  the encrypted bands (what the daily backup uploads)
//   <raiz>/volumen/llave.blob        the chip key's wrapped blob, 0600: useless without this Mac's chip and a fingerprint
//   <raiz>/volumen/codigo.envuelto   the recovery code wrapped by that key, 0600
//   <raiz>/volumen/uso               its mtime is the last time something used the household
// The volume mounts at `<raiz>/hogares`, so `hogares/<id>/…` is where the household already is, and what stays with the
// installation but holds household data (restore points, the advisor's log) sits beside the generations, in `_retenido/`.
import { closeSync, lstatSync, openSync, readFileSync, utimesSync } from "node:fs";
import { join, resolve } from "node:path";

export const DIR_VOLUMEN = "volumen";
export const PUNTO_DE_MONTAJE = "hogares";
export const CARPETA_RETENIDA = "_retenido";
/** The `data/` entries that hold household data and live in the volume once it is active. The rest stay in `<raiz>/data`. */
export const RETENIDOS_EN_EL_VOLUMEN = Object.freeze(["restauracion", "asesor"]);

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

/**
 * The folder that holds the entry `nombre` of the installation's `data/`: `<raiz>/data` for everything, except the
 * entries that hold household data once the volume is active, which sit in the volume (`hogares/_retenido`). When the
 * volume is closed that path does not exist yet, and nothing creates it: every writer asks `raizHogar` first.
 */
export function dirRetenidaDeInstalacion(raiz, nombre) {
  raiz = resolve(raiz);
  return RETENIDOS_EN_EL_VOLUMEN.includes(nombre) && volumenActivo(raiz)
    ? join(raiz, PUNTO_DE_MONTAJE, CARPETA_RETENIDA)
    : join(raiz, "data");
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
