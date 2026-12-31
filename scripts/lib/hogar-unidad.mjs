// The household as ONE unit: where its data/, config/ and output/ live, and how an existing install gets there.
//
// Two layouts exist and `raizHogar` tells them apart from files only:
//   legacy  <raiz>/{data,config,output}                          (no pointer)
//   unit    <raiz>/hogares/<id>/{data,config,output}             (`<raiz>/hogar-actual` names <id>)
// The pointer is replaced with ONE rename, so a later import can swap the whole household by writing a new
// generation next to the old one and flipping the pointer, instead of renaming three folders one after another.
//
// Retained records survive a generation change. With an active volume, private retained records live beside the
// generations inside the image; version records and session fingerprints remain with the installation.
//
// Migrating a legacy install is journaled and resumable: `hogar-migracion.json` lists every entry to move and exists
// from before the first move until after the pointer is written. Every move is a rename of one entry, so the install
// is at every instant either legacy or interrupted with a journal. Readers never finish a migration: they refuse while
// a journal exists, and the launchers recover first (`recuperarHogar`) before anything creates a folder. It never
// copies, so the ledger keeps its inode.
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { claveDeRecurso, inventarioDeCandados, liberarAlSalir, recursoDelHogar, retirarCandadoHuerfano, tomarCandados } from "./candado-escritura.mjs";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { ARCHIVOS_RESTAURABLES } from "./archivos-restaurables.mjs";
import { esRetenido, encryptedEntry } from "./hogar-retenido.mjs";
import { CARPETA_RETENIDA, dirRetenidaDeInstalacion, imagenEnPunto, volumenActivo } from "./volumen-estado.mjs";

export { esRetenido };
export const CARPETAS_DEL_HOGAR = Object.freeze(["data", "config", "output"]);
export const ARCHIVO_PUNTERO = "hogar-actual";
export const DIARIO_DE_MIGRACION = "hogar-migracion.json";
export const DIR_GENERACIONES = "hogares";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ENTRADA = /^(data|config|output)\/[^/]+$/;
const ACTO = "hogar.migrar";

export const falloHogar = (codigo, texto) => Object.assign(new Error(texto), { codigo });

const tipo = (ruta) => { try { return lstatSync(ruta); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

function leerJson(ruta, codigo) {
  try { return JSON.parse(readFileSync(ruta, "utf8")); }
  catch { throw falloHogar(codigo, "No se puede leer el registro del hogar: no se cambió nada."); }
}

/** Makes a rename or a create inside `dir` survive a power cut: the file's own fsync does not order its directory entry. */
function fsyncDir(dir) {
  const fd = openSync(dir, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

// The temporary is exclusive (`wx`): a link planted at a predictable name is refused, never followed.
function escribirAtomico(destino, texto, renombrar = renameSync) {
  const tmp = `${destino}.tmp-${randomUUID()}`; // matched by .gitignore: it holds real entry names
  const fd = openSync(tmp, "wx", 0o600);
  try { writeSync(fd, texto); fsyncSync(fd); } finally { closeSync(fd); }
  renombrar(tmp, destino);
  fsyncDir(dirname(destino));
}

/** Makes `id` (a generation that already holds the three folders) the household: ONE rename of the pointer, the same one an import undoes. */
export function cambiarPuntero(raiz, id, renombrar = renameSync) {
  if (!ID.test(id)) throw falloHogar("hogar-puntero-invalido", "El puntero del hogar no es válido: no se cambió nada.");
  escribirAtomico(join(raiz, ARCHIVO_PUNTERO), id + "\n", renombrar);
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

const MENSAJE_CERRADO = "El hogar está cerrado: no escribo nada hasta que se abra.";

/**
 * True when the pointer names a household whose folder is missing or is an empty mount point: the volume that holds
 * it is not mounted. Never throws and never creates anything, so a job can ask before it touches a path. An
 * unreadable or odd layout is not "closed" (it stays the refusal `raizHogar` gives): only the one state that a
 * mount point left empty produces is named. An empty mount point is the ONLY empty household folder that counts:
 * a write there lands in clear and is later hidden under the mounted volume.
 */
export function hogarCerrado(raiz = process.cwd()) {
  raiz = resolve(raiz);
  try {
    if (tipo(join(raiz, DIARIO_DE_MIGRACION))) return false;
    // With the encrypted volume active, an unmounted mount point IS the closed household, whatever the pointer says.
    if (volumenActivo(raiz) && imagenEnPunto(raiz) !== "propia") return true;
    const id = leerPuntero(raiz);
    if (id === null) return false;
    const t = tipo(dirDeGeneracion(raiz, id));
    if (!t) return true;
    return t.isDirectory() && !t.isSymbolicLink() && readdirSync(dirDeGeneracion(raiz, id)).length === 0;
  } catch { return false; }
}

/**
 * Refuses, creating nothing, a path inside the generation a closed household's pointer names. Called by the helpers
 * that create household folders and files (`permisos-hogar.mjs`), so even a caller that skipped `raizHogar` cannot
 * leave a clear-text copy under the mount point. A generation the pointer does not name (one being built) passes.
 */
export function exigirFueraDeHogarCerrado(ruta) {
  const partes = resolve(ruta).split(sep);
  // Anything under the mount point of an active but unmounted volume would land in clear and be hidden by the mount:
  // a new generation, a journal recovery and the retained folder alike, not only the household the pointer names.
  for (let k = 0; k < partes.length; k++) {
    if (partes[k] !== DIR_GENERACIONES) continue;
    const raizVolumen = partes.slice(0, k).join(sep) || sep;
    let cerrado = false;
    try { cerrado = volumenActivo(raizVolumen) && imagenEnPunto(raizVolumen) !== "propia"; } catch { cerrado = true; }
    if (cerrado) throw falloHogar("hogar-cerrado", MENSAJE_CERRADO);
  }
  const i = partes.findIndex((p, k) => p === DIR_GENERACIONES && ID.test(partes[k + 1] ?? ""));
  if (i < 0) return;
  const raiz = partes.slice(0, i).join(sep) || sep;
  let id = null;
  try { id = leerPuntero(raiz); } catch { return; }
  if (id === partes[i + 1] && hogarCerrado(raiz)) throw falloHogar("hogar-cerrado", MENSAJE_CERRADO);
}

/**
 * An install outside the tree that runs this code (or the system temp) is never moved, whatever folder or variable named it.
 * Only the acts that move or retire things ask; reading a household elsewhere (the copy tools do) is not an act on it.
 */
function exigirRaizPermitida(raiz) {
  // The root itself is judged, not where its ledger would land: `data/` may be a link that leads elsewhere.
  try { exigirLibroDelArbol(join(raiz, ARCHIVO_PUNTERO), "el hogar"); }
  catch (e) { throw falloHogar("hogar-fuera-del-arbol", "La instalación no está bajo el árbol que corre este código: no la abro."); }
}

/** A folder on the way to the household must be a real folder inside `raiz`: a link there would send the move elsewhere. */
function exigirCarpetaReal(dir, raiz) {
  const t = tipo(dir);
  if (!t) return false;
  if (t.isSymbolicLink() || !t.isDirectory() || !realpathSync(dir).startsWith(realpathSync(raiz) + sep)) {
    throw falloHogar("hogar-no-migrable", "Una carpeta del hogar es un enlace o está fuera de la instalación: no migro el hogar.");
  }
  return true;
}

/**
 * Where this install's household lives: `raiz` itself when legacy, its generation when unit. A reader never finishes a
 * migration (that would write to disk just by importing a module): while a journal exists it refuses, and the
 * launchers run `recuperarHogar` first. A pointer to a generation that is missing or incomplete is refused instead
 * of falling back to the legacy folders.
 */
export function raizHogar(raiz = process.cwd()) {
  raiz = resolve(raiz);
  if (tipo(join(raiz, DIARIO_DE_MIGRACION))) throw falloHogar("hogar-migracion-pendiente", "Una migración del hogar quedó a medias: ábrela con sh ops/hogar-unidad.sh recuperar.");
  const activo = volumenActivo(raiz);
  if (activo && imagenEnPunto(raiz) !== "propia") throw falloHogar("hogar-cerrado", MENSAJE_CERRADO);
  const id = leerPuntero(raiz);
  // With the volume active the household is in it: no pointer is a missing household, not the clear folders next to the volume.
  if (id === null && activo) throw falloHogar("hogar-incompleto", "El hogar cifrado está abierto pero no dice dónde está el hogar: no abro otro en su lugar.");
  if (id === null) return raiz;
  const dir = dirDeGeneracion(raiz, id);
  exigirCarpetaReal(join(raiz, DIR_GENERACIONES), raiz);
  if (!exigirCarpetaReal(dir, raiz)) throw falloHogar("hogar-incompleto", "El hogar actual no está completo: no abro otro en su lugar.");
  if (readdirSync(dir).length === 0) throw falloHogar("hogar-cerrado", MENSAJE_CERRADO);
  for (const c of CARPETAS_DEL_HOGAR) {
    const t = tipo(join(dir, c));
    if (!t || !t.isDirectory() || t.isSymbolicLink()) throw falloHogar("hogar-incompleto", "El hogar actual no está completo: no abro otro en su lugar.");
  }
  return dir;
}

/**
 * The path of a household file. `rel` is `data/…`, `config/…` or `output/…`. Legacy installs get `rel` back
 * unchanged (relative to the working folder, or under `raiz` when given), so nothing about them changes; a unit
 * install gets the absolute path inside its generation, except for what stays with the installation.
 */
export function rutaHogar(rel, raiz) {
  // An explicit path (absolute, or not one of the household folders) is the caller's: it never reads the disk.
  if (isAbsolute(rel) || !/^(data|config|output)(\/|$)/.test(rel)) return rel;
  return ubicar(rel, raiz, raizHogar(raiz ?? process.cwd()));
}

function ubicar(rel, raiz, base) {
  const actual = resolve(raiz ?? process.cwd());
  // The entries of `data/` that hold household data live in the encrypted volume once it is active.
  const entry = encryptedEntry(rel);
  if (entry && volumenActivo(actual)) return join(actual, DIR_GENERACIONES, CARPETA_RETENIDA, entry);
  if (esRetenido(rel) || base === actual) return raiz === undefined ? rel : join(raiz, rel);
  return join(base, rel);
}

/** `rutaHogar` for several paths of ONE reading of the household's pointer, so they cannot belong to two generations. */
export function rutasHogar(rels, raiz) {
  const base = raizHogar(raiz ?? process.cwd());
  return rels.map((rel) => (isAbsolute(rel) || !/^(data|config|output)(\/|$)/.test(rel) ? rel : ubicar(rel, raiz, base)));
}

/**
 * The folder that holds the entry `nombre` of what stays with the installation, given the household's own `data/`
 * folder: the same folder in a legacy install, `<raiz>/data` for a generation's `data/`, and `hogares/_retenido` for the
 * entries that hold household data (restore points, the advisor's log) once the encrypted volume is active. Code that is
 * handed ONE data folder and needs both the household's files and the installation's derives the second from it.
 */
export function dirRetenida(dirDatos, nombre) {
  const d = resolve(dirDatos);
  const partes = d.split(sep);
  if (partes.at(-1) === "data" && partes.at(-3) === DIR_GENERACIONES && ID.test(partes.at(-2) ?? "")) return dirRetenidaDeInstalacion(dirname(dirname(dirname(d))), nombre);
  return d;
}

/**
 * Where a path inside a generation was before the household became one unit (`<raiz>/data/…`), or the path itself.
 * Pure. The write log names resources by their path, so the author of a change made before the migration is found
 * by this name.
 */
export function rutaAnterior(ruta) {
  const partes = resolve(ruta).split(sep);
  const i = partes.findLastIndex((p, k) => p === DIR_GENERACIONES && ID.test(partes[k + 1] ?? "") && CARPETAS_DEL_HOGAR.includes(partes[k + 2] ?? ""));
  return i < 0 ? ruta : [...partes.slice(0, i), ...partes.slice(i + 2)].join(sep);
}

/** The write locks a migration needs: the same files an act that writes the household takes. */
function candadosDelHogar(raiz) {
  const datos = join(raiz, "data");
  return [recursoDelHogar(raiz), ...[...ARCHIVOS_RESTAURABLES, "estados_cuenta", "version-instalada.json"].map((f) => join(datos, f)), join(dirRetenidaDeInstalacion(raiz, "restauracion"), "restauracion")];
}

/**
 * Takes the household write locks without waiting. A migrator that died (SIGKILL, power cut) leaves its own locks
 * behind and its journal tells the next one to resume, so locks whose declared owner is a dead process running THIS
 * act are retired; a lock of any other act, or of a live process, is never touched.
 */
function retirarPropiosHuerfanos(rutas) {
  const claves = new Set(rutas.map(claveDeRecurso));
  const propios = inventarioDeCandados().filter((c) => claves.has(c.clave) && c.estado === "huerfano" && c.dueno?.autor?.acto === ACTO);
  return propios.filter((c) => retirarCandadoHuerfano(c.clave, c.dueno.token).retirado).length;
}

function tomarCandadosDelHogar(raiz) {
  const rutas = candadosDelHogar(raiz);
  const autor = { quien: "titular", dispositivo: "mac", via: "terminal", acto: ACTO, entidad: "modelo" };
  const intentar = () => tomarCandados(rutas, autor, undefined, { sinVerificarHogar: true });
  try { return intentar(); } catch (e) {
    if (e.codigo !== "escritura-en-curso") throw e;
    if (!retirarPropiosHuerfanos(rutas)) throw falloHogar("hogar-escritura-en-curso", "Otro proceso está escribiendo en el hogar: espera a que termine y repite.");
    try { return intentar(); } catch (e2) {
      throw e2.codigo === "escritura-en-curso" ? falloHogar("hogar-escritura-en-curso", "Otro proceso está escribiendo en el hogar: espera a que termine y repite.") : e2;
    }
  }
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

function leerDiario(ruta) {
  if (!tipo(ruta)?.isFile()) throw falloHogar("hogar-diario-invalido", "El registro de la migración no es un archivo común: no se cambió nada.");
  const d = leerJson(ruta, "hogar-diario-ilegible");
  const valido = d !== null && typeof d === "object" && d.formato === 1 && ID.test(d.id ?? "") && Array.isArray(d.entradas)
    && d.entradas.every((e) => typeof e === "string" && ENTRADA.test(e) && !esRetenido(e) && !e.split("/").some((p) => p === ".." || p === "."))
    && new Set(d.entradas).size === d.entradas.length;
  if (!valido) throw falloHogar("hogar-diario-invalido", "El registro de la migración no tiene el formato esperado: no se cambió nada.");
  return d;
}

/** A link anywhere inside an entry would keep pointing at its old place (or outside the install) once the entry moves. */
function contieneEnlace(ruta) {
  const t = tipo(ruta);
  if (!t) return false;
  if (t.isSymbolicLink()) return true;
  return t.isDirectory() && readdirSync(ruta).some((n) => contieneEnlace(join(ruta, n)));
}

/** Non-retained entries present now in the old folders and in the generation: what a resumed migration must account for. */
function entradasPresentes(raiz, unidad) {
  const lista = new Set();
  for (const base of [raiz, unidad]) {
    for (const c of CARPETAS_DEL_HOGAR) {
      if (!tipo(join(base, c))) continue;
      for (const e of readdirSync(join(base, c))) if (base === unidad || !esRetenido(`${c}/${e}`)) lista.add(`${c}/${e}`);
    }
  }
  return lista;
}

/**
 * Checks, before anything moves, that every entry of the inventory is in exactly one place and can be renamed: not
 * a link (a relative link would point elsewhere once moved), not on another volume (a rename would fail halfway),
 * and not present in both the old folders and the generation (that would mix two households).
 */
function juzgarInventario(raiz, unidad, entradas) {
  const dev = lstatSync(raiz).dev;
  // A mount point anywhere on the way passes a check against the root alone and fails later: at a rename, or at the rmdir of an emptied folder.
  const padres = [join(raiz, DIR_GENERACIONES), unidad, ...CARPETAS_DEL_HOGAR.flatMap((c) => [join(raiz, c), join(unidad, c)])];
  for (const dir of padres) if (tipo(dir) && tipo(dir).dev !== dev) throw falloHogar("hogar-otro-volumen", "El hogar no se puede mover dentro de su volumen.");
  const porMover = [];
  for (const rel of entradas) {
    const origen = tipo(join(raiz, rel));
    const destino = tipo(join(unidad, rel));
    if (origen && destino) throw falloHogar("hogar-mezclado", "Una entrada existe en el hogar anterior y en el nuevo: no los mezclo.");
    if (!origen && !destino) throw falloHogar("hogar-incompleto", "Falta una entrada del hogar que la migración tenía que mover: no sigo.");
    if (!origen) {
      if (destino.isSymbolicLink() || contieneEnlace(join(unidad, rel))) throw falloHogar("hogar-no-migrable", "Hay un enlace dentro del hogar: no lo abro.");
      continue;
    }
    if (contieneEnlace(join(raiz, rel))) throw falloHogar("hogar-no-migrable", "Hay un enlace dentro del hogar: no migro lo que puede apuntar fuera.");
    if (origen.dev !== dev) throw falloHogar("hogar-otro-volumen", "El hogar no se puede mover dentro de su volumen.");
    porMover.push(rel);
  }
  return porMover;
}

/**
 * Moves a legacy install into one generation, or finishes an interrupted move. Returns whether this call changed the
 * layout. The locks come FIRST and the layout is read under them, so two migrators never both see "no pointer"; it
 * refuses (and leaves the install as it was) when another process holds a write lock, when a folder is a link or on
 * another volume, or when an entry exists both in the legacy folder and the generation.
 * `alMover(rel)` is called after each entry moves, and `antesDeCandados()` just before the locks are taken; they exist so
 * a test can interrupt the migration at a chosen point or run a second migrator in the window between the two.
 */
export function migrarHogar(raiz, { alMover, antesDeCandados } = {}) {
  raiz = resolve(raiz);
  exigirRaizPermitida(raiz);
  if (volumenActivo(raiz)) { raizHogar(raiz); return false; }
  const rutaDiario = join(raiz, DIARIO_DE_MIGRACION);
  if (leerPuntero(raiz) !== null && !tipo(rutaDiario)) return false;
  if (!tipo(rutaDiario) && !CARPETAS_DEL_HOGAR.some((c) => tipo(join(raiz, c)))) return false;

  antesDeCandados?.();
  const candado = tomarCandadosDelHogar(raiz);
  const desarmar = liberarAlSalir(candado);
  try {
    const diario = tipo(rutaDiario) ? leerDiario(rutaDiario) : null;
    const puntero = leerPuntero(raiz);
    if (diario === null && puntero !== null) return false;
    if (diario !== null && puntero !== null && puntero !== diario.id) throw falloHogar("hogar-diario-invalido", "El registro de la migración no coincide con el hogar actual: no se cambió nada.");
    if (diario === null && !CARPETAS_DEL_HOGAR.some((c) => tipo(join(raiz, c)))) return false;

    const id = diario?.id ?? randomUUID();
    const unidad = dirDeGeneracion(raiz, id);
    const entradas = diario?.entradas ?? entradasPorMover(raiz);
    exigirCarpetaReal(join(raiz, DIR_GENERACIONES), raiz);
    exigirCarpetaReal(unidad, raiz);
    for (const c of CARPETAS_DEL_HOGAR) { exigirCarpetaReal(join(raiz, c), raiz); exigirCarpetaReal(join(unidad, c), raiz); }
    // On a resume the journal is the whole inventory: an entry it does not list was added by something else.
    const previstas = new Set(entradas);
    if (diario !== null) for (const e of entradasPresentes(raiz, unidad)) if (!previstas.has(e)) throw falloHogar("hogar-mezclado", "Hay entradas que la migración no tenía previstas: no las mezclo.");
    const porMover = juzgarInventario(raiz, unidad, entradas);
    if (puntero !== null && porMover.length) throw falloHogar("hogar-mezclado", "El hogar actual y el anterior comparten entradas: no los mezclo.");

    if (diario === null) {
      escribirAtomico(rutaDiario, JSON.stringify({ formato: 1, id, entradas }) + "\n");
      mkdirSync(join(raiz, DIR_GENERACIONES), { recursive: true, mode: 0o700 });
    }
    for (const c of CARPETAS_DEL_HOGAR) mkdirSync(join(unidad, c), { recursive: true, mode: tipo(join(raiz, c))?.mode & 0o777 || 0o700 });
    fsyncDir(raiz); fsyncDir(join(raiz, DIR_GENERACIONES)); fsyncDir(unidad);
    for (const rel of porMover) {
      renameSync(join(raiz, rel), join(unidad, rel));
      alMover?.(rel);
    }
    for (const c of CARPETAS_DEL_HOGAR) { fsyncDir(join(unidad, c)); if (tipo(join(raiz, c))) fsyncDir(join(raiz, c)); }
    if (puntero === null) escribirAtomico(join(raiz, ARCHIVO_PUNTERO), id + "\n");
    for (const c of ["config", "output"]) { try { rmdirSync(join(raiz, c)); } catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTEMPTY") throw e; } }
    unlinkSync(rutaDiario);
    fsyncDir(raiz);
    return true;
  } finally { desarmar(); candado.liberar(); }
}

/**
 * Runs a write to household files under their write locks. `tomarCandados` refuses (`hogar-migrado`) a path that
 * belongs to the folders a migration has since emptied, so a writer that resolved its path before the move cannot
 * confirm a write into the old layout.
 */
export function escribirEnHogar(rutas, acto, escribir) {
  const candado = tomarCandados(rutas, { quien: "titular", dispositivo: "mac", via: "terminal", acto, entidad: "modelo" });
  try { return escribir(); } finally { candado.liberar(); }
}

/**
 * For a one-shot CLI that writes household files at several points: takes the write locks until the process ends and
 * refuses the whole run, with nothing changed, when a path is stale (`hogar-migrado`) or another writer holds them.
 */
export function tomarHogarParaEscribir(rutas, acto, nombre) {
  try {
    const candado = tomarCandados(rutas, { quien: "titular", dispositivo: "mac", via: "terminal", acto, entidad: "modelo" });
    liberarAlSalir(candado);
    return candado;
  } catch (e) { salirSiRechazado(e, nombre); }
}

/** `escribirEnHogar` for a one-shot CLI: a refusal ends the run with the reason named, not with a stack trace. */
export function escribirEnHogarOSalir(rutas, acto, nombre, escribir) {
  try { return escribirEnHogar(rutas, acto, escribir); } catch (e) { salirSiRechazado(e, nombre); }
}

function salirSiRechazado(e, nombre) {
  if (!["hogar-migrado", "escritura-en-curso"].includes(e.codigo)) throw e;
  console.error(`${nombre}: RECHAZADO — [${e.codigo}] el hogar cambió de carpeta o otro proceso está escribiendo. Cero cambios; repite.`);
  process.exit(1);
}

/** Finishes an interrupted migration, if there is one. The launchers call it before anything creates a folder. */
export function recuperarHogar(raiz) {
  raiz = resolve(raiz);
  exigirRaizPermitida(raiz);
  if (tipo(join(raiz, DIARIO_DE_MIGRACION))) return migrarHogar(raiz);
  // A migrator killed after it removed the journal but before it released its locks leaves only the locks.
  retirarPropiosHuerfanos(candadosDelHogar(raiz));
  return false;
}
