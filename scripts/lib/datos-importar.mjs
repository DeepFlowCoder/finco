// «Importar una carpeta o un .zip»: fills a household from what `datos-exportar.mjs` wrote, from an
// exported folder, or from a finco folder that has a data/. Two steps with a hard line between them:
//   · `inspeccionarOrigen` judges the source and WRITES NOTHING in the household (only scratch files in the
//     system temporary folder, for the ledger checks). It refuses with a code and a plain reason, and hands back a
//     `sello`: a digest of exactly what it judged (every file's bytes and sha256, and whether data already exists).
//   · `importarDatos` opens the source ONCE, judges it again, and goes on only if its sello is the one the person
//     confirmed. It then saves a zip of what is there now (when there is something), builds the new household as a new
//     generation next to the old one, compares every file with the source and changes the pointer with one rename: the pointer
//     is the commit point, so a process that dies is finished or taken back from a journal by looking at it.
// It takes only data/, config/ and output/, minus `excluida` (what stays with THIS installation: phone access, the advisor key
// and log, restore points, the version records, locks, temporaries); that state is never copied, so it cannot go back in time.
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, fsyncSync, openSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { copiarYCotejar, inventario, liberarEscritorMuerto, tomarHogar } from "./hogar-copia.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { MAX_RECIBO_BYTES, leerAcotado, limiteDeLectura, tipoDeBytes, tipoDeclarado, verificarRecibosDelLibro } from "./recibos-hogar.mjs";
import { MAXIMO_ARCHIVO, MAXIMO_TOTAL, S_IFDIR, S_IFLNK, S_IFMT, S_IFREG, abrirZip } from "./datos-zip.mjs";
import {
  CARPETAS_DEL_HOGAR, CARPETA_DE_ANTES, FORMATO, LIBRO, MANIFIESTO, REGISTRO_DE_IMPORTACION, abrirCopiaDeLibro, archivosIguales, canonica, carpetaSincronizada, conteosDelLibro, copiarLibroFijo, esLibro,
  exigirCarpetasReales, exigirRutaReal, excluida, falloDatos, huellaDeArchivo, huellaDelLibro, leerRegular, libroSano, listarHogar, migracionesDelCodigo,
  migracionesDelLibro, versionDeFinco,
} from "./datos-hogar.mjs";
import { sesionesDeHogar } from "./hogar-disco.mjs";
import { llavesDeHogar } from "./atajo-disco.mjs";
import { cambiarPuntero, dirDeGeneracion, leerPuntero, migrarHogar, raizHogar, DIR_GENERACIONES } from "./hogar-unidad.mjs";
import { dirRetenidaDeInstalacion, volumeWorkRoot } from "./volumen-estado.mjs";
import { exigirAppCerrada } from "./version-registro.mjs";
import { migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { crearPunto, verificarPunto } from "./restauracion-disco.mjs";
import { podarAntesDeImportar } from "./copias-que-caducan.mjs";
import { hoyLocal, horaLocal } from "./fecha-local.mjs";

/** The most a source may expand to; a declared size is a claim, so the real reads are bounded again entry by entry. */
export { MAXIMO_TOTAL };

const RECHAZOS = {
  "datos-ruta-absoluta": "trae rutas absolutas, que podrían escribir fuera de finco",
  "datos-ruta-fuera": "trae rutas con «..», que podrían escribir fuera de finco",
  "datos-enlace": "trae enlaces simbólicos, que pueden apuntar fuera de la carpeta",
  "datos-archivo-especial": "trae algo que no es un archivo común (un socket, una tubería o un dispositivo)",
};

/** A file name from a .zip or from the fingerprint list: relative, no `..`, no backslashes or control characters. */
export function juzgarNombre(nombre) {
  if (/[\0\\]/.test(nombre) || nombre.includes("�") || /[\x01-\x1f]/.test(nombre)) throw falloDatos("datos-ruta-fuera", `El origen ${RECHAZOS["datos-ruta-fuera"]}. No se importó nada.`);
  if (nombre.startsWith("/") || /^[A-Za-z]:/.test(nombre)) throw falloDatos("datos-ruta-absoluta", `El origen ${RECHAZOS["datos-ruta-absoluta"]}. No se importó nada.`);
  if (nombre.split("/").some((p) => p === "..")) throw falloDatos("datos-ruta-fuera", `El origen ${RECHAZOS["datos-ruta-fuera"]}. No se importó nada.`);
}

/**
 * The path a file gets in the household: its top folder in the form the volume knows it by (so `Data/…` cannot slip past
 * the rules as a different folder) and the ledger always under its one name. The rest keeps its case and is NFC.
 */
function rutaNormal(ruta) {
  const [n, ...resto] = ruta.normalize("NFC").split("/");
  const r = resto.length ? `${n.toLowerCase()}/${resto.join("/")}` : n;
  return esLibro(r) ? LIBRO : r;
}
const delHogar = (ruta) => CARPETAS_DEL_HOGAR.includes(ruta.split("/")[0]) && ruta.includes("/");

function formatoInvalido() { return falloDatos("datos-formato-invalido", "La lista de huellas (finco-datos.json) no tiene la forma de finco. No se importó nada."); }

function leerManifiesto(bytes) {
  let m;
  try { m = JSON.parse(bytes.toString("utf8")); } catch { throw falloDatos("datos-formato-invalido", "La lista de huellas (finco-datos.json) no se puede leer. No se importó nada."); }
  if (!m || typeof m !== "object" || !Number.isInteger(m.formato)) throw formatoInvalido();
  if (m.formato > FORMATO) throw falloDatos("datos-formato-nuevo", "Estos datos se exportaron con una versión de finco más nueva que ésta: actualiza finco y repite. No se importó nada.");
  if (m.formato !== FORMATO || !Array.isArray(m.archivos)) throw formatoInvalido();
  for (const a of m.archivos) {
    if (typeof a?.ruta !== "string" || !Number.isSafeInteger(a.bytes) || !/^[0-9a-f]{64}$/.test(a.sha256 ?? "")) throw formatoInvalido();
    juzgarNombre(a.ruta);
  }
  return m;
}

/** The date of the ledger the source carries: validated, or `null` (never a guess from another field). */
function fechaDelLibro(texto) {
  return typeof texto === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(texto) && Number.isFinite(Date.parse(texto)) ? texto : null;
}

/**
 * Reads the source without writing to the household. `origen` is a .zip or a folder. Returns the source: its files
 * (path → {bytes, modo, leer}), the fingerprint list if it brings one, and how to close it. Throws `falloDatos` on what is refused.
 */
function abrirOrigen(origen) {
  let st;
  try { st = lstatSync(origen); } catch { throw falloDatos("datos-origen-invalido", "No encuentro lo que elegiste. No se importó nada."); }
  if (st.isSymbolicLink()) throw falloDatos("datos-enlace", `El origen ${RECHAZOS["datos-enlace"]}. No se importó nada.`);
  if (st.isDirectory()) return abrirCarpeta(origen);
  if (!st.isFile()) throw falloDatos("datos-archivo-especial", `El origen ${RECHAZOS["datos-archivo-especial"]}. No se importó nada.`);
  return abrirArchivoZip(origen);
}

function abrirArchivoZip(ruta) {
  let z;
  try { z = abrirZip(ruta); }
  catch (e) { throw falloDatos(e.codigo === "zip-cifrado" ? "datos-zip-cifrado" : "datos-zip-invalido", `${e.codigo?.startsWith("zip-") ? e.message : "El archivo no es un .zip de finco."} No se importó nada.`); }
  try {
    const vistos = new Set();
    for (const e of z.entradas) {
      juzgarNombre(e.nombre);
      // Two names that are the same file on this volume (case, Unicode form) would overwrite each other.
      const clave = canonica(e.nombre);
      if (vistos.has(clave)) throw falloDatos("datos-zip-invalido", "El .zip repite un nombre de archivo. No se importó nada.");
      vistos.add(clave);
      const tipo = e.modo === null ? (e.dosDir ? S_IFDIR : S_IFREG) : ((e.modo & S_IFMT) || S_IFREG);
      if (tipo === S_IFLNK) throw falloDatos("datos-enlace", `El .zip ${RECHAZOS["datos-enlace"]}. No se importó nada.`);
      if (tipo !== S_IFREG && tipo !== S_IFDIR) throw falloDatos("datos-archivo-especial", `El .zip ${RECHAZOS["datos-archivo-especial"]}. No se importó nada.`);
    }
    // A .zip made by hand in the Finder wraps everything in a folder and adds __MACOSX: the folder is entered.
    const nombres = z.entradas.map((e) => e.nombre).filter((n) => !n.startsWith("__MACOSX/"));
    let prefijo = "";
    if (!nombres.some((n) => canonica(n).startsWith("data/") || n === MANIFIESTO)) {
      const tops = new Set(nombres.map((n) => n.split("/")[0]));
      if (tops.size === 1) { const t = [...tops][0]; if (nombres.some((n) => canonica(n).startsWith(`${canonica(t)}/data/`))) prefijo = `${t}/`; }
    }
    const archivos = new Map();
    let manifiesto = null;
    // A directory entry is dropped from the files, but the declaration's place is judged by every entry and its type, under the one
    // identity the volume gives names (case, composition, slashes): a directory there, a folder implied by a child, a parent that
    // is not a folder or a name that is not exactly the declaration's is no «no declaration».
    let declaracionNoRegular = false;
    for (const e of z.entradas) {
      if (!e.nombre.startsWith(prefijo) || e.nombre.startsWith("__MACOSX/")) continue;
      const nombre = e.nombre.slice(prefijo.length), c = canonica(nombre);
      const tipo = e.modo === null ? (e.dosDir ? S_IFDIR : S_IFREG) : ((e.modo & S_IFMT) || S_IFREG);
      const carpeta = nombre.endsWith("/") || tipo === S_IFDIR;
      if ((c === ARCHIVO_TIPO && (carpeta || tipo !== S_IFREG || nombre !== ARCHIVO_TIPO)) || c.startsWith(`${ARCHIVO_TIPO}/`) || (c === "config" && !carpeta)) declaracionNoRegular = true;
      if (e.nombre.endsWith("/")) continue;
      if (nombre === MANIFIESTO) { manifiesto = leerManifiesto(z.leer(e)); continue; }
      const r = rutaNormal(nombre);
      if ((delHogar(r) && !excluida(r)) || r === "perfiles.json") archivos.set(r, { bytes: e.bytes, modo: e.modo === null ? 0o600 : e.modo & 0o777, leer: (limite) => z.leer(e, limite) });
    }
    // A zip made by finco always carries its list of fingerprints; without it nothing could vouch for the files.
    if (!manifiesto) throw falloDatos("datos-formato-invalido", "Este .zip no trae la lista de huellas de finco (finco-datos.json): no lo importo. No se importó nada.");
    return { tipo: "zip", manifiesto, archivos, wal: null, declaracionNoRegular, cerrar: () => z.cerrar(), ruta, base: null };
  } catch (e) { z.cerrar(); throw e; }
}

const LIMITE_MANIFIESTO = 64 * 2 ** 20;

function abrirCarpeta(ruta) {
  const base = realpathSync.native(ruta);
  exigirCarpetasReales(base);
  const archivos = new Map();
  const vistos = new Set();
  const leer = (p, limite) => leerRegular(p, limite, base);
  for (const n of CARPETAS_DEL_HOGAR.filter((c) => existsSync(join(base, c)))) {
    let lista;
    try { lista = inventario(join(base, n), (s) => s.mode & 0o777, (rel) => excluida(`${n}/${rel}`)); }
    catch (e) {
      const c = e.codigo === "carpeta-enlace" ? "datos-enlace" : "datos-archivo-especial";
      throw falloDatos(c, `La carpeta ${RECHAZOS[c]}. No se importó nada.`);
    }
    for (const [r, modo] of lista) {
      const rr = `${n}/${r}`.split(sep).join("/");
      const p = join(base, rr);
      // Two names that are one file on this Mac (a case-sensitive source can hold both) would overwrite each other.
      const clave = canonica(rr);
      if (vistos.has(clave)) throw falloDatos("datos-nombre-repetido", "La carpeta repite un nombre de archivo (en esta Mac son el mismo). No se importó nada.");
      vistos.add(clave);
      archivos.set(esLibro(rr) ? LIBRO : rr, { bytes: statSync(p).size, modo, leer: (limite) => leer(p, limite) });
    }
  }
  let manifiesto = null;
  if (existsSync(join(base, MANIFIESTO))) manifiesto = leerManifiesto(leer(join(base, MANIFIESTO), LIMITE_MANIFIESTO));
  if (existsSync(join(base, "perfiles.json")) && manifiesto?.archivos.some((a) => a.ruta === "perfiles.json")) {
    const p = join(base, "perfiles.json");
    archivos.set("perfiles.json", { bytes: statSync(p).size, modo: 0o644, leer: () => leer(p) });
  }
  // A finco folder that was in use may hold rows still in the ledger's write-ahead log: they belong to the ledger.
  const lateral = join(base, `${LIBRO}-wal`);
  const wal = existsSync(lateral) && archivos.has(LIBRO) ? leer(lateral) : null;
  return { tipo: manifiesto ? "carpeta-exportada" : "carpeta-finco", manifiesto, archivos, wal, cerrar: () => {}, ruta: base, base };
}

const RECIBO_PENDIENTE = "Un recibo del libro compartido no está completo en lo que elegiste y no pude verificarlo. No se importó nada.";
const recibosIncompletos = () => falloDatos("datos-recibo-pendiente", RECIBO_PENDIENTE);

const plegado = (n) => n.normalize("NFC").toLowerCase();
const ARCHIVO_TIPO = "config/tipo-hogar.json";
const RECIBO_DEFINITIVO = /^data\/libro\/recibos\/[0-9a-f]{64}\.(pdf|jpg|png)$/;

/**
 * The kind the source declares: the file is found as the Mac would find it (whatever the case or the composition of its name,
 * and a folder or a special file in its place counts as a file there) and its bytes, read once with the strict reading every
 * access shares (at most 4096), are kept in `leidos` for the fingerprint. No file is null; two names that resolve to one file,
 * a name that is not exactly the declaration's, a size over the limit or anything but plain «finanzas» / «libro-compartido»
 * is refused.
 */
function declaracionDe(fuente, leidos) {
  const nombres = [...fuente.archivos.keys()].filter((n) => plegado(n) === ARCHIVO_TIPO);
  if (fuente.declaracionNoRegular) throw recibosIncompletos();
  // A row of the list that names the declaration in another case is not the declaration the files carry.
  if (fuente.manifiesto?.archivos.some((a) => (canonica(a.ruta) === ARCHIVO_TIPO && a.ruta !== ARCHIVO_TIPO) || canonica(a.ruta).startsWith(`${ARCHIVO_TIPO}/`))) throw recibosIncompletos();
  if (fuente.base) {
    let hay = [];
    try { hay = readdirSync(join(fuente.base, "config")); } catch (e) { if (e?.code !== "ENOENT") throw recibosIncompletos(); }
    // A folder that has no listed file under that name (a directory, a special file) is no declaration but not "no file" either.
    if (hay.filter((n) => plegado(n) === "tipo-hogar.json").length !== nombres.length) throw recibosIncompletos();
  }
  if (!nombres.length) return null;
  if (nombres.length > 1 || nombres[0] !== ARCHIVO_TIPO) throw recibosIncompletos();
  const f = fuente.archivos.get(ARCHIVO_TIPO);
  if (f.bytes > 4096) throw recibosIncompletos();
  try {
    const bytes = f.leer(4096);
    const tipo = tipoDeBytes(bytes);
    leidos.set(ARCHIVO_TIPO, bytes);
    return tipo;
  } catch { throw recibosIncompletos(); }
}

/**
 * Hashes every file once (the sha256s are what the staged copy is compared with) and, when the source carries a list of
 * fingerprints, compares each file with its own and rejects what is extra or missing.
 */
function cotejarHuellas(fuente) {
  const distinto = () => falloDatos("datos-huella-distinta", "Algún archivo no coincide con su huella: el origen cambió o se dañó después de exportarse. No se importó nada.");
  const huellas = new Map();
  // The declared sizes are bounded BEFORE the first read; each read is bounded again by the size it really has.
  let total = 0;
  for (const f of fuente.archivos.values()) {
    total += f.bytes;
    if (f.bytes > MAXIMO_ARCHIVO || total > MAXIMO_TOTAL) throw falloDatos("datos-demasiado-grande", "Lo que elegiste es demasiado grande para importarlo con seguridad. No se importó nada.");
  }
  // The declaration is read first and once: the kind it states and its fingerprint come from the same bytes, and what is
  // read next knows by it whether a file is a receipt of the shared book.
  const leidos = new Map();
  fuente.declaracion = declaracionDe(fuente, leidos);
  const compartido = fuente.declaracion === "libro-compartido";
  for (const [ruta, f] of fuente.archivos) {
    const limite = limiteDeLectura(ruta, compartido, MAXIMO_ARCHIVO);
    if (f.bytes > limite) throw limite === MAXIMO_ARCHIVO ? distinto() : recibosIncompletos();
    const bytes = leidos.get(ruta) ?? f.leer(limite);
    if (bytes.length !== f.bytes) throw distinto();
    huellas.set(ruta, huellaDeArchivo(bytes));
  }
  fuente.huellas = huellas;
  const m = fuente.manifiesto;
  if (!m) return;
  const listados = new Map(m.archivos.map((a) => [canonica(a.ruta), a]));
  if (listados.size !== m.archivos.length) throw distinto();
  // One index of the source's canonical names serves both directions of the comparison.
  const indice = new Map([...fuente.archivos.keys()].map((r) => [canonica(r), r]));
  for (const clave of indice.keys()) if (!listados.has(clave)) throw distinto();
  for (const [clave, a] of listados) {
    const ruta = indice.get(clave);
    if (!ruta && excluida(canonica(a.ruta))) continue;
    if (!ruta || fuente.archivos.get(ruta).bytes !== a.bytes || huellas.get(ruta) !== a.sha256) throw distinto();
  }
}


/**
 * The receipts the ledger's expenses name, by path and hash, and whether the book has started (its identity row is there).
 * A started book whose table of expenses is not there cannot list its receipts: that is `sinGastos`, never zero receipts.
 */
function libroCompartidoDe(db) {
  const tiene = (t) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t));
  const iniciado = tiene("lc_libro") && Boolean(db.prepare("SELECT 1 FROM lc_libro").get());
  if (!tiene("lc_gasto")) return { iniciado, sinGastos: iniciado, recibos: [] };
  return {
    iniciado, sinGastos: false,
    recibos: db.prepare("SELECT DISTINCT recibo_ruta, recibo_sha256 FROM lc_gasto WHERE recibo_sha256 IS NOT NULL OR recibo_ruta IS NOT NULL").all().map((f) => ({ ruta: f.recibo_ruta, sha: f.recibo_sha256 })),
  };
}

/**
 * Whether the source's receipts are the importer's business: only a household that declares «libro-compartido» and holds a
 * started book whose expenses can be listed. Finances (or no kind) ignore the book's tables and any staged file; a shared kind
 * with no book behind it or a book that cannot list its expenses is refused here, before anything of the destination is touched.
 * `tipo` is the declaration judged from the bytes sealed with the fingerprints, for the check of what is installed.
 */
function esLibroCompartido(fuente, libro) {
  const tipo = fuente.declaracion;
  if (tipo !== "libro-compartido") return { compartido: false, tipo };
  if (!libro?.iniciado || libro.sinGastos) throw recibosIncompletos();
  return { compartido: true, tipo };
}

/**
 * A folder that a shared-book save cut off after its commit holds the receipt only as `.parcial-<sha256>.<ext>`, which the
 * folder inventory leaves out. When the ledger names that receipt, its final name is not in the folder and the staged file
 * hashes to it, the file joins the source under its final name, so the summary, the bounds, the seal and the comparison of the
 * copy all count it. The source stays as it is; nothing else staged is counted.
 */
function incorporarRecibosPendientes(fuente, libro) {
  if (fuente.tipo === "zip" || fuente.manifiesto) return;
  fuente.pendientes = new Map();
  let total = [...fuente.archivos.values()].reduce((n, f) => n + f.bytes, 0);
  for (const { ruta } of libro.recibos) {
    const m = /^libro\/recibos\/([0-9a-f]{64})\.(pdf|jpg|png)$/.exec(ruta ?? "");
    const rel = `data/${ruta}`;
    if (!m || fuente.archivos.has(rel)) continue;
    const staged = join(fuente.base, "data", "libro", "recibos", `.parcial-${m[1]}.${m[2]}`);
    let st;
    try { st = lstatSync(staged); } catch { continue; }
    if (!st.isFile()) continue;
    if (st.size > MAX_RECIBO_BYTES || total + st.size > MAXIMO_TOTAL) throw falloDatos("datos-demasiado-grande", "Lo que elegiste es demasiado grande para importarlo con seguridad. No se importó nada.");
    let bytes;
    try { exigirRutaReal(staged, fuente.base); bytes = leerAcotado(staged, MAX_RECIBO_BYTES); } catch { continue; }
    if (bytes.length !== st.size || huellaDeArchivo(bytes) !== m[1]) continue;
    total += bytes.length;
    fuente.archivos.set(rel, { bytes: bytes.length, modo: 0o600, leer: () => { exigirRutaReal(staged, fuente.base); return leerAcotado(staged, MAX_RECIBO_BYTES); } });
    fuente.huellas.set(rel, m[1]);
    fuente.pendientes.set(rel, staged);
  }
}

/** Every receipt the book names is in the source under exactly that path and with exactly that hash, or the seal is never offered. */
function exigirRecibosEnLaFuente(fuente, libro) {
  for (const { ruta, sha } of libro.recibos) {
    const ext = /^libro\/recibos\/[0-9a-f]{64}\.(pdf|jpg|png)$/.exec(ruta ?? "")?.[1];
    if (!ext || ruta !== `libro/recibos/${sha}.${ext}` || fuente.huellas.get(`data/${ruta}`) !== sha || !(fuente.archivos.get(`data/${ruta}`)?.bytes <= MAX_RECIBO_BYTES)) throw recibosIncompletos();
  }
}

/** Checks the source's ledger on a scratch copy in the temp folder: healthy and not newer than this code. */
function juzgarLibro(fuente, scratch) {
  const f = fuente.archivos.get(LIBRO);
  if (!f) return null;
  const descarte = mkdtempSync(join(scratch, "finco-importar-"));
  try {
    const copia = join(descarte, "ledger.sqlite");
    writeFileSync(copia, f.leer(), { mode: 0o600 });
    if (fuente.wal) writeFileSync(`${copia}-wal`, fuente.wal, { mode: 0o600 });
    let db;
    try { db = abrirCopiaDeLibro(copia); } catch { throw falloDatos("datos-libro-invalido", "El libro de ese origen no se puede abrir. No se importó nada."); }
    try {
      let sano = false;
      try { sano = libroSano(db); } catch { sano = false; }
      if (!sano) throw falloDatos("datos-libro-invalido", "El libro de ese origen no pasa la comprobación de integridad. No se importó nada.");
      const m = migracionesDelLibro(db);
      const conocidas = new Set(migracionesDelCodigo());
      if (m.nombres.some((n) => !conocidas.has(n))) throw falloDatos("datos-libro-nuevo", "El libro de ese origen es de una versión de finco más nueva que ésta: actualiza finco y repite. No se importó nada.");
      return { migraciones: m.n, ultima: m.ultima, numero: m.ultima ? m.ultima.slice(0, 4) : null, pendientes: migracionesDelCodigo().filter((n) => !m.nombres.includes(n)).length, conteos: conteosDelLibro(db), huella: huellaDelLibro(db), ...(fuente.declaracion === "libro-compartido" ? libroCompartidoDe(db) : { iniciado: false, sinGastos: false, recibos: [] }) };
    } finally { db.close(); }
  } finally { rmSync(descarte, { recursive: true, force: true }); }
}

function resumenDe(fuente, libro) {
  let bytes = 0, archivos = 0;
  for (const [ruta, f] of fuente.archivos) { if (ruta === "perfiles.json") continue; archivos++; bytes += f.bytes; }
  // A backup of a settings-only household (the importer's own safety copy of one) has a manifest and no data/; without a manifest, no data/ means it is not finco's.
  if (!archivos || (!fuente.manifiesto && ![...fuente.archivos.keys()].some((r) => r.startsWith("data/")))) {
    throw falloDatos("datos-sin-datos", "No encontré una carpeta data/ con datos de finco. No se importó nada.");
  }
  let version = fuente.manifiesto?.finco?.version ?? null;
  if (typeof version !== "string" || !/^v[0-9][0-9A-Za-z.+-]{0,30}$/.test(version)) version = null;
  if (!fuente.manifiesto && fuente.base) version = versionDeFinco(fuente.base);
  // The date of the LEDGER, not of the export: a zip says it in its list, a folder is the ledger file's own mtime.
  let fecha = fuente.manifiesto ? fechaDelLibro(fuente.manifiesto.libro?.fecha) : null;
  if (!fuente.manifiesto && fuente.base && fuente.archivos.has(LIBRO)) fecha = fechaDelLibro(statSync(join(fuente.base, LIBRO)).mtime.toISOString());
  return {
    origen: fuente.tipo, archivos, bytes, version, fecha, conHuellas: !!fuente.manifiesto,
    libro: libro ? { numero: libro.numero, migraciones: libro.migraciones, pendientes: libro.pendientes } : null,
    reglasAprendidas: fuente.archivos.has("perfiles.json"),
  };
}

function exigirFuera(raiz, origen) {
  let real;
  try { real = realpathSync.native(origen); } catch { throw falloDatos("datos-origen-invalido", "No encuentro lo que elegiste. No se importó nada."); }
  const cr = canonica(real);
  // A household behind a pointer lives in a generation; its folders, and the installation's own, are both «what finco already uses».
  const enUso = [...new Set([raiz, raizHogar(raiz)])].map((d) => canonica(realpathSync.native(d)));
  if (enUso.some((crr) => cr === crr || cr.startsWith(`${crr}/`) && CARPETAS_DEL_HOGAR.some((n) => cr === `${crr}/${n}` || cr.startsWith(`${crr}/${n}/`)))) {
    throw falloDatos("datos-origen-dentro", "Elegiste los datos que finco ya usa: no hay nada que importar de ahí. No se importó nada.");
  }
}

// The one table the first open fills (`crear-libro` migrates the new ledger): a row in any other is something the person made.
const TABLA_DE_MIGRACIONES = "_migraciones";

/**
 * Is the ledger the empty one the first open creates: finco's migration log and not one row anywhere else? It reads a copy
 * made through descriptors with its write-ahead log or journal (`copiarLibroFijo`), never the live ledger, and a ledger it
 * cannot copy, open or check counts as NOT empty, so a doubt keeps the second «sí» and the saved .zip.
 */
function libroVacio(casa, scratch) {
  const descarte = mkdtempSync(join(scratch, "finco-importar-"));
  try {
    const base = realpathSync(casa);
    const db = abrirCopiaDeLibro(copiarLibroFijo(join(base, LIBRO), base, descarte).ruta);
    try {
      const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);
      const sinFilas = tablas.every((t) => t === TABLA_DE_MIGRACIONES || !db.prepare(`SELECT 1 FROM "${t.replaceAll('"', '""')}" LIMIT 1`).get());
      return tablas.includes(TABLA_DE_MIGRACIONES) && sinFilas && libroSano(db);
    } finally { db.close(); }
  } catch { return false; } finally { rmSync(descarte, { recursive: true, force: true }); }
}

/**
 * Is any of the household in use? It decides whether to ask the second «sí» and save a .zip first. `vacio` says there is
 * nothing the person made: no file but the ledger, and that ledger still empty (what a fresh install holds after its first
 * open, whose «Tu registro» says it is empty).
 */
export function hogarEnUso(raiz) {
  const casa = raizHogar(raiz);
  const lista = listarHogar(casa, inventario);
  const libro = existsSync(join(casa, LIBRO));
  const vacio = [...lista.keys()].every(esLibro) && (!libro || libroVacio(casa, volumeWorkRoot(raiz, tmpdir())));
  return { libro, archivos: lista.size, bytes: [...lista.values()].reduce((s, v) => s + v, 0), vacio };
}

/** A digest of what was judged: every file's path, size and sha256, the ledger's log, and whether data already exists. */
function sellar(fuente, enUso, resumen) {
  const h = createHash("sha256");
  h.update(`vista\0${resumen.version}\0${resumen.fecha}\0${resumen.archivos}\0${resumen.bytes}\0${resumen.libro?.numero}\0${resumen.libro?.pendientes}\0${resumen.conHuellas}\0`);
  for (const [ruta, f] of [...fuente.archivos].sort(([a], [b]) => (a < b ? -1 : 1))) h.update(`${ruta}\0${f.bytes}\0${fuente.huellas.get(ruta)}\0`);
  h.update(`wal\0${fuente.wal ? huellaDeArchivo(fuente.wal) : "-"}\0uso\0${enUso.libro}\0${enUso.archivos}\0${enUso.bytes}\0${enUso.vacio}`);
  return h.digest("hex");
}

/** Opens the source and judges it: the one reading both the inspection and the import stand on. */
function juzgar({ origen, raiz }) {
  exigirFuera(raiz, origen);
  const fuente = abrirOrigen(origen);
  try {
    cotejarHuellas(fuente);
    const libro = juzgarLibro(fuente, volumeWorkRoot(raiz, tmpdir()));
    const { compartido, tipo } = esLibroCompartido(fuente, libro);
    if (compartido) { incorporarRecibosPendientes(fuente, libro); exigirRecibosEnLaFuente(fuente, libro); }
    const resumen = resumenDe(fuente, libro);
    const enUso = hogarEnUso(raiz);
    return { fuente, libro, compartido, tipo, resumen, enUso, sello: sellar(fuente, enUso, resumen) };
  } catch (e) { fuente.cerrar(); throw e; }
}

/** Judges the source without writing to the household. Returns the summary (count, bytes, version and ledger date; no contents) and its `sello`. */
export function inspeccionarOrigen({ origen, raiz }) {
  const j = juzgar({ origen, raiz });
  try { return { ...j.resumen, enUso: j.enUso, sello: j.sello }; } finally { j.fuente.cerrar(); }
}

// ── armar, cotejar y cambiar ───────────────────────────────────────────────────────────────────────

function extraer(fuente, hogar, limiteDe, privado = () => false) {
  for (const [ruta, f] of fuente.archivos) {
    if (ruta === "perfiles.json") continue;
    const destino = join(hogar, ruta);
    mkdirSync(dirname(destino), { recursive: true, mode: 0o700 });
    writeFileSync(destino, f.leer(limiteDe(ruta)), { mode: privado(ruta) ? 0o600 : f.modo & 0o777 || 0o600, flag: "wx" });
  }
}

/** Is any device paired and live (browser or shortcut)? The same state «Aparatos» lists; no identity is read out. */
function hayAparatos(dir) {
  try { return [...sesionesDeHogar(dir), ...llavesDeHogar(dir)].some((s) => s.estado === "viva"); } catch { return false; }
}

function loQueFalta(fuente, raiz) {
  const falta = [];
  if (!hayAparatos(join(raiz, "data", "hogar"))) falta.push("Tus teléfonos: el acceso y los emparejamientos no viajan. Vuelve a emparejarlos en «Aparatos del hogar».");
  if (fuente.archivos.has("perfiles.json")) falta.push("Las reglas de lectura que aprendiste (perfiles.json) vienen en el origen, pero finco no las aplica solo.");
  if (!fuente.archivos.has(LIBRO)) falta.push(FALTA_EL_LIBRO);
  return falta;
}

const FALTA_EL_LIBRO = "El origen no trae un libro: finco abre con uno vacío.";
const MARCA_PROPIA = "propietario-finco.json";
const ES_ID = (x) => typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);

/** The journal is written whole (temp + rename), so a present one that does not parse is not ours: nothing is moved or deleted on its word. */
function leerDiario(prep) {
  const ruta = join(prep, "diario.json");
  if (!existsSync(ruta)) return null;
  let d;
  try { d = JSON.parse(readFileSync(ruta, "utf8")); } catch { d = null; }
  const puntoValido = d?.punto === undefined || d.punto === null || (typeof d.punto === "string" && /^[A-Za-z0-9._-]+$/.test(d.punto) && d.punto !== "." && d.punto !== "..");
  if (!ES_ID(d?.nueva) || !(d.anterior === null || ES_ID(d.anterior)) || !puntoValido) throw falloDatos("datos-diario-invalido", "El diario de una importación anterior no se puede leer.");
  return d;
}

/** Is the restore point this import made still somewhere that verifies: in the import's own folder or already in the installation's? */
function puntoPresente(raiz, prep, id) {
  if (!id || !prep) return false;
  const donde = [() => join(prep, "punto", "data"), () => join(raizHogar(raiz), "data")];
  for (const raizDatos of donde) {
    try { verificarPunto({ raizDatos: raizDatos(), id }); return true; } catch { /* not there, not readable, or does not verify */ }
  }
  return false;
}

/**
 * Removes a generation that is no longer the household. Its folders may be read-only (a folder source's modes), which stop their own
 * entries from being deleted, so they are made writable first; links are never followed.
 */
function quitarGeneracion(ruta) {
  const abrir = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const hijo = join(dir, e.name);
      try { chmodSync(hijo, 0o700); } catch { /* removal below says what remains */ }
      abrir(hijo);
    }
  };
  if (!existsSync(ruta)) return;
  try { chmodSync(ruta, 0o700); abrir(ruta); } catch { /* removal below says what remains */ }
  rmSync(ruta, { recursive: true, force: true });
}

/** The journal is replaced whole (temp + rename), as it was first written. */
function escribirDiario(prep, diario) {
  const tmp = join(prep, "diario.tmp");
  writeFileSync(tmp, `${JSON.stringify(diario)}\n`, { mode: 0o600 });
  // The point's id must be on disk before the pointer can change: flushed file, then the rename, then the folder that holds the name.
  const fd = openSync(tmp, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(tmp, join(prep, "diario.json"));
  const dir = openSync(prep, "r");
  try { fsyncSync(dir); } finally { closeSync(dir); }
}

/**
 * The generation folder of `id` (`{ ruta, firma }`, the signature being the folder's own device and inode) when it is physically one of
 * this installation's inactive generations; null when there is none. Anything else (the household in force, a link, a folder reached
 * through a linked parent) throws: nothing is touched on a doubt. Two ordinary folders at the same place have equal paths and
 * different signatures, so a judgement is compared by signature before anything is removed.
 */
function generacionInactiva(raiz, id) {
  const duda = () => falloDatos("datos-recuperacion-pendiente", "La carpeta de la generación no es la de esta instalación: no borro nada.");
  if (!ES_ID(id) || leerPuntero(raiz) === id) throw duda();
  const ruta = dirDeGeneracion(raiz, id);
  let st;
  try { st = lstatSync(ruta); } catch (e) { if (e?.code === "ENOENT") return null; throw duda(); }
  if (st.isSymbolicLink() || !st.isDirectory()) throw duda();
  let padre;
  try { padre = realpathSync(dirname(ruta)); } catch { throw duda(); }
  if (padre !== join(realpathSync(raiz), DIR_GENERACIONES)) throw duda();
  return { ruta, firma: `${st.dev}:${st.ino}` };
}

/**
 * Positive evidence that the source brought no ledger: the import's own record, an ordinary bounded file of the new generation with
 * the shape the import writes, says so. A ledger that exists now proves nothing against it: finco opens a household without one
 * with an empty ledger, and the record is of what the source held when it was imported.
 */
function origenSinLibro(raiz, nueva) {
  try {
    const base = dirDeGeneracion(raiz, nueva);
    const r = JSON.parse(leerRegular(join(base, REGISTRO_DE_IMPORTACION), 64 * 1024, base).toString("utf8"));
    const entero = (x) => Number.isSafeInteger(x) && x >= 0;
    return r !== null && typeof r === "object" && r.formato === 1 && typeof r.importado_en === "string" && !Number.isNaN(Date.parse(r.importado_en))
      && (r.origen === "zip" || r.origen === "carpeta") && entero(r.archivos) && entero(r.bytes) && r.iguales === true
      && Array.isArray(r.falta) && r.falta.every((x) => typeof x === "string") && r.falta.includes(FALTA_EL_LIBRO)
      // The writer records a migration only for a ledger it received: a record that says both is not evidence of either.
      && r.migrado === null;
  } catch { return false; }
}

/** The path from `base` down to `ruta` holds no link: the physical parents are the installation's own. */
function sinEnlaces(base, ruta) {
  const real = realpathSync(base);
  if (ruta !== base && !ruta.startsWith(`${base}${sep}`)) throw new Error("fuera");
  let actual = real;
  for (const parte of ruta.slice(base.length).split(sep).filter(Boolean)) {
    actual = join(actual, parte);
    let st;
    try { st = lstatSync(actual); } catch (e) { if (e?.code === "ENOENT") return; throw e; }
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error("enlace");
  }
}

/**
 * The restore point the closing must find: its id, or null when none was made. A journal that names it (or says none was made) is
 * taken at its word. One written before it carried the field is read from what the import left: exactly one point in its folder
 * is the one; none says "no point" only when the import's own record says the source had no ledger, because an absent folder
 * cannot tell a point never made from one already moved; more than one is not told apart and throws.
 */
function puntoEsperado(raiz, prep, d) {
  if (d.punto === null) return null;
  if (typeof d.punto === "string") return d.punto;
  const dePunto = join(prep, "punto", "data", "restauracion");
  const ids = existsSync(dePunto) ? readdirSync(dePunto) : [];
  if (ids.length > 1 || (ids.length === 0 && !origenSinLibro(raiz, d.nueva))) throw new Error("sin-punto");
  return ids[0] ?? null;
}

const incierta = (hogar, punto = "ninguno") => ({ resultado: "incierta", hogar, punto, limpieza: "completa" });

/**
 * The one decision that ends an import, taken once from the journal, the pointer and the copy; nothing else decides. `hecha`: the
 * pointer is the imported household and the point and the generation to retire are shown to be where they must be. `deshecha`: the
 * pointer is the previous household, so the built generation goes. `incierta`: anything else or any doubt keeps both generations and
 * the journal. `hogar` says which household is in force and `punto` whether the restore point verifies.
 */
function juzgarCierre(raiz, prep, d) {
  const estadoDelPunto = (id) => (id ? (puntoPresente(raiz, prep, id) ? "verificado" : "sin-verificar") : "ninguno");
  let actual;
  try { actual = leerPuntero(raiz); } catch { return incierta("desconocido"); }
  const hogar = actual === d.nueva ? "importado" : actual === d.anterior ? "anterior" : "desconocido";
  // Taking the preparation back needs no restore point: the previous household is in force whatever the import had made by then.
  if (hogar === "anterior") {
    try { return { resultado: "deshecha", hogar, punto: "ninguno", retirarId: d.nueva, retirar: generacionInactiva(raiz, d.nueva) }; } catch { return incierta(hogar); }
  }
  let id = null;
  try { id = puntoEsperado(raiz, prep, d); } catch { return incierta(hogar, "sin-verificar"); }
  if (hogar === "desconocido") return incierta(hogar, estadoDelPunto(id));
  try {
    let mover = false, destino = null, dePunto = null;
    if (id) {
      destino = join(dirRetenidaDeInstalacion(raiz, "restauracion"), "restauracion");
      dePunto = join(prep, "punto", "data", "restauracion");
      // Both ends are checked before anything is created or moved: the book never leaves the installation through a link.
      sinEnlaces(raiz, destino); sinEnlaces(dirname(prep), dePunto);
      const donde = (raizDatos) => { try { verificarPunto({ raizDatos, id }); return true; } catch { return false; } };
      const enDestino = donde(join(raizHogar(raiz), "data"));
      const enOrigen = existsSync(join(dePunto, id)) && donde(join(prep, "punto", "data"));
      // A name read from a journal that did not carry it is only a candidate: it is verified in the import's folder even when the
      // installation already holds a point of that name.
      if ((d.punto === undefined && !enOrigen) || (!enDestino && !enOrigen)) return incierta(hogar, "sin-verificar");
      mover = !enDestino;
    }
    return { resultado: "hecha", hogar, punto: id ? "verificado" : "ninguno", id, mover, destino, dePunto, retirarId: d.anterior, retirar: d.anterior === null ? null : generacionInactiva(raiz, d.anterior) };
  } catch { return incierta(hogar, estadoDelPunto(id)); }
}

/**
 * Acts on a judged outcome and on nothing else. A step that fails makes the outcome `incierta`; a removal that fails only leaves
 * `limpieza: "pendiente"`. What is retired is checked again, once the point has moved, to still be the same inactive generation.
 */
function ejecutarCierre(raiz, prep, d, c) {
  if (c.resultado === "incierta") return c;
  // The household in force right now, read again: the one that justified the removal must still be the one in force, and what is
  // said never outlives what was read.
  const ahora = () => { try { const a = leerPuntero(raiz); return a === d.nueva ? "importado" : a === d.anterior ? "anterior" : "desconocido"; } catch { return "desconocido"; } };
  if (c.resultado === "hecha" && c.id) {
    try {
      // A journal from before the point's id gets it written, durably, before anything moves.
      if (d.punto === undefined) escribirDiario(prep, { ...d, punto: c.id });
      if (c.mover) { mkdirSync(c.destino, { recursive: true, mode: 0o700 }); renameSync(join(c.dePunto, c.id), join(c.destino, c.id)); }
      verificarPunto({ raizDatos: join(raizHogar(raiz), "data"), id: c.id });
    } catch { return incierta(ahora(), "sin-verificar"); }
  }
  const esperado = c.resultado === "hecha" ? "importado" : "anterior";
  const mismaCarpeta = () => {
    const otra = generacionInactiva(raiz, c.retirarId);
    return otra === null ? c.retirar === null : c.retirar !== null && otra.ruta === c.retirar.ruta && otra.firma === c.retirar.firma;
  };
  try {
    if (ahora() !== esperado) throw new Error("hogar");
    if (c.retirarId && !mismaCarpeta()) throw new Error("cambió");
  } catch { return incierta(ahora(), c.punto); }
  try { if (c.retirar) quitarGeneracion(c.retirar.ruta); return { ...c, limpieza: "completa" }; } catch { return { ...c, limpieza: "pendiente" }; }
}

const cerrarImportacion = (raiz, prep, d) => ejecutarCierre(raiz, prep, d, juzgarCierre(raiz, prep, d));

const sinHogarCierto = () => falloDatos("datos-recuperacion-pendiente", "No pude saber qué hogar está activo, o una importación anterior quedó sin terminar: no cambié nada. No borres nada de la carpeta de finco y pide ayuda.");

/** Reads only: is there an import's own folder with a journal, left by a process that did not finish? */
function hayDiarioPendiente(raiz) {
  const parent = volumeWorkRoot(raiz, raiz);
  return readdirSync(parent, { withFileTypes: true }).some((e) => e.isDirectory() && e.name.startsWith(".finco-importar-")
    && existsSync(join(parent, e.name, MARCA_PROPIA)) && existsSync(join(parent, e.name, "diario.json")));
}

/** An import that a dead process left half done is finished, or taken back, before anything else touches the household. */
function recuperarPendientes(raiz) {
  const parent = volumeWorkRoot(raiz, raiz);
  for (const e of readdirSync(parent, { withFileTypes: true })) {
    if (!e.isDirectory() || !e.name.startsWith(".finco-importar-")) continue;
    const prep = join(parent, e.name);
    if (!existsSync(join(prep, MARCA_PROPIA)) || lstatSync(join(prep, MARCA_PROPIA)).isSymbolicLink()) continue;
    let cierre = null;
    try { const d = leerDiario(prep); if (d) { cierre = cerrarImportacion(raiz, prep, d); if (cierre.resultado === "incierta") throw new Error("pendiente"); } } catch {
      // The household and the point the closing found travel with the refusal, so a later failure cannot rewrite them.
      throw Object.assign(falloDatos("datos-recuperacion-pendiente", `Una importación anterior quedó a medias y no pude terminarla. Tus datos están a salvo: no borres nada de la carpeta ${e.name} de finco y pide ayuda.`), { cierre: cierre ?? incierta("desconocido") });
    }
    // The earlier import is settled by now. What stays of it is said apart, says which way it was settled when the journal still tells,
    // and this import has not started; a folder with its journal is only removed once nothing is left to retire.
    const que = { hecha: "Terminé una importación anterior: el hogar importado está activo", deshecha: "Deshice una importación anterior que no llegó a activarse: tu hogar sigue como estaba" }[cierre?.resultado];
    const quedo = (resto) => falloDatos("datos-limpieza-pendiente", `${que ? `${que}, pero ${resto}` : "Quedó la carpeta temporal de una importación anterior y no pude borrarla"}. Esta importación no empezó.`);
    if (cierre?.limpieza === "pendiente") throw quedo("no pude retirar la copia del hogar que sobraba");
    try { rmSync(prep, { recursive: true, force: true }); }
    catch { throw quedo("no pude borrar su carpeta temporal de finco"); }
  }
}

/** The disk must hold the new household, the zip of the old one and room to spare: running out half way is the failure to avoid. */
function exigirEspacio(raiz, resumen, enUso) {
  let libres;
  try { const f = statfsSync(volumeWorkRoot(raiz, raiz)); libres = f.bavail * f.bsize; } catch { return; }
  if (libres < resumen.bytes * 2 + enUso.bytes + 64 * 2 ** 20) throw falloDatos("datos-sin-espacio", "No hay espacio suficiente en el disco para importar con seguridad. No se cambió nada.");
}

/** A name for the automatic zip that no earlier one has: copies already saved are never replaced. */
/** The automatic zip is in the clear: it is never written where the finco folder itself syncs to a cloud service. */
function sinNube(destino) {
  const servicio = carpetaSincronizada(destino);
  if (servicio) throw falloDatos("datos-respaldo-sincronizado", `La carpeta de finco se sincroniza con ${servicio}: el respaldo previo iría en claro a la nube, así que no importo. No se cambió nada.`);
  return null;
}

function nombreDeRespaldo(carpeta, ahora) {
  const base = `finco-antes-${hoyLocal(ahora)}-${horaLocal(ahora).replace(/\D/g, "")}`;
  for (let i = 0; ; i++) {
    const nombre = `${base}${i ? `-${i + 1}` : ""}.zip`;
    if (!existsSync(join(carpeta, nombre))) return nombre;
  }
}

/**
 * The safety copy is the export's, but what the person asked for is the import: a refusal of the copy that says what the
 * household's recovery already changed names the import, never an export to repeat.
 */
function delRespaldo(e) {
  const textos = {
    "datos-recuperacion-sin-registro": "Cerré un recibo del libro compartido de tu hogar actual pero no pude anotarlo: no se importó nada más. Repite la importación.",
    "datos-recuperacion-parcial": "Cerré recibos del libro compartido de tu hogar actual pero no pude terminar el respaldo: no se importó nada más. Repite la importación.",
    "datos-cambio-en-curso": "Tus datos cambiaron mientras guardaba el respaldo: no se importó nada. Repite la importación.",
    "datos-recibo-pendiente": "Un recibo del libro compartido de tu hogar actual quedó a medias y no pude verificarlo. No se importó nada.",
  };
  return textos[e?.codigo] ? falloDatos(e.codigo, textos[e.codigo]) : e;
}

const PROPIO = /^(datos|zip|carpeta|hogar|contador)-[a-z-]+$/;

/** The facts an import that failed leaves in the household, each its own: what the safety copy did and what is left to clean. */
function hechosDe({ recuperado, copia, temporal }, estado) {
  const h = [];
  // The receipt closed belongs to the household the safety copy was made of: once the import is active, that is the previous one.
  const de = estado === "activo" ? "del hogar anterior" : estado === "indeterminado" ? "del hogar que estaba en uso" : "del hogar actual";
  if (recuperado > 0) h.push(`antes cerré ${recuperado} recibo(s) del libro compartido ${de}`);
  if (copia) h.push("guardé una copia de seguridad");
  if (temporal) h.push("quedó algo temporal de finco sin limpiar");
  return h.length > 1 ? `${h.slice(0, -1).join(", ")} y ${h.at(-1)}` : (h[0] ?? "");
}

/**
 * What a failed import tells the person, read from the closing's outcome (`cierre`, null when the import never built a generation):
 * which household is in force (`anterior`: still the current one; `importado`; `desconocido`) and whether the restore point verifies,
 * and, as separate facts, what the safety copy did and what is left to clean. Only finco's own codes carry their sentence out (the
 * same set «Tus datos» lets through); no path or system text does.
 */
function salidaPublica(e, cierre, efectos) {
  const estado = !cierre || cierre.hogar === "anterior" ? "intacto" : cierre.hogar === "importado" ? "activo" : "indeterminado";
  const lista = hechosDe(efectos, estado);
  const dudosa = cierre?.resultado === "incierta";
  if (estado === "intacto") {
    const base = PROPIO.test(e?.codigo ?? "") && e.codigo !== "datos-recuperacion-pendiente" ? String(e.message).replace(/\s*No se (cambió|importó) nada\.\s*$/, "") : "La importación se interrumpió.";
    // A doubt about the closing keeps both generations and the journal: the window stays closed on that code, not on the reason.
    const codigo = dudosa ? "datos-recuperacion-pendiente" : PROPIO.test(e?.codigo ?? "") ? e.codigo : "datos-importacion-interrumpida";
    const salida = falloDatos(codigo, `${base.trim()} Tu hogar actual no se reemplazó${lista ? `, pero ${lista}` : ""}.${dudosa ? " Conservé el diario de la importación; no lo borres." : ""}`);
    salida.temporalDicho = efectos.temporal;
    salida.compuesta = true;
    return salida;
  }
  const inicio = estado === "activo"
    ? (e?.codigo === "datos-recuperacion-pendiente" ? "El hogar importado está activo." : "El hogar importado está activo, pero no pude terminar de cerrar la importación.")
    : "No pude confirmar qué hogar quedó activo.";
  const activo = falloDatos("datos-recuperacion-pendiente", `${inicio}${lista ? ` Además: ${lista}.` : ""} ${cierre?.punto === "sin-verificar" ? "No pude comprobar el punto de restauración recibido. Conservé el diario de la importación; no lo borres." : cierre?.punto === "verificado" ? "Conservé el punto recibido y su diario; no los borres." : "Conservé el diario de la importación; no lo borres."}`);
  activo.temporalDicho = efectos.temporal;
  activo.compuesta = true;
  return activo;
}

/**
 * Imports `origen` into `raiz`, if what is judged now is what the person confirmed (`sello`). With data in use, it first
 * saves a new .zip in `antes-de-importar/`. Returns `{archivos, bytes, texto, migrado, antes, falta}`. `ganchos` exists
 * for tests: `alCambiar(step)` runs just before the pointer changes (`antes-del-puntero`) and just after (`puntero`), `renombrar` replaces `renameSync` for the pointer,
 * and `respaldo` is handed to the export of the saved .zip as its `ganchos`.
 */
export async function importarDatos({ origen, raiz, sello, ahora = new Date(), ganchos = {}, comprobarApp = exigirAppCerrada }) {
  raiz = realpathSync(raiz);
  try { comprobarApp(raiz); }
  catch (e) { throw falloDatos("datos-app-abierta", e.codigo === "version-cierra-app-local" ? "finco sigue abierto: ciérralo antes de importar." : "No pude comprobar que finco esté cerrado: no importo."); }
  if (typeof sello !== "string" || !/^[0-9a-f]{64}$/.test(sello)) throw falloDatos("datos-sin-confirmacion", "Falta la confirmación de lo que se va a importar. No se importó nada.");
  let candado = null, desarmar = () => {}, fuente = null, prep = null, conservar = false, hogar = null, nueva = null;
  // `error`: the one thrown, so a closing step that fails can still reach it.
  let error = null, pendiente = false, diarioEscrito = null, cierre = null;
  // What the safety copy already did to the household: it stays true until the import's own result, whatever fails after it.
  const efectos = { recuperado: 0, copia: false, temporal: false, punto: false };
  let resultado = null;
  const renombrar = ganchos.renombrar ?? renameSync;
  try {
    // An install that still keeps its household in the three folders becomes one unit first (it renames, never copies, and
    // takes its own locks), so every import replaces the household with one change of the pointer. It does so only once the
    // seal and the space passed: a refused import must not leave a pointer behind, because finco will not go back to a version
    // from before the unit once there is one.
    let puntero;
    try { puntero = leerPuntero(raiz); } catch { throw sinHogarCierto(); }
    if (!puntero) {
      // An absent pointer is an old install only when no import left a journal: with one, which household is in force is not known
      // and nothing is migrated, because the move would create and activate another generation.
      if (hayDiarioPendiente(raiz)) throw sinHogarCierto();
      const previo = juzgar({ origen, raiz });
      try {
        if (previo.sello !== sello) throw falloDatos("datos-cambio-origen", "Lo que elegiste, o lo que ya tienes en finco, cambió desde que lo viste: vuelve a elegirlo. No se importó nada.");
        exigirEspacio(raiz, previo.resumen, previo.enUso);
      } finally { previo.fuente.cerrar(); }
      // A shared-book save killed halfway holds locks the move would otherwise wait on: only that act's own, dead-owner ones go.
      liberarEscritorMuerto([raiz]);
      migrarHogar(raiz);
    }
    // One exclusion from the first look to the swap: the zip of what exists, the copy and the replacement see one household.
    try { ({ candado, desarmar } = tomarHogar([raiz], "datos.importar", { restauracion: false })); }
    catch (e) {
      if (e.codigo !== "carpeta-escritura-en-curso") throw e;
      // The lock of a finished importer or writer is not removed here (only a shared-book act's own is, elsewhere): its journal cannot
      // be reached, so the window stays closed on the recovery code instead of saying another process is writing.
      throw e.huerfano ? falloDatos("datos-recuperacion-pendiente", "Quedó bloqueada una escritura anterior que ya no está en marcha: no toqué nada. No borres nada de la carpeta de finco y pide ayuda.") : falloDatos("datos-escritura-en-curso", "Otro proceso está escribiendo tus datos: espera a que termine y repite.");
    }
    recuperarPendientes(raiz);
    exigirCarpetasReales(raizHogar(raiz));
    const j = juzgar({ origen, raiz });
    fuente = j.fuente;
    const { resumen, enUso, libro } = j;
    if (j.sello !== sello) throw falloDatos("datos-cambio-origen", "Lo que elegiste, o lo que ya tienes en finco, cambió desde que lo viste: vuelve a elegirlo. No se importó nada.");
    exigirEspacio(raiz, resumen, enUso);

    let antes = null;
    if (!enUso.vacio) {
      const carpeta = join(volumeWorkRoot(raiz, raiz), CARPETA_DE_ANTES);
      mkdirSync(carpeta, { recursive: true, mode: 0o700 });
      const dueno = lstatSync(carpeta);
      if (dueno.isSymbolicLink() || !dueno.isDirectory()) throw falloDatos("datos-enlace", "La carpeta de respaldos es un enlace: no guardo ahí. No se cambió nada.");
      chmodSync(carpeta, 0o700);
      try {
        const r = await exportarDatos({ raiz, destino: join(carpeta, nombreDeRespaldo(carpeta, ahora)), ahora, yaBloqueado: true, sinReemplazar: true, sincroniza: sinNube, permitirSinDatos: true, carpetaAprobada: dueno, ganchos: ganchos.respaldo });
        antes = r.destino;
        efectos.recuperado = r.recuperado ?? 0;
        efectos.temporal = r.limpieza === false || r.sinLiberar === true;
      }
      catch (e) {
        // What the export's cleanup left is a fact of this household, whatever the import says about the failure itself.
        efectos.temporal ||= e?.limpieza === false || e?.sinLiberar === true;
        throw delRespaldo(e);
      }
      efectos.copia = true;
      // Pruning is housekeeping: a failure to remove an old copy must not undo an import that is safe to run.
      try { podarAntesDeImportar({ carpeta, conservar: antes }); } catch { /* the copies stay until the next import */ }
    }
    prep = mkdtempSync(join(volumeWorkRoot(raiz, raiz), ".finco-importar-"));
    chmodSync(prep, 0o700);
    // Recovery touches only a folder that carries this marker: an unknown folder with the same prefix is left alone.
    writeFileSync(join(prep, MARCA_PROPIA), `${JSON.stringify({ pid: process.pid })}\n`, { mode: 0o600 });
    nueva = randomUUID();
    hogar = dirDeGeneracion(raiz, nueva);
    const diario = { anterior: leerPuntero(raiz), nueva };
    // The journal exists before the generation does, so a process that dies while building it leaves a way to take it away.
    escribirDiario(prep, diario);
    diarioEscrito = diario;
    mkdirSync(join(raiz, DIR_GENERACIONES), { recursive: true, mode: 0o700 });
    mkdirSync(hogar, { mode: 0o700 });

    // 1 · stage: every file of the source lands in the new folder and is compared with the digest that was judged.
    // A shared book's receipt is private from its first byte, whatever mode its source has.
    let aplicarModos = () => {};
    const privadoDe = (ruta) => j.compartido && RECIBO_DEFINITIVO.test(ruta);
    if (fuente.tipo === "zip") extraer(fuente, hogar, (ruta) => limiteDeLectura(ruta, j.compartido, MAXIMO_ARCHIVO), privadoDe);
    else {
      const nombres = CARPETAS_DEL_HOGAR.filter((n) => existsSync(join(fuente.base, n)));
      // What is copied is what was confirmed: each file at no more bytes than its inspection saw, in blocks, and a file the inspection
      // never saw is not copied at all (the comparison then refuses the folder).
      aplicarModos = copiarYCotejar(fuente.base, hogar, nombres, excluida, (ruta) => {
        const visto = fuente.archivos.get(esLibro(ruta) ? LIBRO : ruta)?.bytes;
        return visto === undefined ? null : Math.min(limiteDeLectura(ruta, j.compartido, MAXIMO_ARCHIVO), visto);
      }, privadoDe).aplicarModos;
    }
    // A generation holds all three folders, even the ones the source did not bring.
    for (const n of CARPETAS_DEL_HOGAR) mkdirSync(join(hogar, n), { recursive: true, mode: 0o700 });
    ganchos.alInstalar?.();
    // A receipt that was only staged in the source is installed from the bytes read and verified here, as a private file.
    for (const [rel, staged] of fuente.pendientes ?? []) {
      let bytes;
      try { exigirRutaReal(staged, fuente.base); bytes = leerAcotado(staged, MAX_RECIBO_BYTES); } catch { throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada."); }
      if (huellaDeArchivo(bytes) !== fuente.huellas.get(rel)) throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada.");
      mkdirSync(dirname(join(hogar, rel)), { recursive: true, mode: 0o700 });
      writeFileSync(join(hogar, rel), bytes, { flag: "wx", mode: 0o600 });
    }
    const preparados = listarHogar(hogar, inventario);
    const esperados = [...fuente.archivos.keys()].filter((r) => r !== "perfiles.json");
    if (preparados.size !== esperados.length) throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada.");
    for (const ruta of esperados) {
      const p = join(hogar, ruta);
      if (!existsSync(p) || huellaDeArchivo(leerRegular(p, limiteDeLectura(ruta, j.compartido, MAXIMO_ARCHIVO))) !== fuente.huellas.get(ruta)) throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada.");
    }
    // What is installed says what was judged: the kind of the prepared generation, read by the reader every access uses, is the
    // source's; and a shared book's receipts are private files whatever mode they came with.
    let instalado;
    try { instalado = tipoDeclarado(join(hogar, "config")); } catch { throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada."); }
    if (instalado !== j.tipo) throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada.");
    if (j.compartido) {
      for (const ruta of esperados.filter((r) => /^data\/libro\/recibos\/[0-9a-f]{64}\.(pdf|jpg|png)$/.test(r))) {
        chmodSync(join(hogar, ruta), 0o600);
        if ((statSync(join(hogar, ruta)).mode & 0o777) !== 0o600) throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada.");
      }
    }

    // 2 · the ledger: its write-ahead log is consolidated, and the one to install is healthy, complete and up to date
    let migrado = null, puntoId = null;
    const ledgerNuevo = join(hogar, LIBRO);
    if (existsSync(ledgerNuevo)) {
      if (fuente.wal) writeFileSync(`${ledgerNuevo}-wal`, fuente.wal, { mode: 0o600 });
      const db = abrirCopiaDeLibro(ledgerNuevo);
      try {
        if (db.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete") throw falloDatos("datos-libro-invalido", "No pude dejar el libro en un solo archivo. No se cambió nada.");
      } finally { db.close(); }
      rmSync(`${ledgerNuevo}-wal`, { force: true });
      rmSync(`${ledgerNuevo}-shm`, { force: true });
      // A point of the ledger as received, whether or not it needs migrating: finco makes a new one on every import. It is made in
      // the import's own folder and joins the installation's restore points only once the pointer has changed.
      const recibido = join(prep, "punto", "data", "base_datos", "ledger.sqlite");
      mkdirSync(dirname(recibido), { recursive: true, mode: 0o700 });
      copyFileSync(ledgerNuevo, recibido);
      const punto = await crearPunto({ raizDatos: join(prep, "punto", "data"), motivo: "manual", ahora });
      verificarPunto({ raizDatos: join(prep, "punto", "data"), id: punto.id });
      efectos.punto = true;
      puntoId = punto.id;
      efectos.puntoId = punto.id;
      const d = abrirCopiaDeLibro(ledgerNuevo);
      try {
        const m = migracionesDelLibro(d);
        if (huellaDelLibro(d) !== libro.huella) throw falloDatos("datos-no-coincide", "El libro no quedó igual al origen: no lo uso. No se cambió nada.");
        const pendientes = migracionesDelCodigo().filter((n) => !m.nombres.includes(n));
        if (pendientes.length) {
          migrate(d, MIGRACIONES_DEL_CODIGO);
          const despues = conteosDelLibro(d);
          // A migration may seed rows, never remove them.
          for (const [t, n] of Object.entries(libro.conteos)) if (!(despues[t] >= n)) throw falloDatos("datos-no-coincide", "La migración quitó filas del libro: no la uso. No se cambió nada.");
          migrado = { de: m.ultima?.slice(0, 4) ?? null, a: migracionesDelLibro(d).ultima?.slice(0, 4) ?? null };
        }
        const final = migracionesDelLibro(d);
        if (d.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete" || !libroSano(d) || migracionesDelCodigo().some((n) => !final.nombres.includes(n))) {
          throw falloDatos("datos-libro-invalido", "El libro que se instalaría no pasa la comprobación. No se cambió nada.");
        }
      } finally { d.close(); }
      // The ledger names every receipt by hash and path: each must be in the copy with those bytes, or the copy is not activated.
      const r = abrirCopiaDeLibro(ledgerNuevo, { readOnly: true });
      try { if (j.compartido) verificarRecibosDelLibro(r, join(hogar, "data")); } catch (e) {
        if (e?.motivo === "recibos-por-verificar") throw recibosIncompletos();
        throw e;
      } finally { r.close(); }
    }

    // 3 · the record of what happened, which the app shows on opening
    const falta = loQueFalta(fuente, raiz);
    const registro = {
      formato: 1, importado_en: ahora.toISOString(), origen: fuente.tipo === "zip" ? "zip" : "carpeta", archivos: resumen.archivos, bytes: resumen.bytes,
      iguales: true, con_huellas: resumen.conHuellas, migrado, antes: antes ? antes.slice(raiz.length + 1) : null, falta,
    };
    mkdirSync(dirname(join(hogar, REGISTRO_DE_IMPORTACION)), { recursive: true, mode: 0o700 });
    writeFileSync(join(hogar, REGISTRO_DE_IMPORTACION), `${JSON.stringify(registro, null, 2)}\n`, { mode: 0o600 });
    // The source's folder modes go on only now: the rescued receipt, the ledger's log and this record were all written into folders that may be read-only at the source.
    aplicarModos();

    // The journal names the point the closing must find, or that there is none, before the pointer can change.
    escribirDiario(prep, { ...diario, punto: puntoId });
    // 4 · commit: the pointer is the one change. A failure before it removes the new generation; after it nothing is undone.
    try {
      ganchos.alCambiar?.("antes-del-puntero");
      cambiarPuntero(raiz, nueva, renombrar);
    } catch (e) {
      // What the failure left is judged once, by the closing, in the catch below.
      throw e?.codigo ? e : falloDatos("datos-cambio-fallido", "No pude cambiar el hogar: dejé tus datos como estaban.");
    }
    ganchos.alCambiar?.("puntero");
    // The same decision a later import runs on a journal it finds; a doubt keeps both generations and the journal.
    cierre = cerrarImportacion(raiz, prep, { anterior: diario.anterior, nueva, punto: puntoId });
    // Only a finished closing is a success: an undone one or a doubt is the failure the catch below says in its own words.
    if (cierre.resultado === "incierta") throw falloDatos("datos-recuperacion-pendiente", "La importación no terminó de cerrarse.");
    if (cierre.resultado === "deshecha") throw falloDatos("datos-cambio-fallido", "No pude cambiar el hogar: dejé tus datos como estaban.");
    if (cierre.limpieza === "pendiente") { conservar = true; pendiente = true; }
    const sujeto = fuente.tipo === "zip" ? "al .zip" : "a la carpeta";
    return (resultado = { ok: true, archivos: resumen.archivos, bytes: resumen.bytes, texto: archivosIguales(resumen.archivos, sujeto), migrado, antes, falta, limpieza: true });
  } catch (e) {
    // The closing's outcome says what became of the household. An abort before the pointer changed takes the built generation away;
    // one that finds the imported household in force is left for the next import to close, and a doubt keeps both generations.
    if (diarioEscrito && !cierre) {
      try {
        const d = { ...diarioEscrito, punto: efectos.puntoId ?? null };
        const c = juzgarCierre(raiz, prep, d);
        cierre = c.resultado === "hecha" ? { ...c, resultado: "incierta" } : ejecutarCierre(raiz, prep, d, c);
      } catch (x) { cierre = incierta("desconocido"); }
    }
    if (cierre && (cierre.resultado === "incierta" || cierre.limpieza === "pendiente")) { conservar = true; if (cierre.limpieza === "pendiente") pendiente = true; }
    throw error = (cierre && (cierre.hogar !== "anterior" || cierre.resultado === "incierta")) || efectos.recuperado > 0 || efectos.copia || efectos.temporal ? salidaPublica(e, cierre, efectos) : e;
  } finally {
    // Each closing step is its own: one that fails neither replaces the outcome already decided nor skips the next, and the lock
    // is the last to go.
    try { fuente?.cerrar(); } catch { pendiente = true; }
    // A generation that was built and never became the household goes with the import that built it.
    try { if (prep && !conservar) rmSync(prep, { recursive: true, force: true }); } catch { pendiente = true; }
    // The exit hook stays armed until the claim is really released, so a release that failed is still retried when the process ends.
    try { candado?.liberar(); desarmar(); } catch { pendiente = true; }
    if (resultado && (pendiente || efectos.temporal)) { resultado.limpieza = false; resultado.texto += " El hogar importado está activo; quedó algo temporal de finco sin limpiar."; }
    else if (error && (pendiente || efectos.temporal) && !error.temporalDicho) {
      // An answer already composed from the household's state only gains the leftover; a plain refusal is composed again with it, so
      // its «No se cambió nada» never sits beside what was left to clean.
      if (error.compuesta) error.message += " Quedó algo temporal de finco sin limpiar.";
      else throw salidaPublica(error, error.cierre ?? null, { ...efectos, temporal: true });
    }
  }
}
