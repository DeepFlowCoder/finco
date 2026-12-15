// What «Tus datos» moves: the household's data/, config/ and output/, minus what belongs to ONE machine
// or ONE moment. Shared by the export (datos-exportar.mjs) and the importer (datos-importar.mjs) so that
// both sides agree on what travels. This lib never prints a file name or a value: the names in a
// household are private (carpeta-de-uso.mjs `inventario`).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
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

// Sessions and pairing, the advisor key, restore points and the installed-version record belong to this
// installation: a pairing or a key copied to another Mac would be a credential copied. Lock files,
// logs and temporaries are noise, and the ledger's sidecars would contradict the ledger copy that
// travels (the export writes the ledger with sqlite's own backup, journal mode DELETE).
const SEGMENTO_TEMPORAL = /^\.(finco-|parcial-|sqlite-escritura-probe)/;
const ARCHIVO_DE_RUIDO = /(\.(lock|candado|log|tmp)|\.sqlite-(journal|wal|shm))$|^\.DS_Store$/;

/** ¿Esta ruta del hogar (`data/…`, con `/`) se queda en su Mac? Pura; vale igual al exportar y al importar. */
export function excluida(ruta) {
  const partes = ruta.split("/").filter(Boolean);
  const r = partes.join("/");
  if (r === "data/tablero" || r.startsWith("data/tablero/")) return true;
  if (r === "data/asesor/clave" || r.startsWith("data/asesor/clave/")) return true;
  if (r === "data/restauracion" || r.startsWith("data/restauracion/")) return true;
  if (r === "data/version-instalada.json" || r === REGISTRO_DE_IMPORTACION) return true;
  if (partes.some((p) => SEGMENTO_TEMPORAL.test(p))) return true;
  const nombre = partes.at(-1) ?? "";
  return ARCHIVO_DE_RUIDO.test(nombre) || (partes[0] === "data" && /^bitacora[^/]*\.jsonl$/.test(nombre));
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
  const propios = readFileSync(ruta);
  let de = null;
  try {
    de = paquete
      ? readFileSync(join(paquete, "Contents", "Resources", "codigo", "perfiles.json"))
      : execFileSync("git", ["show", "HEAD:perfiles.json"], { cwd: raiz, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024, timeout: 20000 });
  } catch { de = null; }
  return de && huellaDeArchivo(de) === huellaDeArchivo(propios) ? null : propios;
}
