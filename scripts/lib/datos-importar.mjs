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
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { copiarYCotejar, inventario, tomarHogar } from "./carpeta-de-uso.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { MAXIMO_ARCHIVO, S_IFDIR, S_IFLNK, S_IFMT, S_IFREG, abrirZip } from "./datos-zip.mjs";
import {
  CARPETAS_DEL_HOGAR, CARPETA_DE_ANTES, FORMATO, LIBRO, MANIFIESTO, REGISTRO_DE_IMPORTACION, abrirCopiaDeLibro, canonica, conteosDelLibro, esLibro,
  exigirCarpetasReales, excluida, falloDatos, huellaDeArchivo, huellaDelLibro, leerRegular, libroSano, listarHogar, migracionesDelCodigo,
  migracionesDelLibro, seQuedaAqui, versionDeFinco,
} from "./datos-hogar.mjs";
import { exigirAppCerrada } from "./instalar-version.mjs";
import { migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { crearPunto, verificarPunto } from "./restauracion-disco.mjs";
import { hoyLocal, horaLocal } from "./fecha-local.mjs";

/** The most a source may expand to; a declared size is a claim, so the real reads are bounded again entry by entry. */
export const MAXIMO_TOTAL = 8 * 2 ** 30;

const RECHAZOS = {
  "datos-ruta-absoluta": "trae rutas absolutas, que podrían escribir fuera de finco",
  "datos-ruta-fuera": "trae rutas con «..», que podrían escribir fuera de finco",
  "datos-enlace": "trae enlaces simbólicos, que pueden apuntar fuera de la carpeta",
  "datos-archivo-especial": "trae algo que no es un archivo común (un socket, una tubería o un dispositivo)",
};

/** Un nombre de archivo de un .zip o de la lista de huellas: relativo, sin `..`, sin barras invertidas ni caracteres de control. */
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
 * Lee el origen sin escribir en el hogar. `origen` es un .zip o una carpeta. Devuelve la fuente: sus archivos
 * (ruta → {bytes, modo, leer}), la lista de huellas si trae una, y cómo cerrarla. Lanza `falloDatos` ante lo que se rechaza.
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
    // Un .zip hecho a mano con el Finder envuelve todo en una carpeta y añade __MACOSX: se entra a la carpeta.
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

function abrirCarpeta(ruta) {
  const base = realpathSync.native(ruta);
  exigirCarpetasReales(base);
  const archivos = new Map();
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
      archivos.set(esLibro(rr) ? LIBRO : rr, { bytes: statSync(p).size, modo, leer: () => leerRegular(p) });
    }
  }
  let manifiesto = null;
  if (existsSync(join(base, MANIFIESTO))) manifiesto = leerManifiesto(leerRegular(join(base, MANIFIESTO)));
  if (existsSync(join(base, "perfiles.json")) && manifiesto?.archivos.some((a) => a.ruta === "perfiles.json")) {
    const p = join(base, "perfiles.json");
    archivos.set("perfiles.json", { bytes: statSync(p).size, modo: 0o644, leer: () => leerRegular(p) });
  }
  // A finco folder that was in use may hold rows still in the ledger's write-ahead log: they belong to the ledger.
  const lateral = join(base, `${LIBRO}-wal`);
  const wal = existsSync(lateral) && archivos.has(LIBRO) ? leerRegular(lateral) : null;
  return { tipo: manifiesto ? "carpeta-exportada" : "carpeta-finco", manifiesto, archivos, wal, cerrar: () => {}, ruta: base, base };
}

/**
 * Hashes every file once (the sha256s are what the staged copy is compared with) and, when the source carries a list of
 * fingerprints, compares each file with its own and rejects what is extra or missing.
 */
function cotejarHuellas(fuente) {
  const distinto = () => falloDatos("datos-huella-distinta", "Algún archivo no coincide con su huella: el origen cambió o se dañó después de exportarse. No se importó nada.");
  const huellas = new Map();
  let total = 0;
  for (const [ruta, f] of fuente.archivos) {
    total += f.bytes;
    if (f.bytes > MAXIMO_ARCHIVO || total > MAXIMO_TOTAL) throw falloDatos("datos-demasiado-grande", "Lo que elegiste es demasiado grande para importarlo con seguridad. No se importó nada.");
    const bytes = f.leer();
    if (bytes.length !== f.bytes) throw distinto();
    huellas.set(ruta, huellaDeArchivo(bytes));
  }
  fuente.huellas = huellas;
  const m = fuente.manifiesto;
  if (!m) return;
  const listados = new Map(m.archivos.map((a) => [canonica(a.ruta), a]));
  if (listados.size !== m.archivos.length) throw distinto();
  for (const ruta of fuente.archivos.keys()) if (!listados.has(canonica(ruta))) throw distinto();
  for (const [clave, a] of listados) {
    const ruta = [...fuente.archivos.keys()].find((r) => canonica(r) === clave);
    if (!ruta && excluida(canonica(a.ruta))) continue;
    if (!ruta || fuente.archivos.get(ruta).bytes !== a.bytes || huellas.get(ruta) !== a.sha256) throw distinto();
  }
}

/** Revisa el libro del origen en una copia de descarte del temporal: sano y no más nuevo que este código. */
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
  if (!archivos || ![...fuente.archivos.keys()].some((r) => r.startsWith("data/"))) {
    throw falloDatos("datos-sin-datos", "No encontré una carpeta data/ con datos de finco. No se importó nada.");
  }
  let version = fuente.manifiesto?.finco?.version ?? null;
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
  const r = realpathSync.native(raiz);
  const cr = canonica(real), crr = canonica(r);
  if (cr === crr || cr.startsWith(`${crr}/`) && CARPETAS_DEL_HOGAR.some((n) => cr === `${crr}/${n}` || cr.startsWith(`${crr}/${n}/`))) {
    throw falloDatos("datos-origen-dentro", "Elegiste los datos que finco ya usa: no hay nada que importar de ahí. No se importó nada.");
  }
}

/** ¿Hay algo del hogar en uso? Sirve para pedir el segundo «sí» y guardar antes un .zip. */
export function hogarEnUso(raiz) {
  const lista = listarHogar(raiz, inventario);
  return { libro: existsSync(join(raiz, LIBRO)), archivos: lista.size, bytes: [...lista.values()].reduce((s, v) => s + v, 0) };
}

/** A digest of what was judged: every file's path, size and sha256, the ledger's log, and whether data already exists. */
function sellar(fuente, enUso) {
  const h = createHash("sha256");
  for (const [ruta, f] of [...fuente.archivos].sort(([a], [b]) => (a < b ? -1 : 1))) h.update(`${ruta}\0${f.bytes}\0${fuente.huellas.get(ruta)}\0`);
  h.update(`wal\0${fuente.wal ? huellaDeArchivo(fuente.wal) : "-"}\0uso\0${enUso.libro}\0${enUso.archivos > 0}`);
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
    return { fuente, libro, resumen, enUso, sello: sellar(fuente, enUso) };
  } catch (e) { fuente.cerrar(); throw e; }
}

/** El juicio del origen, sin escribir en el hogar. Devuelve el resumen (conteo, bytes, versión y fecha del libro; sin contenidos) y su `sello`. */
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

/** Lo que este hogar no tiene tras importar y la persona debe saber, según lo que de verdad quedó. Sin nombres de archivos. */
function loQueFalta(fuente, hogar) {
  const falta = [];
  if (!existsSync(join(hogar, "data", "hogar", "personas.json"))) falta.push("Tus teléfonos: el acceso y los emparejamientos no viajan. Vuelve a emparejarlos en «Aparatos del hogar».");
  if (fuente.archivos.has("perfiles.json")) falta.push("Las reglas de lectura que aprendiste (perfiles.json) vienen en el origen, pero finco no las aplica solo.");
  if (!fuente.archivos.has(LIBRO)) falta.push("El origen no trae un libro: finco abre con uno vacío.");
  return falta;
}

/**
 * Puts back every folder that the swap moved out, newest first. Idempotent: it looks at what is where, so it also
 * finishes the work of a process that died half way. Throws if it cannot, and then leaves `anterior` where it is.
 */
function devolver(raiz, prep, renombrar = renameSync) {
  const hogar = join(prep, "hogar"), viejo = join(prep, "anterior");
  for (const n of [...CARPETAS_DEL_HOGAR].reverse()) {
    if (!existsSync(join(viejo, n))) continue;
    if (existsSync(join(raiz, n))) renombrar(join(raiz, n), join(hogar, n));
    renombrar(join(viejo, n), join(raiz, n));
  }
}

/** A swap that a dead process left half done is undone before anything else touches the household. */
function recuperarPendientes(raiz) {
  for (const e of readdirSync(raiz, { withFileTypes: true })) {
    if (!e.isDirectory() || !e.name.startsWith(".finco-importar-")) continue;
    const prep = join(raiz, e.name);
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
function nombreDeRespaldo(carpeta, ahora) {
  const base = `finco-antes-${hoyLocal(ahora)}-${horaLocal(ahora).replace(/\D/g, "")}`;
  for (let i = 0; ; i++) {
    const nombre = `${base}${i ? `-${i + 1}` : ""}.zip`;
    if (!existsSync(join(carpeta, nombre))) return nombre;
  }
}

/**
 * Importa `origen` a `raiz`, si lo que se juzga ahora es lo que la persona confirmó (`sello`). Con algo en uso, guarda
 * antes un .zip nuevo en `antes-de-importar/`. Devuelve `{archivos, bytes, texto, migrado, antes, falta}`. `ganchos`
 * existe para las pruebas: `alCambiar(paso)` corre entre los renames y `renombrar` sustituye a `renameSync` en el cambio.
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
    try { ({ candado, desarmar } = tomarHogar([raiz], "datos.importar")); }
    catch (e) { throw e.codigo === "carpeta-escritura-en-curso" ? falloDatos("datos-escritura-en-curso", "Otro proceso está escribiendo tus datos: espera a que termine y repite.") : e; }
    recuperarPendientes(raiz);
    exigirCarpetasReales(raiz);
    const j = juzgar({ origen, raiz });
    fuente = j.fuente;
    const { resumen, enUso, libro } = j;
    if (j.sello !== sello) throw falloDatos("datos-cambio-origen", "Lo que elegiste, o lo que ya tienes en finco, cambió desde que lo viste: vuelve a elegirlo. No se importó nada.");
    exigirEspacio(raiz, resumen, enUso);

    let antes = null;
    if (enUso.archivos > 0 || enUso.libro) {
      const carpeta = join(raiz, CARPETA_DE_ANTES);
      mkdirSync(carpeta, { recursive: true, mode: 0o700 });
      chmodSync(carpeta, 0o700);
      antes = (await exportarDatos({ raiz, destino: join(carpeta, nombreDeRespaldo(carpeta, ahora)), ahora, yaBloqueado: true, sinReemplazar: true })).destino;
    }
    prep = mkdtempSync(join(raiz, ".finco-importar-"));
    chmodSync(prep, 0o700);
    const hogar = join(prep, "hogar");
    const viejo = join(prep, "anterior");
    mkdirSync(hogar, { mode: 0o700 });
    mkdirSync(viejo, { mode: 0o700 });

    // 1 · armar: todo archivo del origen queda en la carpeta nueva y se coteja con la huella que se juzgó.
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

    // 2 · lo que se queda en esta instalación, con su historia local, pasa de la carpeta de ahora a la nueva
    for (const r of archivosQueSeQuedan(raiz)) {
      mkdirSync(dirname(join(hogar, r)), { recursive: true, mode: 0o700 });
      copyFileSync(join(raiz, r), join(hogar, r));
    }

    // 3 · el libro: su registro de escrituras se consolida, y el que se instalará es sano, completo y al día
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
          // Una migración puede sembrar filas, jamás quitarlas.
          for (const [t, n] of Object.entries(libro.conteos)) if (!(despues[t] >= n)) throw falloDatos("datos-no-coincide", "La migración quitó filas del libro: no la uso. No se cambió nada.");
          migrado = { de: m.ultima?.slice(0, 4) ?? null, a: migracionesDelLibro(d).ultima?.slice(0, 4) ?? null };
        }
        const final = migracionesDelLibro(d);
        if (d.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete" || !libroSano(d) || migracionesDelCodigo().some((n) => !final.nombres.includes(n))) {
          throw falloDatos("datos-libro-invalido", "El libro que se instalaría no pasa la comprobación. No se cambió nada.");
        }
      } finally { d.close(); }
    }

    // 4 · el registro de lo que pasó, que la app muestra al abrir
    const falta = loQueFalta(fuente, hogar);
    const registro = {
      formato: 1, importado_en: ahora.toISOString(), origen: fuente.tipo === "zip" ? "zip" : "carpeta", archivos: resumen.archivos, bytes: resumen.bytes,
      iguales: true, con_huellas: resumen.conHuellas, migrado, antes: antes ? antes.slice(raiz.length + 1) : null, falta,
    };
    writeFileSync(join(hogar, REGISTRO_DE_IMPORTACION), `${JSON.stringify(registro, null, 2)}\n`, { mode: 0o600 });

    // 5 · cambiar: el diario va primero, y lo de antes se conserva en `anterior` hasta que lo nuevo está verificado en su sitio
    writeFileSync(join(prep, "diario.json"), `${JSON.stringify({ carpetas: CARPETAS_DEL_HOGAR })}\n`, { mode: 0o600 });
    try {
      for (const n of CARPETAS_DEL_HOGAR) {
        if (existsSync(join(raiz, n))) renombrar(join(raiz, n), join(viejo, n));
        ganchos.alCambiar?.(`${n}-fuera`);
        if (existsSync(join(hogar, n))) renombrar(join(hogar, n), join(raiz, n));
        ganchos.alCambiar?.(`${n}-dentro`);
      }
      const instalado = abrirCopiaDeLibro(join(raiz, LIBRO));
      try { if (!libroSano(instalado)) throw falloDatos("datos-libro-invalido", "El libro instalado no pasó la comprobación: dejé tus datos como estaban."); } finally { instalado.close(); }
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
