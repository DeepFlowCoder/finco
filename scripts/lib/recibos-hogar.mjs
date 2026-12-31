// The receipts of a shared book as the household keeps them: `data/libro/recibos/<sha256>.<ext>`. A save stages a receipt as
// `.parcial-<sha256>.<ext>` (a name the household export leaves out) and gives it its own name after the expense that names it is
// committed. Whoever opens or copies the household closes a publication that was cut off here, under the household's write lock, so
// that what they see is the version before the save or the whole version after it. Only a shared book is ever touched.
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync, renameSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { claveDeRecurso, inventarioDeCandados, raizDeInstalacion, recursoDelHogar, retirarCandadoHuerfano } from "./candado-escritura.mjs";
import { anotarEfecto } from "./escritura-real.mjs";
import { dirRetenida, rutasHogar } from "./hogar-unidad.mjs";
import { realpathDelAncestro } from "./confinamiento.mjs";
import { retainedPath } from "./volumen-estado.mjs";

export const MAX_RECIBO_BYTES = 10 * 1024 * 1024;
const TIPO_LIBRO = "libro-compartido";
const PARCIAL = /^\.parcial-([0-9a-f]{64})\.(pdf|jpg|png)$/;
export const hashDe = (b) => createHash("sha256").update(b).digest("hex");
const error = (motivo) => Object.assign(new Error(motivo), { motivo });
const carpetaDeRecibos = (dirDatos) => join(dirDatos, "libro", "recibos");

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
function exigirSinEnlaces(base, abs) {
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
 * next access, whichever it is, must not be refused for it; a live holder or another act's lock is never touched. Only the
 * household's own resources are judged: the paths the caller names, the household resource of each installation and `propios`
 * (the list of people a save takes together with the ledger); never a lock only because its dead owner held one of those.
 */
export function retirarHuerfanosDelLibro(rutas, propios = []) {
  const raices = new Set(rutas.map(raizDeInstalacion).filter(Boolean));
  const claves = new Set([...rutas, ...propios, ...[...raices].map(recursoDelHogar)].map(claveDeRecurso));
  return inventarioDeCandados()
    .filter((c) => c.estado === "huerfano" && /^libro-compartido/.test(c.dueno?.autor?.acto ?? "") && claves.has(c.clave))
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
const ARCHIVO_TIPO = "tipo-hogar.json";

/**
 * The most a household file may be read for, by what it is: the declaration at most 4096 bytes and, in a shared book, a receipt at most
 * 10 MiB; every other file keeps the general cap. `ruta` is relative to the household (`config/…`, `data/…`).
 */
export function limiteDeLectura(ruta, compartido, general) {
  if (ruta === "config/tipo-hogar.json") return 4096;
  return compartido && /^data\/libro\/recibos\/[0-9a-f]{64}\.(pdf|jpg|png)$/.test(ruta) ? MAX_RECIBO_BYTES : general;
}

/** The kind a declaration's bytes state: at most 4096 bytes of JSON saying «libro-compartido» or «finanzas»; anything else is unreadable. */
export function tipoDeBytes(bytes) {
  let tipo;
  try { if (bytes.length > 4096) throw error("tipo-de-hogar-ilegible"); tipo = JSON.parse(bytes.toString("utf8"))?.tipo; } catch { throw error("tipo-de-hogar-ilegible"); }
  if (tipo !== TIPO_LIBRO && tipo !== "finanzas") throw error("tipo-de-hogar-ilegible");
  return tipo;
}

/**
 * `config/tipo-hogar.json` says «libro-compartido» or «finanzas»: the one strict reading every access shares, the importer's
 * included. Only a missing file means finances (null); a file that cannot be read, is not a plain file or says anything else
 * stops the caller. The file is the one name the volume calls so: a second name that folds to it (case, Unicode form) or a
 * stored name that is not exactly this one is no declaration anyone can vouch for, and neither is a folder in its place.
 */
export function tipoDeclarado(dirConfig) {
  let nombres = [];
  try { nombres = readdirSync(dirConfig); } catch (e) { if (e?.code !== "ENOENT") throw error("tipo-de-hogar-ilegible"); }
  const parecidos = nombres.filter((n) => n.normalize("NFC").toLowerCase() === ARCHIVO_TIPO);
  if (parecidos.length > 1 || (parecidos.length === 1 && parecidos[0] !== ARCHIVO_TIPO)) throw error("tipo-de-hogar-ilegible");
  let bytes;
  try { bytes = leerAcotado(join(dirConfig, ARCHIVO_TIPO), 4096); } catch (e) {
    if (e?.code === "ENOENT") return null;
    throw error("tipo-de-hogar-ilegible");
  }
  return tipoDeBytes(bytes);
}

/**
 * The one entry to a household's files: every path of the book (ledger, kind, list of people, write log, receipts) from ONE
 * reading of the household's pointer, so they cannot belong to two generations.
 */
export function contextoDeHogar(raiz) {
  const base = resolve(raiz);
  const [rutaLibro, dirConfig, dirHogar, dirDatos] = rutasHogar(["data/base_datos/ledger.sqlite", "config", "data/hogar", "data"], base);
  return { rutaLibro: resolve(rutaLibro), dirConfig: resolve(dirConfig), dirHogar: resolve(dirHogar), dirDatos: resolve(dirDatos), raiz: base };
}
/** The list of people the household keeps, where the installation retains it. */
export const listaDelHogar = (ctx) => retainedPath(join(ctx.dirHogar, "personas.json"));

/**
 * The context is the household's own, from one reading of its pointer (a context assembled from other paths, or one the pointer
 * has left behind, is refused), and none of the five destinations a shared book opens (ledger, kind, list of people, write
 * record, receipts) leaves the root, has a link on the way to it, a dangling one included, or resolves elsewhere.
 */
export function exigirDestinosDelHogar(ctx) {
  if (!ctx?.raiz) throw error("hogar-fuera-de-raiz");
  const propio = contextoDeHogar(ctx.raiz);
  for (const k of ["rutaLibro", "dirConfig", "dirHogar", "dirDatos"]) if (resolve(ctx[k] ?? "") !== propio[k]) throw error("hogar-fuera-de-raiz");
  const raiz = resolve(ctx.raiz), real = realpathSync(raiz);
  for (const ruta of [ctx.rutaLibro, join(ctx.dirConfig, ARCHIVO_TIPO), listaDelHogar(ctx), registroDelHogar(ctx.dirDatos), carpetaDeRecibos(ctx.dirDatos)]) {
    const abs = resolve(ruta);
    exigirSinEnlaces(raiz, abs);
    // What the operation will open is the same place the walk judged, whatever the root itself sits behind.
    if (realpathDelAncestro(abs) !== join(real, relative(raiz, abs))) throw error("hogar-fuera-de-raiz");
  }
}

/**
 * Every receipt the ledger's expenses name, by hash and path, is under exactly that path with exactly those bytes; otherwise
 * `recibos-por-verificar`. `acepta(ruta, sha)` says where to look: by default the files under `dirDatos`, and an export
 * passes the manifest it publishes, so the references are judged against what is handed over and not against a second reading.
 * A copy that fails this is one the importer would refuse, and is never handed over or installed.
 */
export function verificarRecibosDelLibro(db, dirDatos, acepta = (ruta, sha) => Boolean(conHuella(join(dirDatos, ruta), sha))) {
  // A shared book without its table of expenses is a book whose receipts cannot be listed, not one with none.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'lc_gasto'").get()) throw error("recibos-por-verificar");
  for (const { recibo_ruta: ruta, recibo_sha256: sha } of db.prepare("SELECT DISTINCT recibo_ruta, recibo_sha256 FROM lc_gasto WHERE recibo_sha256 IS NOT NULL OR recibo_ruta IS NOT NULL").all()) {
    const ext = /^libro\/recibos\/[0-9a-f]{64}\.(pdf|jpg|png)$/.exec(ruta ?? "")?.[1];
    if (!ext || ruta !== `libro/recibos/${sha}.${ext}` || !acepta(ruta, sha)) throw error("recibos-por-verificar");
  }
}

/**
 * Closes every cut-off publication of a shared book; the caller holds the household's write lock. `abrir()` gives the ledger to
 * judge by (the live one read-only, or the fixed copy an export made); `base` is the root of the installation, and `dirDatos`
 * and `dirConfig` must be the ones its pointer names now. Only a household that declares «libro-compartido» (read strictly) AND
 * holds a started book is touched: finances and a missing kind are left as they are, a kind that cannot be read fails with
 * `tipo-de-hogar-ilegible`, and a shared kind with no book behind it fails when it has staged files or `completo`. For a shared book, a staged receipt whose expense names its exact file
 * (hash and path) takes its name; one that duplicates a verified receipt in place goes; one whose ledger answered and holds no
 * expense with that hash goes. Anything else (an unreadable ledger or staged file, another file under the final name, another
 * path for the same hash) is kept, because it may be the only copy, and the call fails with `recibos-por-verificar`. With
 * `completo` the book must be started even with nothing staged; `tipo` is the declaration the caller already read under the lock. A failure after something was closed carries `recuperado`
 * (how many). What changed is written down
 * once, in the household's own record, as the household's and not as any person's, even when a later file fails.
 * @returns {number} how many staged files were closed
 */
export function cerrarRecibosPendientes({ base, dirDatos, dirConfig, abrir, completo = false, tipo: declarado }) {
  const ctx = contextoDeHogar(base);
  if (resolve(dirDatos) !== ctx.dirDatos || resolve(dirConfig) !== ctx.dirConfig) throw error("hogar-fuera-de-raiz");
  // The caller that already read the kind under the lock passes it, so the closer and what it publishes share one declaration.
  const tipo = declarado === undefined ? tipoDeclarado(ctx.dirConfig) : declarado;
  if (tipo === null || tipo === "finanzas") return 0;
  const carpeta = carpetaDeRecibos(ctx.dirDatos);
  exigirDestinosDelHogar(ctx);
  const nombres = recibosPendientes(ctx.dirDatos);
  if (!nombres.length && !completo) return 0;
  const registro = registroDelHogar(ctx.dirDatos);
  let db = null;
  try { db = abrir(); } catch { db = null; }
  let cerrados = 0, sinCerrar = 0, fallo = null;
  try {
    if (!db || !libroIniciado(db)) throw error("recibos-por-verificar");
    try {
      for (const nombre of nombres) {
        const [, sha, ext] = PARCIAL.exec(nombre);
        const parcial = join(carpeta, nombre), destino = join(carpeta, `${sha}.${ext}`);
        // null when the ledger could not answer, which proves nothing.
        let filas = null;
        try { filas = db.prepare("SELECT recibo_ruta FROM lc_gasto WHERE recibo_sha256 = ?").all(sha); } catch { filas = null; }
        if (!lstatSync(parcial).isFile() || filas === null) sinCerrar++;
        else if (filas.length === 0) { rmSync(parcial); cerrados++; }
        else if (!filas.some((f) => f.recibo_ruta === `libro/recibos/${sha}.${ext}`)) sinCerrar++;
        else if (conHuella(destino, sha)) { rmSync(parcial); cerrados++; }
        else if (!existe(destino) && conHuella(parcial, sha)) { renameSync(parcial, destino); cerrados++; }
        else sinCerrar++;
      }
    } catch (e) { fallo = e; }
  } catch (e) { fallo = e; } finally { db?.close(); }
  let nota = true;
  if (cerrados) {
    try { anotarEfecto({ quien: "hogar:hogar", via: "hogar", acto: "libro-compartido-recuperar", registro }, [carpeta]); } catch { nota = false; }
  }
  // What was closed before the failure stays closed: the caller says so instead of "nothing changed".
  const parar = !nota ? error("recuperacion-sin-registro") : fallo ?? (sinCerrar ? error("recibos-por-verificar") : null);
  if (parar) throw Object.assign(parar, { recuperado: cerrados });
  return cerrados;
}
