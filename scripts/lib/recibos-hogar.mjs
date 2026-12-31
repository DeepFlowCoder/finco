// The receipts of a shared book as the household keeps them: `data/libro/recibos/<sha256>.<ext>`. A save stages a receipt as
// `.parcial-<sha256>.<ext>` (a name the household export leaves out) and gives it its own name after the expense that names it is
// committed. Whoever opens or copies the household closes a publication that was cut off here, under the household's write lock, so
// that what they see is the version before the save or the whole version after it. Only a shared book is ever touched.
import { createHash } from "node:crypto";
import { closeSync, constants, copyFileSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { claveDeRecurso, inventarioDeCandados, raizDeInstalacion, recursoDelHogar, retirarCandadoHuerfano } from "./candado-escritura.mjs";
import { anotarEfecto } from "./escritura-real.mjs";
import { dirRetenida } from "./hogar-unidad.mjs";

export const MAX_RECIBO_BYTES = 10 * 1024 * 1024;
const TIPO_LIBRO = "libro-compartido";
const PARCIAL = /^\.parcial-([0-9a-f]{64})\.(pdf|jpg|png)$/;
export const hashDe = (b) => createHash("sha256").update(b).digest("hex");
const error = (motivo) => Object.assign(new Error(motivo), { motivo });
export const carpetaDeRecibos = (dirDatos) => join(dirDatos, "libro", "recibos");

/** Reads at most `max` bytes of a regular file the open itself did not follow a link to; the cap holds while it reads, not only at the size check. */
export function leerAcotado(ruta, max = MAX_RECIBO_BYTES) {
  let fd;
  try { fd = openSync(ruta, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch (e) {
    if (e?.code === "ELOOP") throw error("recibo-invalido");
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) throw error("recibo-invalido");
    const b = Buffer.alloc(max + 1);
    let n = 0, r;
    while (n < b.length && (r = readSync(fd, b, n, b.length - n, null)) > 0) n += r;
    if (n > max) throw error("recibo-invalido");
    return b.subarray(0, n);
  } finally { closeSync(fd); }
}

/** The write record of the household chosen, kept with the installation and not inside a generation. */
export const registroDelHogar = (dirDatos) => join(dirRetenida(dirDatos, "invocaciones-escritura.log"), "invocaciones-escritura.log");

/** Refuses a path that leaves `base` or has a link on the way to it, a dangling one included; a name that is not there yet ends the walk. */
export function exigirSinEnlaces(base, abs) {
  const rel = relative(base, abs);
  if (rel.startsWith("..") || isAbsolute(rel)) throw error("hogar-fuera-de-raiz");
  let actual = base;
  for (const parte of rel.split(sep).filter(Boolean)) {
    actual = join(actual, parte);
    let st;
    try { st = lstatSync(actual); } catch (e) { if (e?.code === "ENOENT") return; throw e; }
    if (st.isSymbolicLink()) throw error("hogar-fuera-de-raiz");
  }
}

/**
 * Locks whose owner died inside one of the book's own acts. A save or a start cut off by a kill leaves its lock behind and the
 * next access, whichever it is, must not be refused for it; a live holder or another act's lock is never touched.
 */
export function retirarHuerfanosDelLibro(rutas) {
  // A write also holds the household's own resource, which is where an act killed halfway may be found.
  const raices = new Set(rutas.map(raizDeInstalacion).filter(Boolean));
  const claves = new Set([...rutas, ...[...raices].map(recursoDelHogar)].map(claveDeRecurso));
  return inventarioDeCandados()
    .filter((c) => claves.has(c.clave) && c.estado === "huerfano" && /^libro-compartido/.test(c.dueno?.autor?.acto ?? ""))
    .filter((c) => retirarCandadoHuerfano(c.clave, c.dueno.token).retirado).length;
}

/** The staged receipts of a cut-off save, by file name. */
export function recibosPendientes(dirDatos) {
  try { return readdirSync(carpetaDeRecibos(dirDatos)).filter((n) => PARCIAL.test(n)); } catch (e) { if (e?.code === "ENOENT") return []; throw e; }
}

/** The bytes of a file when they hash to `sha`; null when it is absent, unreadable or another file. */
function conHuella(ruta, sha) {
  try { const b = leerAcotado(ruta); return hashDe(b) === sha ? b : null; } catch { return null; }
}
/** A migrated ledger carries the book's tables whatever its household is; only a started book has its identity row. */
const libroIniciado = (db) => { try { return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'lc_libro'").get() && db.prepare("SELECT 1 FROM lc_libro").get()); } catch { return false; } };
const existe = (ruta) => { try { lstatSync(ruta); return true; } catch (e) { if (e?.code === "ENOENT") return false; throw e; } };
const esCompartido = (dirConfig) => { try { return JSON.parse(leerAcotado(join(dirConfig, "tipo-hogar.json"), 4096).toString("utf8"))?.tipo === TIPO_LIBRO; } catch { return false; } };

/**
 * Closes every cut-off publication of a shared book; the caller holds the household's write lock. `abrir()` gives the ledger to
 * judge by (the live one read-only, or the fixed copy an export made); `base` is the root of the installation. The household of
 * finances has no such book and nothing in it is touched. For a shared book, a staged receipt whose expense names its exact
 * file (hash and path) takes its name; one that duplicates a verified receipt in place goes; one whose ledger answered and
 * holds no expense with that hash goes. Anything else (an unreadable ledger or staged file, another file under the final name,
 * another path for the same hash) is kept, because it may be the only copy, and the call fails with `recibos-por-verificar`.
 * The effect is written down once, in the household's own record, as the household's and not as any person's.
 * @returns {number} how many staged files were closed
 */
export function cerrarRecibosPendientes({ base, dirDatos, dirConfig, abrir }) {
  const carpeta = carpetaDeRecibos(dirDatos), registro = registroDelHogar(dirDatos);
  exigirSinEnlaces(base, carpeta); exigirSinEnlaces(base, registro);
  const nombres = recibosPendientes(dirDatos);
  if (!nombres.length) return 0;
  let db = null;
  try { db = abrir(); } catch { db = null; }
  let cerrados = 0, sinCerrar = 0, nota = true;
  try {
    const iniciado = db ? libroIniciado(db) : false;
    if (!iniciado && !esCompartido(dirConfig)) return 0;
    for (const nombre of nombres) {
      const [, sha, ext] = PARCIAL.exec(nombre);
      const parcial = join(carpeta, nombre), destino = join(carpeta, `${sha}.${ext}`);
      // null when the ledger could not answer, which proves nothing.
      let filas = null;
      try { filas = db?.prepare("SELECT recibo_ruta FROM lc_gasto WHERE recibo_sha256 = ?").all(sha) ?? null; } catch { filas = null; }
      if (!lstatSync(parcial).isFile() || filas === null) sinCerrar++;
      else if (filas.length === 0) { rmSync(parcial); cerrados++; }
      else if (!filas.some((f) => f.recibo_ruta === `libro/recibos/${sha}.${ext}`)) sinCerrar++;
      else if (conHuella(destino, sha)) { rmSync(parcial); cerrados++; }
      else if (!existe(destino) && conHuella(parcial, sha)) { renameSync(parcial, destino); cerrados++; }
      else sinCerrar++;
    }
  } finally { db?.close(); }
  if (cerrados) {
    try { anotarEfecto({ quien: "hogar:hogar", via: "hogar", acto: "libro-compartido-recuperar", registro }, [carpeta]); } catch { nota = false; }
  }
  if (!nota) throw error("recuperacion-sin-registro");
  if (sinCerrar) throw error("recibos-por-verificar");
  return cerrados;
}

/**
 * A copy of a household that is about to become the household (an import): every receipt its expenses name by hash and path
 * must be in `datosCopia`, with those bytes. One missing is taken from the cut-off staged file of the source `datosOrigen`
 * (a folder; the source itself is only read) when that file verifies; otherwise the copy is refused, never activated half.
 */
export function completarRecibosDeLaCopia(db, datosCopia, datosOrigen) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'lc_gasto'").get()) return;
  for (const { recibo_ruta: ruta, recibo_sha256: sha } of db.prepare("SELECT DISTINCT recibo_ruta, recibo_sha256 FROM lc_gasto WHERE recibo_sha256 IS NOT NULL").all()) {
    const ext = /^libro\/recibos\/[0-9a-f]{64}\.(pdf|jpg|png)$/.exec(ruta ?? "")?.[1];
    if (!ext || ruta !== `libro/recibos/${sha}.${ext}`) throw error("recibos-por-verificar");
    const final = join(datosCopia, ruta);
    if (conHuella(final, sha)) continue;
    const staged = datosOrigen && join(datosOrigen, "libro", "recibos", `.parcial-${sha}.${ext}`);
    if (existe(final) || !staged || !conHuella(staged, sha)) throw error("recibos-por-verificar");
    mkdirSync(dirname(final), { recursive: true, mode: 0o700 });
    copyFileSync(staged, final, constants.COPYFILE_EXCL);
  }
}
