// @ts-check
// permisos-hogar — the ONE rule for the modes of everything that holds household data (FINC-50, permisos-y-disco).
//
// Every folder under the household root is 0700 and every file 0600: the household's money must not be readable by
// another account on the Mac, whatever umask the launching shell had. `mkdir`/`open` can only REMOVE bits from the
// `mode` they are given (the umask), and a file that already exists keeps the mode it had, so creating with the right
// mode is not enough: this module also chmods what it created and tightens what an older version created wider.
import { chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { CARPETAS_DEL_HOGAR, ARCHIVO_PUNTERO, DIR_GENERACIONES, exigirFueraDeHogarCerrado } from "./hogar-unidad.mjs";
import { barrerTemporalesOcr } from "./ocr-temporal.mjs";

export const MODO_CARPETA = 0o700;
export const MODO_ARCHIVO = 0o600;

/** Bits that give anything to the group or to others. */
const BITS_DE_OTROS = 0o077;

/**
 * Creates `ruta` and every missing ancestor as 0700, whatever the umask. An ancestor that already exists is not
 * touched: it may be a folder this module does not own (the user's home, a temporary folder).
 * @param {string} ruta
 */
export function crearCarpetaPrivada(ruta) {
  const destino = resolve(ruta);
  exigirFueraDeHogarCerrado(destino);
  const faltan = [];
  for (let d = destino; !existsSync(d); d = dirname(d)) faltan.push(d);
  if (!faltan.length) return;
  mkdirSync(destino, { recursive: true, mode: MODO_CARPETA });
  for (const d of faltan) chmodSync(d, MODO_CARPETA);
}

/**
 * Makes sure the file exists at 0600 BEFORE anything is written to it, so there is no moment with a wider mode.
 * Used for files another library will fill (the SQLite ledger).
 * @param {string} ruta
 */
export function reservarArchivoPrivado(ruta) {
  exigirFueraDeHogarCerrado(ruta);
  if (!existsSync(ruta)) closeSync(openSync(ruta, "a", MODO_ARCHIVO));
  apretarArchivo(ruta);
}

/**
 * Writes `datos` to `ruta` as a 0600 file (creating its folder as 0700), also when the file already existed wider.
 * @param {string} ruta
 * @param {string | Uint8Array} datos
 */
export function escribirArchivoPrivado(ruta, datos) {
  exigirFueraDeHogarCerrado(ruta);
  crearCarpetaPrivada(dirname(ruta));
  writeFileSync(ruta, datos, { mode: MODO_ARCHIVO });
  chmodSync(ruta, MODO_ARCHIVO);
}

/**
 * Takes the group and others bits off one file. Returns true when it had to. A symbolic link is never followed.
 * @param {string} ruta
 */
function apretarArchivo(ruta) {
  const st = lstatSync(ruta, { throwIfNoEntry: false });
  if (!st || !st.isFile() || (st.mode & 0o777) === MODO_ARCHIVO) return false;
  chmodSync(ruta, MODO_ARCHIVO);
  return true;
}

/**
 * Where household data lives under the installation `raiz`: the legacy folders, the generations of a household unit and
 * the pointer file. The installation's own code folders are not household data and are never walked.
 * @param {string} raiz
 */
function sitiosDelHogar(raiz) {
  const base = resolve(raiz);
  return [...CARPETAS_DEL_HOGAR, DIR_GENERACIONES].map((n) => join(base, n)).concat(join(base, ARCHIVO_PUNTERO));
}

/**
 * @param {string} ruta
 * @param {(ruta: string, esCarpeta: boolean, modo: number) => void} alEncontrar
 */
function recorrer(ruta, alEncontrar) {
  const st = lstatSync(ruta, { throwIfNoEntry: false });
  if (!st || st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    alEncontrar(ruta, true, st.mode & 0o777);
    for (const e of readdirSync(ruta)) recorrer(join(ruta, e), alEncontrar);
  } else if (st.isFile()) alEncontrar(ruta, false, st.mode & 0o777);
}

/**
 * Everything under the household that is wider than the rule. Read-only; paths are relative to `raiz`.
 * @param {string} raiz
 * @returns {{ruta: string, esCarpeta: boolean, modo: number}[]}
 */
export function modosMasAnchos(raiz) {
  const base = resolve(raiz);
  /** @type {{ruta: string, esCarpeta: boolean, modo: number}[]} */
  const anchos = [];
  for (const sitio of sitiosDelHogar(base)) {
    recorrer(sitio, (ruta, esCarpeta, modo) => {
      if (modo & BITS_DE_OTROS) anchos.push({ ruta: relative(base, ruta).split(sep).join("/"), esCarpeta, modo });
    });
  }
  return anchos;
}

/**
 * Tightens what an older version (or a shell with a loose umask) left wider than the rule: folders to 0700, files to
 * 0600. A mode that is not wider (0400, 0500) is left alone, as the owner chose it. Returns how many entries changed.
 * @param {string} raiz
 */
function apretarHogar(raiz) {
  const base = resolve(raiz);
  let cambiados = 0;
  for (const sitio of sitiosDelHogar(base)) {
    recorrer(sitio, (ruta, esCarpeta, modo) => {
      if (!(modo & BITS_DE_OTROS)) return;
      chmodSync(ruta, esCarpeta ? MODO_CARPETA : MODO_ARCHIVO);
      cambiados++;
    });
  }
  return cambiados;
}

/**
 * The start-up pass of the app: tightens the household and says how many entries changed, never which ones. It also
 * sweeps the OCR page images that a read ended by SIGKILL left behind. A household
 * that cannot be read is reported and does not stop the app (the audit raises it).
 * @param {string} raiz
 * @param {{log?: (t: string) => void, error?: (t: string) => void}} [salida]
 */
export function apretarAlArrancar(raiz, { log = console.log, error = console.error } = {}) {
  // Page images that a read killed with SIGKILL left in its private temp folder (see ocr-temporal.mjs).
  barrerTemporalesOcr();
  try {
    const n = apretarHogar(raiz);
    if (n) log(`  · permisos del hogar: ${n} entradas más abiertas que 0700/0600 se cerraron`);
    return n;
  } catch (e) {
    error(`  ✗ no pude revisar los permisos del hogar — [permisos-no-revisados] ${/** @type {any} */ (e)?.code || "Error"}`);
    return 0;
  }
}
