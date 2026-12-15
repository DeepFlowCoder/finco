// The household as ONE unit: where its data/, config/ and output/ live, and how an existing install gets there.
//
// Two layouts exist and `raizHogar` tells them apart from files only:
//   legacy  <raiz>/{data,config,output}                          (no pointer)
//   unit    <raiz>/hogares/<id>/{data,config,output}             (`<raiz>/hogar-actual` names <id>)
// The pointer is replaced with ONE rename, so a later import can swap the whole household by writing a new
// generation next to the old one and flipping the pointer, instead of renaming three folders one after another.
//
// What belongs to THIS installation, not to the household, never moves: phone access, the advisor key and log,
// restore points, the installed-version record and the write-invocation log (`esRetenido`). They stay in
// `<raiz>/data/…`, so a revoked phone stays revoked whatever household is current and no copy of them can go stale.
//
// Migrating a legacy install is journaled and resumable: `hogar-migracion.json` exists from before the first move
// until after the pointer is written, and every move is a rename of one entry, so the install is at every instant
// either legacy, or interrupted with a journal that `raizHogar` finishes before anything reads it. It never
// copies, so the ledger keeps its inode (a writer holding it open keeps writing into the migrated household).
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve, sep } from "node:path";
import { liberarAlSalir, tomarCandados } from "./candado-escritura.mjs";
import { ARCHIVOS_RESTAURABLES } from "./archivos-restaurables.mjs";

export const CARPETAS_DEL_HOGAR = Object.freeze(["data", "config", "output"]);
export const ARCHIVO_PUNTERO = "hogar-actual";
export const DIARIO_DE_MIGRACION = "hogar-migracion.json";
export const DIR_GENERACIONES = "hogares";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Top-level names of `data/` that stay with the installation.
const RETENIDOS = new Set(["hogar", "tablero", "asesor", "restauracion", "version-instalada.json", "version-oferta.json"]);
const HISTORIA = /^invocaciones-escritura[^/]*\.log$/;

export const falloHogar = (codigo, texto) => Object.assign(new Error(texto), { codigo });

/** Does this household path (`data/…`, with `/`) stay in place on this installation? Pure. */
export function esRetenido(rel) {
  const [carpeta, entrada] = rel.split("/").filter((p) => p && p !== ".");
  return carpeta === "data" && entrada !== undefined && (RETENIDOS.has(entrada) || HISTORIA.test(entrada));
}

const tipo = (ruta) => { try { return lstatSync(ruta); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

function leerJson(ruta, codigo) {
  try { return JSON.parse(readFileSync(ruta, "utf8")); }
  catch { throw falloHogar(codigo, "No se puede leer el registro del hogar: no se cambió nada."); }
}

function escribirAtomico(destino, texto) {
  const tmp = `${destino}.tmp-${process.pid}`;
  const fd = openSync(tmp, "w", 0o600);
  try { writeSync(fd, texto); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(tmp, destino);
}

/** The id the pointer names, or null when there is no pointer. A pointer that is not a plain id is refused, never followed. */
export function leerPuntero(raiz) {
  const ruta = join(raiz, ARCHIVO_PUNTERO);
  const t = tipo(ruta);
  if (!t) return null;
  if (!t.isFile()) throw falloHogar("hogar-puntero-invalido", "El puntero del hogar no es un archivo común: no se cambió nada.");
  const id = readFileSync(ruta, "utf8").trim();
  if (!ID.test(id)) throw falloHogar("hogar-puntero-invalido", "El puntero del hogar no es válido: no se cambió nada.");
  return id;
}

export const dirDeGeneracion = (raiz, id) => join(raiz, DIR_GENERACIONES, id);

/**
 * Where this install's household lives: `raiz` itself when legacy, its generation when unit. An interrupted
 * migration is finished first, so a reader never sees a household half in one layout and half in the other; a pointer
 * to a generation that is missing or incomplete is refused instead of falling back to the legacy folders.
 */
export function raizHogar(raiz = process.cwd()) {
  raiz = resolve(raiz);
  if (tipo(join(raiz, DIARIO_DE_MIGRACION))) migrarHogar(raiz);
  const id = leerPuntero(raiz);
  if (id === null) return raiz;
  const dir = dirDeGeneracion(raiz, id);
  for (const c of CARPETAS_DEL_HOGAR) {
    const t = tipo(join(dir, c));
    if (!t || !t.isDirectory()) throw falloHogar("hogar-incompleto", "El hogar actual no está completo: no abro otro en su lugar.");
  }
  return dir;
}

/**
 * The path of a household file. `rel` is `data/…`, `config/…` or `output/…`. Legacy installs get `rel` back
 * unchanged (relative to the working folder, or under `raiz` when given), so nothing about them changes; a unit
 * install gets the absolute path inside its generation, except for what stays with the installation.
 */
export function rutaHogar(rel, raiz) {
  const base = raizHogar(raiz ?? process.cwd());
  const actual = resolve(raiz ?? process.cwd());
  if (esRetenido(rel) || base === actual) return raiz === undefined ? rel : join(raiz, rel);
  return join(base, rel);
}

/**
 * The `data/` folder that holds what stays with the installation, given the household's own `data/` folder: the same
 * folder in a legacy install, `<raiz>/data` for a generation's `data/`. Code that is handed ONE data folder and needs
 * both the household's files and the installation's (restore points beside the ledger) derives the second from it.
 */
export function dirRetenida(dirDatos) {
  const d = resolve(dirDatos);
  const partes = d.split(sep);
  if (partes.at(-1) === "data" && partes.at(-3) === DIR_GENERACIONES && ID.test(partes.at(-2) ?? "")) return join(dirname(dirname(dirname(d))), "data");
  return d;
}

/** The write locks a migration needs: the same files an act that writes the household takes. */
function candadosDelHogar(raiz) {
  const datos = join(raiz, "data");
  return [...ARCHIVOS_RESTAURABLES, "estados_cuenta", "restauracion", "version-instalada.json"].map((f) => join(datos, f));
}

function entradasPorMover(raiz) {
  const lista = [];
  for (const c of CARPETAS_DEL_HOGAR) {
    const t = tipo(join(raiz, c));
    if (!t) continue;
    if (t.isSymbolicLink() || !t.isDirectory()) throw falloHogar("hogar-no-migrable", `${c} no es una carpeta común: no migro el hogar.`);
    for (const e of readdirSync(join(raiz, c))) if (!esRetenido(`${c}/${e}`)) lista.push(`${c}/${e}`);
  }
  return lista;
}

/**
 * Moves a legacy install into one generation, or finishes an interrupted move. Returns whether this call changed the
 * layout. Refuses (and leaves the install as it was) when another process holds a write lock, when a folder is a link,
 * or when an entry exists both in the legacy folder and the generation, which would mix two households.
 * `alMover(rel)` is called after each entry moves; it exists so a test can interrupt the migration at a chosen point.
 */
export function migrarHogar(raiz, { alMover } = {}) {
  raiz = resolve(raiz);
  const rutaDiario = join(raiz, DIARIO_DE_MIGRACION);
  const diario = tipo(rutaDiario) ? leerJson(rutaDiario, "hogar-diario-ilegible") : null;
  const puntero = leerPuntero(raiz);

  if (puntero !== null && diario === null) return false;
  if (diario !== null && (!ID.test(diario.id ?? "") || (puntero !== null && puntero !== diario.id))) {
    throw falloHogar("hogar-diario-invalido", "El registro de la migración no coincide con el hogar actual: no se cambió nada.");
  }
  if (diario === null && !CARPETAS_DEL_HOGAR.some((c) => tipo(join(raiz, c)))) return false;

  let candado;
  try { candado = tomarCandados(candadosDelHogar(raiz), { quien: "titular", dispositivo: "mac", via: "terminal", acto: "hogar.migrar", entidad: "modelo" }); }
  catch (e) { throw e.codigo === "escritura-en-curso" ? falloHogar("hogar-escritura-en-curso", "Otro proceso está escribiendo en el hogar: espera a que termine y repite.") : e; }
  const desarmar = liberarAlSalir(candado);
  try {
    const id = diario?.id ?? randomUUID();
    const unidad = dirDeGeneracion(raiz, id);
    if (puntero === null) {
      const pendientes = entradasPorMover(raiz);
      if (diario === null) {
        escribirAtomico(rutaDiario, JSON.stringify({ formato: 1, id }) + "\n");
        mkdirSync(join(raiz, DIR_GENERACIONES), { recursive: true, mode: 0o700 });
      }
      for (const c of CARPETAS_DEL_HOGAR) mkdirSync(join(unidad, c), { recursive: true, mode: tipo(join(raiz, c))?.mode & 0o777 || 0o700 });
      for (const rel of pendientes) {
        const destino = join(unidad, rel);
        if (tipo(destino)) throw falloHogar("hogar-mezclado", "Una entrada existe en el hogar anterior y en el nuevo: no los mezclo.");
        try { renameSync(join(raiz, rel), destino); }
        catch (e) { throw e.code === "EXDEV" ? falloHogar("hogar-otro-volumen", "El hogar no se puede mover dentro de su volumen.") : e; }
        alMover?.(rel);
      }
      escribirAtomico(join(raiz, ARCHIVO_PUNTERO), id + "\n");
    }
    for (const c of ["config", "output"]) { try { rmdirSync(join(raiz, c)); } catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTEMPTY") throw e; } }
    if (tipo(rutaDiario)) unlinkSync(rutaDiario);
    return true;
  } finally { desarmar(); candado.liberar?.(); }
}

/** Is there a household at all (legacy folders or a pointer)? Used by launchers before they start anything. */
export const hayHogar = (raiz) => existsSync(join(resolve(raiz), ARCHIVO_PUNTERO)) || CARPETAS_DEL_HOGAR.some((c) => existsSync(join(resolve(raiz), c)));
