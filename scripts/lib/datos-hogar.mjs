// What «Tus datos» moves: the household's data/, config/ and output/, minus what belongs to ONE machine
// or ONE moment. Shared by the export (datos-exportar.mjs) and the importer (datos-importar.mjs) so that
// both sides agree on what travels. This lib never prints a file name or a value: the names in a
// household are private (carpeta-de-uso.mjs `inventario`).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { leerEstadoVersion } from "./instalar-version.mjs";

export const CARPETAS_DEL_HOGAR = Object.freeze(["data", "config", "output"]);
export const LIBRO = "data/base_datos/ledger.sqlite";
export const MANIFIESTO = "finco-datos.json";
export const FORMATO = 1;
export const REGISTRO_DE_IMPORTACION = "data/ultima-importacion.json";
export const CARPETA_DE_ANTES = "antes-de-importar";

export const falloDatos = (codigo, texto) => Object.assign(new Error(texto), { codigo });

// Phone access (data/hogar, plus the legacy data/tablero), the advisor key, restore points and the
// installed-version record belong to this installation: a pairing or a key copied to another Mac would be a
// credential copied. The local history (advisor log, write-invocation log) never travels either, but it is not
// deleted when data arrives: `seQuedaAqui` says what an import carries over from the home it replaces. Lock files,
// other logs and temporaries are noise, and the ledger's sidecars would contradict the ledger copy that travels
// (the export writes the ledger with sqlite's own `backup`, journal mode DELETE).
const SEGMENTO_TEMPORAL = /^\.(finco-|parcial-|sqlite-escritura-probe)/;
// `.tmp-<pid>` is what the private-file writer leaves (acciones/json-privado.mjs); `.tmp` alone is older writers.
const ARCHIVO_DE_RUIDO = /(\.(lock|candado|log|tmp)|\.tmp-\d+|\.sqlite-(journal|wal|shm))$|^\.ds_store$/;
const HISTORIA = /^data\/(?:.*\/)?(?:bitacora[^/]*\.jsonl|invocaciones-escritura[^/]*\.log)$/;
const DE_ESTA_INSTALACION = ["data/hogar", "data/tablero", "data/asesor/clave", "data/restauracion"];

/**
 * The identity a path has on the Mac's volume: Unicode-normalised (NFC) and case-folded, per segment. Two names that
 * differ only that way are the SAME file there, so the exclusion list, duplicate detection and the ledger's identity
 * all judge this form, never the raw string.
 */
export const canonica = (ruta) => ruta.normalize("NFC").toLowerCase().split("/").filter(Boolean).join("/");

const bajo = (r, base) => r === base || r.startsWith(`${base}/`);

/** ¿Esta ruta del hogar (`data/…`, con `/`) se queda en su Mac? Pura; vale igual al exportar y al importar. */
export function excluida(ruta) {
  const r = canonica(ruta);
  if (DE_ESTA_INSTALACION.some((e) => bajo(r, e)) || r === "data/version-instalada.json" || r === REGISTRO_DE_IMPORTACION || HISTORIA.test(r)) return true;
  const partes = r.split("/");
  if (partes.some((p) => SEGMENTO_TEMPORAL.test(p))) return true;
  return ARCHIVO_DE_RUIDO.test(partes.at(-1) ?? "");
}

/** What an import carries over from the home it replaces: this installation's own state and local history, never noise. */
export function seQuedaAqui(ruta) {
  const r = canonica(ruta);
  if (r === REGISTRO_DE_IMPORTACION) return false;
  return DE_ESTA_INSTALACION.some((e) => bajo(r, e)) || r === "data/version-instalada.json" || HISTORIA.test(r);
}

/** ¿Esta ruta es el libro? Por identidad de volumen, no por cadena. */
export const esLibro = (ruta) => canonica(ruta) === LIBRO;

/** Reads a file only if it is a plain file on disk itself: a link or a special file (a pipe would block the read) is refused unread. */
export function leerRegular(ruta) {
  const st = lstatSync(ruta);
  if (st.isSymbolicLink()) throw falloDatos("datos-enlace", "Hay un enlace simbólico donde debía haber un archivo: no lo sigo. No se cambió nada.");
  if (!st.isFile()) throw falloDatos("datos-archivo-especial", "Hay algo que no es un archivo común donde debía haber uno. No se cambió nada.");
  return readFileSync(ruta);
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

/** La huella SHA-256 de unos bytes, en hexadecimal. */
export function huellaDeArchivo(bytes) { return createHash("sha256").update(bytes).digest("hex"); }

/** Lo que cada archivo del hogar pesa, sin abrirlo: `Map(ruta → bytes)`; lo excluido no entra. */
export function listarHogar(raiz, inventario) {
  const todo = new Map();
  for (const n of CARPETAS_DEL_HOGAR) {
    if (!existsSync(join(raiz, n))) continue;
    for (const [r, v] of inventario(join(raiz, n), undefined, (rel) => excluida(`${n}/${rel}`))) todo.set(`${n}/${r}`.split("\\").join("/"), v);
  }
  return todo;
}

/** El resumen del libro SIN contenidos: cuántas filas tiene cada tabla. Sirve para decir «iguales» sin leer un monto. */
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

/** Las migraciones aplicadas de un libro abierto: `{n, ultima}` (`ultima` es el nombre de la última, p. ej. `0053_…sql`). */
export function migracionesDelLibro(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='_migraciones'").get()) return { n: 0, ultima: null, nombres: [] };
  const nombres = db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all().map((r) => r.nombre);
  return { n: nombres.length, ultima: nombres.at(-1) ?? null, nombres };
}

/** Las migraciones que trae este código, por nombre. */
export const migracionesDelCodigo = () => readdirSync(MIGRACIONES_DEL_CODIGO).filter((f) => f.endsWith(".sql")).sort();

/**
 * Abre una COPIA del libro (en una carpeta de este árbol o del temporal) para juzgarla. `exigirLibroDelArbol`
 * va primero: el libro de otra carpeta jamás se abre desde aquí, sólo su copia dentro del árbol.
 */
export function abrirCopiaDeLibro(ruta, opciones = {}) {
  exigirLibroDelArbol(ruta, "datos-libro");
  return new DatabaseSync(ruta, opciones);
}

/** `integrity_check` y `foreign_key_check`: `true` si el libro está sano. */
export function libroSano(db) {
  if (db.prepare("PRAGMA integrity_check").all().some((r) => r.integrity_check !== "ok")) return false;
  return db.prepare("PRAGMA foreign_key_check").all().length === 0;
}

/** La versión de finco que dice el registro de la carpeta, o `null`: un código sin etiqueta o sin registro no inventa una. */
export function versionDeFinco(raiz) {
  try {
    const e = leerEstadoVersion(join(raiz, "data"));
    return e?.actual?.version ?? null;
  } catch { return null; }
}

// ── ¿La carpeta se sincroniza? ─────────────────────────────────────────────────────────────────────
const SERVICIOS = [
  [/^GoogleDrive/i, "Google Drive"], [/^Dropbox/i, "Dropbox"], [/^OneDrive/i, "OneDrive"], [/^Box/i, "Box"],
  [/^iCloud/i, "iCloud Drive"], [/^SynologyDrive/i, "Synology Drive"], [/^pCloud/i, "pCloud"],
];

function iCloudDeEscritorioYDocumentos() {
  try { return execFileSync("defaults", ["read", "com.apple.finder", "FXICloudDriveDesktop"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim() === "1"; }
  catch { return false; }
}

/**
 * ¿La carpeta donde irá el .zip se sincroniza con un servicio en la nube? Devuelve el nombre del servicio o `null`.
 * El .zip va en claro, así que quien lo guarda ahí lo sube sin darse cuenta. `casa` y `iCloudEscritorio` existen
 * para las pruebas; no hay una lista completa de servicios: lo que no se reconoce, no se avisa.
 */
export function carpetaSincronizada(destino, { casa = homedir(), iCloudEscritorio = iCloudDeEscritorioYDocumentos } = {}) {
  let carpeta;
  try { carpeta = realpathSync(dirname(destino)); } catch { carpeta = dirname(destino); }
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
 * `perfiles.json` aprendido: la copia de esta carpeta sólo viaja si difiere de la de la app. La de la app es la del
 * paquete instalado (`FC_PAQUETE`) o, en una carpeta de desarrollo, la del último commit. Si no se puede saber cuál es,
 * viaja: sobra un archivo pequeño, no se pierde una regla.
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
