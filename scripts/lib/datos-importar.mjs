// «Importar una carpeta o un .zip»: fills a household from what `datos-exportar.mjs` wrote, from an
// exported folder, or from a finco folder that has a data/. Two steps with a hard line between them:
//   · `inspeccionarOrigen` judges the source and WRITES NOTHING in the household (only scratch files in the
//     system temporary folder, for the ledger checks). It refuses with a code and a plain reason, and hands back a
//     `sello`: a digest of exactly what it judged (every file's bytes and sha256, and whether data already exists).
//   · `importarDatos` opens the source ONCE, judges it again, and goes on only if its sello is the one the person
//     confirmed. It then saves a zip of what is there now (when there is something), builds the new household
//     next to the old one on the same volume, compares every file with the source, swaps the folders and puts the
//     old ones back, from a journal, if the swap fails or the process dies half way.
// It takes only data/, config/ and output/, minus `excluida` (phone access, the advisor key, restore points, the
// installed-version record, the local history, locks, temporaries): those stay with THIS installation, and what
// `seQuedaAqui` names is carried over from the household being replaced.
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { copiarYCotejar, inventario, tomarHogar } from "./carpeta-de-uso.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { MAXIMO_ARCHIVO, MAXIMO_TOTAL, S_IFDIR, S_IFLNK, S_IFMT, S_IFREG, abrirZip } from "./datos-zip.mjs";
import {
  CARPETAS_DEL_HOGAR, CARPETA_DE_ANTES, FORMATO, LIBRO, MANIFIESTO, REGISTRO_DE_IMPORTACION, abrirCopiaDeLibro, canonica, carpetaSincronizada, conteosDelLibro, esLibro,
  exigirCarpetasReales, excluida, falloDatos, huellaDeArchivo, huellaDelLibro, leerRegular, libroSano, listarHogar, migracionesDelCodigo,
  migracionesDelLibro, seQuedaAqui, versionDeFinco,
} from "./datos-hogar.mjs";
import { sesionesDeHogar } from "./hogar-disco.mjs";
import { llavesDeHogar } from "./atajo-disco.mjs";
import { cambiarPuntero, dirDeGeneracion, leerPuntero, raizHogar, DIR_GENERACIONES } from "./hogar-unidad.mjs";
import { exigirAppCerrada } from "./instalar-version.mjs";
import { migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { crearPunto, verificarPunto } from "./restauracion-disco.mjs";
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
    for (const e of z.entradas) {
      if (e.nombre.endsWith("/") || !e.nombre.startsWith(prefijo) || e.nombre.startsWith("__MACOSX/")) continue;
      const nombre = e.nombre.slice(prefijo.length);
      if (nombre === MANIFIESTO) { manifiesto = leerManifiesto(z.leer(e)); continue; }
      const r = rutaNormal(nombre);
      if ((delHogar(r) && !excluida(r)) || r === "perfiles.json") archivos.set(r, { bytes: e.bytes, modo: e.modo === null ? 0o600 : e.modo & 0o777, leer: () => z.leer(e) });
    }
    // A zip made by finco always carries its list of fingerprints; without it nothing could vouch for the files.
    if (!manifiesto) throw falloDatos("datos-formato-invalido", "Este .zip no trae la lista de huellas de finco (finco-datos.json): no lo importo. No se importó nada.");
    return { tipo: "zip", manifiesto, archivos, wal: null, cerrar: () => z.cerrar(), ruta, base: null };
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
      archivos.set(esLibro(rr) ? LIBRO : rr, { bytes: statSync(p).size, modo, leer: () => leer(p) });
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
  for (const [ruta, f] of fuente.archivos) {
    const bytes = f.leer();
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

/** Checks the source's ledger on a scratch copy in the temp folder: healthy and not newer than this code. */
function juzgarLibro(fuente) {
  const f = fuente.archivos.get(LIBRO);
  if (!f) return null;
  const descarte = mkdtempSync(join(tmpdir(), "finco-importar-"));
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
      return { migraciones: m.n, ultima: m.ultima, numero: m.ultima ? m.ultima.slice(0, 4) : null, pendientes: migracionesDelCodigo().filter((n) => !m.nombres.includes(n)).length, conteos: conteosDelLibro(db), huella: huellaDelLibro(db) };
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

/** Is any of the household in use? It decides whether to ask the second «sí» and save a .zip first. */
export function hogarEnUso(raiz) {
  const casa = raizHogar(raiz);
  const lista = listarHogar(casa, inventario);
  return { libro: existsSync(join(casa, LIBRO)), archivos: lista.size, bytes: [...lista.values()].reduce((s, v) => s + v, 0) };
}

/** A digest of what was judged: every file's path, size and sha256, the ledger's log, and whether data already exists. */
function sellar(fuente, enUso, resumen) {
  const h = createHash("sha256");
  h.update(`vista\0${resumen.version}\0${resumen.fecha}\0${resumen.archivos}\0${resumen.bytes}\0${resumen.libro?.numero}\0${resumen.libro?.pendientes}\0${resumen.conHuellas}\0`);
  for (const [ruta, f] of [...fuente.archivos].sort(([a], [b]) => (a < b ? -1 : 1))) h.update(`${ruta}\0${f.bytes}\0${fuente.huellas.get(ruta)}\0`);
  h.update(`wal\0${fuente.wal ? huellaDeArchivo(fuente.wal) : "-"}\0uso\0${enUso.libro}\0${enUso.archivos}\0${enUso.bytes}`);
  return h.digest("hex");
}

/** Opens the source and judges it: the one reading both the inspection and the import stand on. */
function juzgar({ origen, raiz }) {
  exigirFuera(raiz, origen);
  const fuente = abrirOrigen(origen);
  try {
    cotejarHuellas(fuente);
    const libro = juzgarLibro(fuente);
    const resumen = resumenDe(fuente, libro);
    const enUso = hogarEnUso(raiz);
    return { fuente, libro, resumen, enUso, sello: sellar(fuente, enUso, resumen) };
  } catch (e) { fuente.cerrar(); throw e; }
}

/** Judges the source without writing to the household. Returns the summary (count, bytes, version and ledger date; no contents) and its `sello`. */
export function inspeccionarOrigen({ origen, raiz }) {
  const j = juzgar({ origen, raiz });
  try { return { ...j.resumen, enUso: j.enUso, sello: j.sello }; } finally { j.fuente.cerrar(); }
}

// ── armar, cotejar y cambiar ───────────────────────────────────────────────────────────────────────

/** Every file of the household being replaced that this installation keeps (its own state and local history). */
function archivosQueSeQuedan(raiz) {
  const lista = [];
  for (const n of CARPETAS_DEL_HOGAR) {
    if (!existsSync(join(raiz, n))) continue;
    for (const e of readdirSync(join(raiz, n), { recursive: true, withFileTypes: true })) {
      const p = join(e.parentPath, e.name);
      if (e.isFile() && !lstatSync(p).isSymbolicLink() && seQuedaAqui(p.slice(raiz.length + 1).split(sep).join("/"))) lista.push(p.slice(raiz.length + 1));
    }
  }
  return lista;
}

function extraer(fuente, hogar) {
  for (const [ruta, f] of fuente.archivos) {
    if (ruta === "perfiles.json") continue;
    const destino = join(hogar, ruta);
    mkdirSync(dirname(destino), { recursive: true, mode: 0o700 });
    writeFileSync(destino, f.leer(), { mode: f.modo & 0o777 || 0o600, flag: "wx" });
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
  if (!fuente.archivos.has(LIBRO)) falta.push("El origen no trae un libro: finco abre con uno vacío.");
  return falta;
}

/**
 * Puts back every folder that the swap moved out, newest first. Idempotent: it looks at what is where, so it also
 * finishes the work of a process that died half way. Throws if it cannot, and then leaves `anterior` where it is.
 */
const MARCA_PROPIA = "propietario-finco.json";

/** The journal is written whole (temp + rename), so a present one that does not parse is not ours: nothing is moved or deleted on its word. */
function leerDiario(prep) {
  const ruta = join(prep, "diario.json");
  if (!existsSync(ruta)) return null;
  let d;
  try { d = JSON.parse(readFileSync(ruta, "utf8")); } catch { d = null; }
  const id = (x) => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x);
  const bien = d?.unidad === true ? id(d.anterior) && id(d.nueva) : Array.isArray(d?.existian) && d.existian.every((n) => CARPETAS_DEL_HOGAR.includes(n));
  if (!bien) throw falloDatos("datos-diario-invalido", "El diario de una importación anterior no se puede leer.");
  return d;
}

/**
 * Undoes, or finishes, a swap of generations. The pointer is the only thing the swap changes in place, so it is either
 * on the old generation (the new one is garbage) or on the new one: confirmed (the old one is garbage) or not (it goes back).
 */
function devolverUnidad(raiz, d, renombrar = renameSync) {
  const actual = leerPuntero(raiz);
  const nueva = dirDeGeneracion(raiz, d.nueva), anterior = dirDeGeneracion(raiz, d.anterior);
  if (actual !== d.nueva && actual !== d.anterior) throw falloDatos("datos-recuperacion-pendiente", "El hogar actual no es ninguno de los dos de la importación: no borro nada.");
  if (actual === d.nueva && d.confirmada) rmSync(anterior, { recursive: true, force: true });
  else {
    if (actual === d.nueva) cambiarPuntero(raiz, d.anterior, renombrar);
    rmSync(nueva, { recursive: true, force: true });
  }
}

function devolver(raiz, prep, renombrar = renameSync) {
  const hogar = join(prep, "hogar"), viejo = join(prep, "anterior");
  const d = leerDiario(prep);
  if (d?.unidad) return devolverUnidad(raiz, d, renombrar);
  const existian = d?.existian ?? [];
  for (const n of [...CARPETAS_DEL_HOGAR].reverse()) {
    if (!existsSync(join(viejo, n))) {
      // The home had no such folder and the swap installed the new one: it goes back to the staging folder.
      if (!existian.includes(n) && existsSync(join(raiz, n)) && !existsSync(join(hogar, n))) renombrar(join(raiz, n), join(hogar, n));
      continue;
    }
    if (existsSync(join(raiz, n))) renombrar(join(raiz, n), join(hogar, n));
    renombrar(join(viejo, n), join(raiz, n));
  }
}

/** A swap that a dead process left half done is undone before anything else touches the household. */
function recuperarPendientes(raiz) {
  for (const e of readdirSync(raiz, { withFileTypes: true })) {
    if (!e.isDirectory() || !e.name.startsWith(".finco-importar-")) continue;
    const prep = join(raiz, e.name);
    if (!existsSync(join(prep, MARCA_PROPIA)) || lstatSync(join(prep, MARCA_PROPIA)).isSymbolicLink()) continue;
    if (existsSync(join(prep, "diario.json"))) {
      try { devolver(raiz, prep); } catch { throw falloDatos("datos-recuperacion-pendiente", `Una importación anterior quedó a medias y no pude devolver tus datos. Están a salvo en la carpeta ${e.name} de finco: no borres nada y pide ayuda.`); }
    }
    rmSync(prep, { recursive: true, force: true });
  }
}

/** The disk must hold the new household, the zip of the old one and room to spare: running out half way is the failure to avoid. */
function exigirEspacio(raiz, resumen, enUso) {
  let libres;
  try { const f = statfsSync(raiz); libres = f.bavail * f.bsize; } catch { return; }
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
 * Imports `origen` into `raiz`, if what is judged now is what the person confirmed (`sello`). With data in use, it first
 * saves a new .zip in `antes-de-importar/`. Returns `{archivos, bytes, texto, migrado, antes, falta}`. `ganchos` exists
 * for tests: `alCambiar(step)` runs between the renames and `renombrar` replaces `renameSync` in the swap.
 */
export async function importarDatos({ origen, raiz, sello, ahora = new Date(), ganchos = {}, comprobarApp = exigirAppCerrada }) {
  raiz = realpathSync(raiz);
  try { comprobarApp(raiz); }
  catch (e) { throw falloDatos("datos-app-abierta", e.codigo === "version-cierra-app-local" ? "finco sigue abierto: ciérralo antes de importar." : "No pude comprobar que finco esté cerrado: no importo."); }
  if (typeof sello !== "string" || !/^[0-9a-f]{64}$/.test(sello)) throw falloDatos("datos-sin-confirmacion", "Falta la confirmación de lo que se va a importar. No se importó nada.");
  let candado = null, desarmar = () => {}, fuente = null, prep = null, conservar = false;
  const renombrar = ganchos.renombrar ?? renameSync;
  try {
    // One exclusion from the first look to the swap: the zip of what exists, the copy and the replacement see one household.
    try { ({ candado, desarmar } = tomarHogar([raiz], "datos.importar", { restauracion: leerPuntero(raiz) === null })); }
    catch (e) { throw e.codigo === "carpeta-escritura-en-curso" ? falloDatos("datos-escritura-en-curso", "Otro proceso está escribiendo tus datos: espera a que termine y repite.") : e; }
    recuperarPendientes(raiz);
    const casa = raizHogar(raiz);
    const unidad = casa !== raiz;
    exigirCarpetasReales(casa);
    const j = juzgar({ origen, raiz });
    fuente = j.fuente;
    const { resumen, enUso, libro } = j;
    if (j.sello !== sello) throw falloDatos("datos-cambio-origen", "Lo que elegiste, o lo que ya tienes en finco, cambió desde que lo viste: vuelve a elegirlo. No se importó nada.");
    exigirEspacio(raiz, resumen, enUso);

    let antes = null;
    if (enUso.archivos > 0 || enUso.libro) {
      const carpeta = join(raiz, CARPETA_DE_ANTES);
      mkdirSync(carpeta, { recursive: true, mode: 0o700 });
      const dueno = lstatSync(carpeta);
      if (dueno.isSymbolicLink() || !dueno.isDirectory()) throw falloDatos("datos-enlace", "La carpeta de respaldos es un enlace: no guardo ahí. No se cambió nada.");
      chmodSync(carpeta, 0o700);
      antes = (await exportarDatos({ raiz, destino: join(carpeta, nombreDeRespaldo(carpeta, ahora)), ahora, yaBloqueado: true, sinReemplazar: true, sincroniza: sinNube, permitirSinDatos: true })).destino;
    }
    prep = mkdtempSync(join(raiz, ".finco-importar-"));
    chmodSync(prep, 0o700);
    // Recovery touches only a folder that carries this marker: an unknown folder with the same prefix is left alone.
    writeFileSync(join(prep, MARCA_PROPIA), `${JSON.stringify({ pid: process.pid })}\n`, { mode: 0o600 });
    // A household behind a pointer is replaced as a whole: the new generation is built beside the old one and the pointer
    // is the only thing that changes. Without a pointer the three folders are swapped one by one, as before.
    const nueva = unidad ? randomUUID() : null;
    const hogar = unidad ? dirDeGeneracion(raiz, nueva) : join(prep, "hogar");
    const viejo = join(prep, "anterior");
    const diario = unidad ? { unidad: true, anterior: leerPuntero(raiz), nueva, confirmada: false } : null;
    if (unidad) {
      // The journal exists before the generation does, so a process that dies while building it leaves a way to take it away.
      writeFileSync(join(prep, "diario.tmp"), `${JSON.stringify(diario)}\n`, { mode: 0o600 });
      renameSync(join(prep, "diario.tmp"), join(prep, "diario.json"));
      mkdirSync(join(raiz, DIR_GENERACIONES), { recursive: true, mode: 0o700 });
      mkdirSync(hogar, { mode: 0o700 });
      for (const n of CARPETAS_DEL_HOGAR) mkdirSync(join(hogar, n), { mode: 0o700 });
    } else {
      mkdirSync(hogar, { mode: 0o700 });
      mkdirSync(viejo, { mode: 0o700 });
    }

    // 1 · stage: every file of the source lands in the new folder and is compared with the digest that was judged.
    if (fuente.tipo === "zip") extraer(fuente, hogar);
    else {
      const nombres = CARPETAS_DEL_HOGAR.filter((n) => existsSync(join(fuente.base, n)));
      copiarYCotejar(fuente.base, hogar, nombres, excluida);
    }
    const preparados = listarHogar(hogar, inventario);
    const esperados = [...fuente.archivos.keys()].filter((r) => r !== "perfiles.json");
    if (preparados.size !== esperados.length) throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada.");
    for (const ruta of esperados) {
      const p = join(hogar, ruta);
      if (!existsSync(p) || huellaDeArchivo(leerRegular(p)) !== fuente.huellas.get(ruta)) throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada.");
    }

    // 2 · what stays with this installation, with its local history, moves from the current folder to the new one
    // (A household behind a pointer has nothing to carry: those files never left the installation's own folder.)
    for (const r of unidad ? [] : archivosQueSeQuedan(raiz)) {
      mkdirSync(dirname(join(hogar, r)), { recursive: true, mode: 0o700 });
      copyFileSync(join(raiz, r), join(hogar, r));
    }

    // 3 · the ledger: its write-ahead log is consolidated, and the one to install is healthy, complete and up to date
    let migrado = null;
    const ledgerNuevo = join(hogar, LIBRO);
    if (existsSync(ledgerNuevo)) {
      if (fuente.wal) writeFileSync(`${ledgerNuevo}-wal`, fuente.wal, { mode: 0o600 });
      const db = abrirCopiaDeLibro(ledgerNuevo);
      try {
        if (db.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete") throw falloDatos("datos-libro-invalido", "No pude dejar el libro en un solo archivo. No se cambió nada.");
      } finally { db.close(); }
      rmSync(`${ledgerNuevo}-wal`, { force: true });
      rmSync(`${ledgerNuevo}-shm`, { force: true });
      // A point of the ledger as received, whether or not it needs migrating: finco makes a new one on every import.
      const punto = await crearPunto({ raizDatos: join(hogar, "data"), motivo: "manual", ahora });
      verificarPunto({ raizDatos: join(hogar, "data"), id: punto.id });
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
    }

    // 4 · the record of what happened, which the app shows on opening
    const falta = loQueFalta(fuente, raiz);
    const registro = {
      formato: 1, importado_en: ahora.toISOString(), origen: fuente.tipo === "zip" ? "zip" : "carpeta", archivos: resumen.archivos, bytes: resumen.bytes,
      iguales: true, con_huellas: resumen.conHuellas, migrado, antes: antes ? antes.slice(raiz.length + 1) : null, falta,
    };
    mkdirSync(dirname(join(hogar, REGISTRO_DE_IMPORTACION)), { recursive: true, mode: 0o700 });
    writeFileSync(join(hogar, REGISTRO_DE_IMPORTACION), `${JSON.stringify(registro, null, 2)}\n`, { mode: 0o600 });

    // 5 · swap: the journal goes first, and what existed is kept until the new is verified in place
    if (unidad) {
      try {
        cambiarPuntero(raiz, nueva, renombrar);
        ganchos.alCambiar?.("puntero");
        // Only a ledger the source brought is checked: opening a missing one would create it.
        if (fuente.archivos.has(LIBRO)) {
          const instalado = abrirCopiaDeLibro(join(raizHogar(raiz), LIBRO), { readOnly: true });
          try { if (!libroSano(instalado)) throw falloDatos("datos-libro-invalido", "El libro instalado no pasó la comprobación: dejé tus datos como estaban."); } finally { instalado.close(); }
        }
        writeFileSync(join(prep, "diario.tmp"), `${JSON.stringify({ ...diario, confirmada: true })}\n`, { mode: 0o600 });
        renameSync(join(prep, "diario.tmp"), join(prep, "diario.json"));
      } catch (e) {
        try { devolverUnidad(raiz, diario, renombrar); }
        catch { conservar = true; throw falloDatos("datos-recuperacion-pendiente", `No pude devolver tus datos anteriores. Están a salvo en la carpeta ${prep.slice(raiz.length + 1)} de finco: no borres nada y pide ayuda.`); }
        throw e.codigo ? e : falloDatos("datos-cambio-fallido", "No pude cambiar el hogar: dejé tus datos como estaban.");
      }
      rmSync(dirDeGeneracion(raiz, diario.anterior), { recursive: true, force: true });
      const sujeto = fuente.tipo === "zip" ? "al .zip" : "a la carpeta";
      return { ok: true, archivos: resumen.archivos, bytes: resumen.bytes, texto: `${resumen.archivos} archivos, iguales ${sujeto}`, migrado, antes, falta };
    }
    writeFileSync(join(prep, "diario.tmp"), `${JSON.stringify({ carpetas: CARPETAS_DEL_HOGAR, existian: CARPETAS_DEL_HOGAR.filter((n) => existsSync(join(raiz, n))) })}\n`, { mode: 0o600 });
    renameSync(join(prep, "diario.tmp"), join(prep, "diario.json"));
    try {
      for (const n of CARPETAS_DEL_HOGAR) {
        if (existsSync(join(raiz, n))) renombrar(join(raiz, n), join(viejo, n));
        ganchos.alCambiar?.(`${n}-fuera`);
        if (existsSync(join(hogar, n))) renombrar(join(hogar, n), join(raiz, n));
        ganchos.alCambiar?.(`${n}-dentro`);
      }
      // Only a ledger the source brought is checked: opening a missing one would create it.
      if (fuente.archivos.has(LIBRO)) {
        const instalado = abrirCopiaDeLibro(join(raiz, LIBRO), { readOnly: true });
        try { if (!libroSano(instalado)) throw falloDatos("datos-libro-invalido", "El libro instalado no pasó la comprobación: dejé tus datos como estaban."); } finally { instalado.close(); }
      }
    } catch (e) {
      try { devolver(raiz, prep, renombrar); }
      catch { conservar = true; throw falloDatos("datos-recuperacion-pendiente", `No pude devolver tus datos anteriores. Están a salvo en la carpeta ${prep.slice(raiz.length + 1)} de finco: no borres nada y pide ayuda.`); }
      throw e.codigo ? e : falloDatos("datos-cambio-fallido", "No pude cambiar las carpetas: dejé tus datos como estaban.");
    }
    const sujeto = fuente.tipo === "zip" ? "al .zip" : "a la carpeta";
    return { ok: true, archivos: resumen.archivos, bytes: resumen.bytes, texto: `${resumen.archivos} archivos, iguales ${sujeto}`, migrado, antes, falta };
  } finally {
    fuente?.cerrar();
    if (prep && !conservar) rmSync(prep, { recursive: true, force: true });
    desarmar();
    candado?.liberar();
  }
}
