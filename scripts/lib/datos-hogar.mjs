// What «Tus datos» moves: the household's data/, config/ and output/, minus what belongs to ONE machine
// or ONE moment. Shared by the export (datos-exportar.mjs) and the importer (datos-importar.mjs) so that
// both sides agree on what travels. This lib never prints a file name or a value: the names in a
// household are private (hogar-copia.mjs `inventario`).
import { esRetenido } from "./hogar-retenido.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync, readSync, readdirSync, realpathSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { MAXIMO_ARCHIVO, MAXIMO_TOTAL } from "./datos-zip.mjs";
import { leerEstadoVersion } from "./version-registro.mjs";

export const CARPETAS_DEL_HOGAR = Object.freeze(["data", "config", "output"]);
export const LIBRO = "data/base_datos/ledger.sqlite";
export const MANIFIESTO = "finco-datos.json";
export const FORMATO = 1;
export const REGISTRO_DE_IMPORTACION = "data/ultima-importacion.json";
export const CARPETA_DE_ANTES = "antes-de-importar";

export const falloDatos = (codigo, texto) => Object.assign(new Error(texto), { codigo });
/** «1 archivo, igual al .zip», «3 archivos, iguales al .zip»: the export, the import and «Última importación» all take it from here, so they agree in number. */
export const archivosIguales = (n, aQue) => (n === 1 ? `1 archivo, igual ${aQue}` : `${n} archivos, iguales ${aQue}`);

// What `esRetenido` names (phone access, the advisor's key, proposals and log, restore points, the version records and the
// write-invocation log) belongs to this installation and stays where it is: a pairing or a key copied to another Mac would
// be a credential copied, and what is signed with the local key is of no use elsewhere. Lock files, other logs and
// temporaries are noise, and the ledger's sidecars would contradict the ledger copy that travels
// (the export folds the copied log into the ledger copy, journal mode DELETE).
// `.version-<uuid>` and `.oferta-<uuid>` are what version-registro.mjs and version-ofertas.mjs leave next to the data they write.
const SEGMENTO_TEMPORAL = /^\.(finco-|parcial-|sqlite-escritura-probe|version-|oferta-)/;
// `.tmp-<pid>` is what the private-file writer leaves (acciones/json-privado.mjs); `.tmp` alone is older writers.
const ARCHIVO_DE_RUIDO = /(\.(lock|candado|log|tmp)|\.tmp-\d+|\.sqlite-(journal|wal|shm))$|^\.ds_store$/;
const HISTORIA = /^data\/(?:.*\/)?(?:bitacora[^/]*\.jsonl|invocaciones-escritura[^/]*\.log)$/;

/**
 * The identity a path has on the Mac's volume: Unicode-normalised (NFC) and case-folded, per segment. Two names that
 * differ only that way are the SAME file there, so the exclusion list, duplicate detection and the ledger's identity
 * all judge this form, never the raw string.
 */
export const canonica = (ruta) => ruta.normalize("NFC").toLowerCase().split("/").filter((p) => p && p !== ".").join("/");

/** Does this household path (`data/…`, with `/`) stay on its own Mac? Pure; the same on export and import. */
export function excluida(ruta) {
  const r = canonica(ruta);
  if (esRetenido(r) || r === REGISTRO_DE_IMPORTACION || HISTORIA.test(r)) return true;
  const partes = r.split("/");
  if (partes.some((p) => SEGMENTO_TEMPORAL.test(p))) return true;
  return ARCHIVO_DE_RUIDO.test(partes.at(-1) ?? "");
}

/** Is this path the ledger? By volume identity, not by string. */
export const esLibro = (ruta) => canonica(ruta) === LIBRO;

/**
 * Reads a file only if the descriptor actually opened is a plain file: the open itself refuses a link (O_NOFOLLOW) and
 * does not block on a pipe (O_NONBLOCK), and the type and size are read from that descriptor, not from the name. A file
 * over `limite` bytes is refused before it is read.
 */
export function leerRegular(ruta, limite = MAXIMO_ARCHIVO, base = null) {
  if (base) exigirRutaReal(ruta, base);
  let fd;
  try { fd = openSync(ruta, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (e) {
    if (e.code === "ELOOP") throw falloDatos("datos-enlace", "Hay un enlace simbólico donde debía haber un archivo: no lo sigo. No se cambió nada.");
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw falloDatos("datos-archivo-especial", "Hay algo que no es un archivo común donde debía haber uno. No se cambió nada.");
    if (st.size > limite) throw falloDatos("datos-demasiado-grande", "Un archivo es demasiado grande para tratarlo con seguridad. No se cambió nada.");
    // One buffer of the size the descriptor reports; the cap holds while reading: a file that grows after the size check is
    // refused by one more byte, never loaded whole.
    const demasiado = () => falloDatos("datos-demasiado-grande", "Un archivo es demasiado grande para tratarlo con seguridad. No se cambió nada.");
    const bytes = Buffer.allocUnsafe(st.size);
    let total = 0;
    for (let n; total < st.size && (n = readSync(fd, bytes, total, st.size - total, null)) > 0;) total += n;
    if (readSync(fd, Buffer.alloc(1), 0, 1, null) > 0) throw demasiado();
    return total === st.size ? bytes : bytes.subarray(0, total);
  } finally { closeSync(fd); }
}

/** With a `base` (already resolved), every folder between it and the file must be a real one: O_NOFOLLOW only covers the last name. */
export function exigirRutaReal(ruta, base) {
  let real;
  try { real = realpathSync(dirname(ruta)); } catch { throw falloDatos("datos-enlace", "Hay un enlace simbólico o una carpeta que falta en la ruta de un archivo. No se cambió nada."); }
  if (real !== dirname(ruta) || !(real === base || real.startsWith(base + sep))) throw falloDatos("datos-enlace", "Hay un enlace simbólico en la ruta de un archivo: no lo sigo. No se cambió nada.");
}

// What sqlite would read beside the ledger: its write-ahead log, and the rollback journal of a write that never finished.
// The shared-memory index (`-shm`) is not copied: sqlite rebuilds it from the log.
const LADOS_DEL_LIBRO = ["", "-wal", "-journal"];
const CAMBIO_DEL_LIBRO = () => falloDatos("datos-cambio-en-curso", "Tu libro cambió mientras se exportaba: repite el export.");

/** Copies what a descriptor reads, from its start, into a new file; more bytes than `tamano` means the file grew meanwhile. */
function copiarDescriptor(fd, destino, tamano) {
  const salida = openSync(destino, "wx", 0o600);
  try {
    const trozo = Buffer.alloc(1 << 20);
    let leidos = 0, n;
    while ((n = readSync(fd, trozo, 0, trozo.length, leidos)) > 0) {
      leidos += n;
      if (leidos > tamano) throw CAMBIO_DEL_LIBRO();
      let escritos = 0;
      while (escritos < n) escritos += writeSync(salida, trozo, escritos, n - escritos);
    }
    if (leidos !== tamano) throw CAMBIO_DEL_LIBRO();
  } finally { closeSync(salida); }
}

/**
 * Copies the live ledger, with its write-ahead log or rollback journal when there is one, into `carpeta` (a folder of
 * finco's own) reading ONLY through descriptors opened without following links: sqlite then opens the copy, never the live
 * ledger by name, so a name swapped meanwhile cannot put another file in the export. Each descriptor must be the file its
 * name holds under real folders, before and after the copy, and none may change while it is copied (size, modification and
 * change times in nanoseconds); a sidecar that appears or goes meanwhile counts as a change. Returns `{ruta, dev, ino, fecha}`:
 * the copy, the live ledger's identity and the time of its last change (the later of the ledger and its log).
 * `alPaso(paso)` exists for tests: `abierto` once every descriptor is open, `copiado` once every copy is written.
 *
 * The process must hold no sqlite connection to the live ledger: closing a descriptor drops every POSIX lock this process
 * holds on that file, sqlite's own included.
 */
export function copiarLibroFijo(ruta, base, carpeta, { alPaso = () => {} } = {}) {
  exigirRutaReal(ruta, base);
  const piezas = [];
  try {
    for (const lado of LADOS_DEL_LIBRO) {
      let fd = null;
      try { fd = openSync(ruta + lado, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
      catch (e) {
        if (e.code === "ELOOP") throw falloDatos("datos-enlace", "Hay un enlace simbólico donde debía haber un archivo: no lo sigo. No se cambió nada.");
        if (e.code !== "ENOENT") throw e;
        if (lado === "") throw CAMBIO_DEL_LIBRO();
      }
      const st = fd === null ? null : fstatSync(fd, { bigint: true });
      piezas.push({ lado, fd, st });
      if (st && !st.isFile()) throw falloDatos("datos-archivo-especial", "Hay algo que no es un archivo común donde debía haber uno. No se cambió nada.");
      if (st && st.size > BigInt(MAXIMO_ARCHIVO)) throw falloDatos("datos-demasiado-grande", "Tu libro es demasiado grande para exportarlo con seguridad en un .zip.");
    }
    const mismos = () => {
      exigirRutaReal(ruta, base);
      for (const { lado, fd, st } of piezas) {
        const ahora = lstatSync(ruta + lado, { bigint: true, throwIfNoEntry: false }) ?? null;
        if (!st) { if (ahora) throw CAMBIO_DEL_LIBRO(); continue; }
        const leido = fstatSync(fd, { bigint: true });
        if (!ahora?.isFile() || ahora.ino !== st.ino || ahora.dev !== st.dev) throw CAMBIO_DEL_LIBRO();
        if (leido.size !== st.size || leido.mtimeNs !== st.mtimeNs || leido.ctimeNs !== st.ctimeNs) throw CAMBIO_DEL_LIBRO();
      }
    };
    mismos();
    alPaso("abierto");
    const copia = join(carpeta, "ledger.sqlite");
    for (const { lado, fd, st } of piezas) if (fd !== null) copiarDescriptor(fd, copia + lado, Number(st.size));
    alPaso("copiado");
    mismos();
    const [libro, log] = piezas;
    const ultimo = log.st && log.st.mtimeMs > libro.st.mtimeMs ? log.st.mtimeMs : libro.st.mtimeMs;
    return { ruta: copia, dev: libro.st.dev, ino: libro.st.ino, fecha: new Date(Number(ultimo)) };
  } finally {
    for (const { fd } of piezas) if (fd !== null) closeSync(fd);
  }
}

/** What would travel must fit the importer's bounds: each size under the per-file limit and their sum under the total. */
export function exigirTamanos(tamanos) {
  let total = 0;
  for (const t of tamanos) {
    total += t;
    if (t > MAXIMO_ARCHIVO || total > MAXIMO_TOTAL) throw falloDatos("datos-demasiado-grande", "Tus datos son demasiado grandes para exportarlos con seguridad en un .zip.");
  }
}

/**
 * Every name the export would write must come back the same through the importer's rules: no control characters,
 * backslashes or `.`/`..` components, and no two names that are one file on the volume.
 */
export function exigirNombresDeVuelta(rutas) {
  const vistos = new Set();
  for (const r of rutas) {
    if (/[\0\\\x01-\x1f]/.test(r) || r.includes("\uFFFD") || r.split("/").some((p) => p === "." || p === ".." || p === "")) throw falloDatos("datos-nombre-no-exportable", "Hay un archivo con un nombre que finco no podría importar de vuelta. No exporto nada.");
    const c = canonica(r);
    if (vistos.has(c)) throw falloDatos("datos-nombre-no-exportable", "Hay dos archivos cuyos nombres son el mismo en esta Mac. No exporto nada.");
    vistos.add(c);
  }
}

/** data/, config/ and output/ must be real folders: a link there would send the export or the swap somewhere else. */
export function exigirCarpetasReales(raiz) {
  for (const n of CARPETAS_DEL_HOGAR) {
    let st;
    try { st = lstatSync(join(raiz, n)); } catch { continue; }
    if (st.isSymbolicLink()) throw falloDatos("datos-enlace", `${n} es un enlace simbólico: no lo sigo. No se cambió nada.`);
    if (!st.isDirectory()) throw falloDatos("datos-archivo-especial", `${n} no es una carpeta. No se cambió nada.`);
  }
}

/** The SHA-256 of some bytes, in hexadecimal. */
export function huellaDeArchivo(bytes) { return createHash("sha256").update(bytes).digest("hex"); }

/** What each household file weighs, without opening it: `Map(path → bytes)`; what is excluded does not enter. */
export function listarHogar(raiz, inventario) {
  const todo = new Map();
  for (const n of CARPETAS_DEL_HOGAR) {
    if (!existsSync(join(raiz, n))) continue;
    for (const [r, v] of inventario(join(raiz, n), undefined, (rel) => excluida(`${n}/${rel}`))) todo.set(`${n}/${r}`.split(sep).join("/"), v);
  }
  return todo;
}

/** The ledger's summary WITHOUT contents: how many rows each table has. It lets «iguales» be said without reading an amount. */
export function conteosDelLibro(db) {
  const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  return Object.fromEntries(tablas.map((t) => [t.name, db.prepare(`SELECT COUNT(*) AS n FROM "${t.name.replaceAll('"', '""')}"`).get().n]));
}

/**
 * A digest of every row of every table, order independent (each row hashed, the hashes summed per table). It reads
 * values in this process only and never prints one: it tells «the same ledger» from «a row changed» when counts match.
 */
export function huellaDelLibro(db) {
  const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const total = createHash("sha256");
  for (const t of tablas) {
    let suma = 0n, filas = 0;
    for (const f of db.prepare(`SELECT * FROM "${t.name.replaceAll('"', '""')}"`).iterate()) {
      const h = createHash("sha256");
      for (const v of Object.values(f)) h.update(v instanceof Uint8Array ? v : `${typeof v}:${String(v)}`).update("\0");
      suma = (suma + BigInt(`0x${h.digest("hex").slice(0, 16)}`)) % (1n << 64n); filas++;
    }
    total.update(`${t.name}\0${filas}\0${suma}\0`);
  }
  return total.digest("hex");
}

/** The migrations applied to an open ledger: `{n, ultima}` (`ultima` is the last one's name, e.g. `0053_…sql`). */
export function migracionesDelLibro(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='_migraciones'").get()) return { n: 0, ultima: null, nombres: [] };
  const nombres = db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all().map((r) => r.nombre);
  return { n: nombres.length, ultima: nombres.at(-1) ?? null, nombres };
}

/** The migrations this code ships, by name. */
export const migracionesDelCodigo = () => readdirSync(MIGRACIONES_DEL_CODIGO).filter((f) => f.endsWith(".sql")).sort();

/**
 * Opens a COPY of the ledger (in a folder of this tree or the temp folder) to judge it. `exigirLibroDelArbol` goes
 * first: another folder's ledger is never opened from here, only its copy inside the tree.
 */
export function abrirCopiaDeLibro(ruta, opciones = {}) {
  exigirLibroDelArbol(ruta, "datos-libro");
  return new DatabaseSync(ruta, opciones);
}

/** `integrity_check` and `foreign_key_check`: `true` if the ledger is healthy. */
export function libroSano(db) {
  if (db.prepare("PRAGMA integrity_check").all().some((r) => r.integrity_check !== "ok")) return false;
  return db.prepare("PRAGMA foreign_key_check").all().length === 0;
}

/** The finco version the folder's record states, or `null`: code with no tag or record does not invent one. */
export function versionDeFinco(raiz) {
  try {
    const e = leerEstadoVersion(join(raiz, "data"));
    return e?.actual?.version ?? null;
  } catch { return null; }
}

// ── Does the folder sync? ─────────────────────────────────────────────────────────────────────
const SERVICIOS = [
  [/^GoogleDrive/i, "Google Drive"], [/^Dropbox/i, "Dropbox"], [/^OneDrive/i, "OneDrive"], [/^Box/i, "Box"],
  [/^iCloud/i, "iCloud Drive"], [/^SynologyDrive/i, "Synology Drive"], [/^pCloud/i, "pCloud"],
];

function iCloudDeEscritorioYDocumentos() {
  try { return execFileSync("defaults", ["read", "com.apple.finder", "FXICloudDriveDesktop"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim() === "1"; }
  // `defaults` exits 1 when the key does not exist (iCloud for Desktop is off); anything else (a timeout, no binary) is «could not check».
  catch (e) {
    if (e.status === 1) return false;
    throw falloDatos("datos-sin-comprobar", "No pude comprobar si esa carpeta se sincroniza con la nube. No guardo el .zip.");
  }
}

/**
 * Does the folder the .zip will go to sync with a cloud service? Returns the service name or `null`. The .zip is in
 * the clear, so whoever saves it there uploads it without noticing. `casa` and `iCloudEscritorio` exist for tests;
 * the list of services is not complete: what is not recognised is not warned about. A check that cannot be made throws.
 */
export function carpetaSincronizada(destino, { casa = homedir(), iCloudEscritorio = iCloudDeEscritorioYDocumentos } = {}) {
  let carpeta;
  try { carpeta = realpathSync(dirname(destino)); }
  catch { throw falloDatos("datos-sin-comprobar", "No pude comprobar dónde se guardaría el .zip. No lo guardo."); }
  let hogar = casa;
  try { hogar = realpathSync(casa); } catch { /* sin resolver */ }
  const bajo = (base) => carpeta === base || carpeta.startsWith(`${base}/`);
  if (bajo(join(hogar, "Library", "Mobile Documents"))) return "iCloud Drive";
  const nube = join(hogar, "Library", "CloudStorage");
  if (bajo(nube)) {
    const nombre = carpeta.slice(nube.length + 1).split("/")[0];
    return SERVICIOS.find(([re]) => re.test(nombre))?.[1] ?? "un servicio en la nube";
  }
  for (const [re, nombre] of SERVICIOS) {
    const primera = carpeta.startsWith(`${hogar}/`) ? carpeta.slice(hogar.length + 1).split("/")[0] : null;
    if (primera && re.test(primera)) return nombre;
  }
  if ((bajo(join(hogar, "Desktop")) || bajo(join(hogar, "Documents"))) && iCloudEscritorio()) return "iCloud Drive (Escritorio y Documentos)";
  return null;
}

/**
 * The learned `perfiles.json`: this folder's copy travels only if it differs from the app's. The app's is the installed
 * package's (`FC_PAQUETE`) or, in a development folder, the last commit's. If it cannot be known, the copy travels:
 * a small extra file, no lost rule.
 */
export function perfilesAprendidos(raiz, { paquete = process.env.FC_PAQUETE ?? null } = {}) {
  const ruta = join(raiz, "perfiles.json");
  if (!existsSync(ruta)) return null;
  const propios = leerRegular(ruta);
  let de = null;
  try {
    de = paquete
      ? readFileSync(join(paquete, "Contents", "Resources", "codigo", "perfiles.json"))
      : execFileSync("git", ["show", "HEAD:perfiles.json"], { cwd: raiz, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, timeout: 20000 });
  } catch { de = null; }
  return de && huellaDeArchivo(de) === huellaDeArchivo(propios) ? null : propios;
}
