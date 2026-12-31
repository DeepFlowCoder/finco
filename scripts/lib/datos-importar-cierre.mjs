// The closing of an import: the journal, the one judgement of how it ended and the act on that judgement. `datos-importar.mjs`
// builds and swaps the household; this file decides, from the journal, the pointer and the copy, how the import ended. No household
// is deleted here: the one act that removes one is the person's own, `borrarCopia`.
import { closeSync, constants, existsSync, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { falloDatos, leerRegular, REGISTRO_DE_IMPORTACION } from "./datos-hogar.mjs";
import { DIR_GENERACIONES, dirDeGeneracion, leerPuntero, raizHogar } from "./hogar-unidad.mjs";
import { dirRetenidaDeInstalacion } from "./volumen-estado.mjs";
import { verificarPunto } from "./restauracion-disco.mjs";

export const FALTA_EL_LIBRO = "El origen no trae un libro: finco abre con uno vacío.";
export const MARCA_PROPIA = "propietario-finco.json";
const ES_ID = (x) => typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);

/** The journal is written whole (temp + rename), so a present one that does not parse is not ours: nothing is moved or deleted on its word. */
export function leerDiario(prep) {
  const ruta = join(prep, "diario.json");
  let st;
  try { st = lstatSync(ruta); } catch (e) { if (e?.code === "ENOENT") return null; throw falloDatos("datos-diario-invalido", "El diario de una importación anterior no se puede leer."); }
  let d;
  try { d = st.isFile() ? JSON.parse(readFileSync(ruta, "utf8")) : null; } catch { d = null; }
  const puntoValido = d?.punto === undefined || d.punto === null || (typeof d.punto === "string" && /^[A-Za-z0-9._-]+$/.test(d.punto) && d.punto !== "." && d.punto !== "..");
  if (!ES_ID(d?.nueva) || !(d.anterior === null || ES_ID(d.anterior)) || d.nueva === d.anterior || !puntoValido) throw falloDatos("datos-diario-invalido", "El diario de una importación anterior no se puede leer.");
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

const NO_BORRO = () => falloDatos("datos-borrado-rechazado", "La carpeta de la copia no es la de esta instalación: no se borró nada más.");

/**
 * Removes one inactive generation folder and nothing outside it. A folder of a read-only source has read-only folders that stop
 * their own entries from being deleted, so each is made writable through the descriptor that was just compared with what was
 * judged; a link is unlinked, never followed, and a folder on another volume (a mount below) stops the removal.
 */
function quitarGeneracion(ruta, cuenta) {
  const dev = lstatSync(ruta).dev;
  const vaciar = (dir, visto) => {
    const fd = openSync(dir, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY);
    try {
      const real = fstatSync(fd);
      if (real.ino !== visto.ino || real.dev !== dev) throw NO_BORRO();
      fchmodSync(fd, 0o700);
      for (const nombre of readdirSync(dir)) {
        const hijo = join(dir, nombre);
        const h = lstatSync(hijo);
        if (h.dev !== dev) throw NO_BORRO();
        if (h.isDirectory()) { vaciar(hijo, h); rmdirSync(hijo); } else unlinkSync(hijo);
        cuenta.quitado++;
      }
    } finally { closeSync(fd); }
  };
  vaciar(ruta, lstatSync(ruta));
  rmdirSync(ruta);
}

/** The journal is replaced whole (temp + rename), as it was first written. */
export function escribirDiario(prep, diario) {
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
 * The generation folder of `id` when it is physically a folder of this installation's generations; null when there is none. A link or
 * a folder reached through a linked parent throws: nothing is touched on a doubt.
 */
function generacionInactiva(raiz, id) {
  const duda = () => NO_BORRO();
  if (!ES_ID(id)) throw duda();
  const ruta = dirDeGeneracion(raiz, id);
  let st;
  try { st = lstatSync(ruta); } catch (e) { if (e?.code === "ENOENT") return null; throw duda(); }
  if (st.isSymbolicLink() || !st.isDirectory()) throw duda();
  let padre;
  try { padre = realpathSync(dirname(ruta)); } catch { throw duda(); }
  if (padre !== join(realpathSync(raiz), DIR_GENERACIONES)) throw duda();
  return ruta;
}

/** The households that are not the one in force: what an import leaves behind, kept until the person deletes it. Reads only. */
export function copiasSobrantes(raiz) {
  const activo = leerPuntero(raiz);
  if (activo === null) throw falloDatos("hogar-sin-puntero", "No sé qué hogar está en uso: no toco ninguna copia.");
  const dir = join(raiz, DIR_GENERACIONES);
  let nombres;
  try { nombres = readdirSync(dir); } catch (e) { if (e?.code === "ENOENT") return []; throw e; }
  return nombres.filter((n) => ES_ID(n) && n !== activo).sort().map((id) => ({ id, ruta: generacionInactiva(raiz, id) })).filter((c) => c.ruta !== null);
}

/**
 * Deletes the one copy `id` that the person confirmed, because they asked: the only act that removes a household. It refuses while an
 * import's journal waits (its generations are still in play), when `id` is no longer one of the copies (so a different folder is
 * never deleted on the word of an earlier count), and when the pointer just read is missing or names it. A failure part-way says the
 * copy was left half deleted; one whose folder cannot be examined afterwards says it could not be verified.
 */
export function borrarCopia(raiz, id, hayImportacionPendiente) {
  if (hayImportacionPendiente()) throw falloDatos("datos-recuperacion-pendiente", "Hay una importación sin terminar de cerrar: no borro ninguna copia hasta que se atienda. No se borró nada.");
  if (!copiasSobrantes(raiz).some((c) => c.id === id)) throw falloDatos("datos-borrado-cambio", "La copia que confirmaste ya no es la misma: no se borró nada. Vuelve a mirar.");
  const ruta = generacionInactiva(raiz, id);
  const activo = leerPuntero(raiz);
  if (ruta === null || activo === null || activo === id) throw falloDatos("datos-borrado-cambio", "No pude confirmar qué hogar está en uso: no se borró nada.");
  const cuenta = { quitado: 0 };
  try { quitarGeneracion(ruta, cuenta); }
  catch (e) {
    let queda;
    try { queda = lstatSync(ruta) && true; } catch (x) { queda = x?.code === "ENOENT" ? false : null; }
    if (queda === false) return { ok: true };
    if (queda === null) throw falloDatos("datos-borrado-sin-verificar", "No pude verificar si la copia se borró. Tu hogar actual no se tocó; vuelve a mirar cuántas copias quedan.");
    // Only what was really removed makes it «a medias»: a refusal before the first removal says nothing was deleted.
    if (cuenta.quitado === 0) throw e?.codigo === "datos-borrado-rechazado" ? e : falloDatos("datos-borrado-rechazado", "No pude borrar la copia: no se borró nada. Tu hogar actual no se tocó.");
    throw falloDatos("datos-borrado-incompleto", "La copia quedó a medias: se borró una parte. Tu hogar actual no se tocó; puedes pulsar el botón otra vez.");
  }
  return { ok: true };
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

/** A closing is only announced for a household the app itself would open from the pointer. */
const hogarUtilizable = (raiz, id) => {
  // The app's own rule for opening a household decides: it must resolve to this generation, whole and inside the installation.
  try { return raizHogar(raiz) === dirDeGeneracion(raiz, id); } catch { return false; }
};

/** Which household a pointer reading names. A missing pointer names none: it is never proof that a previous household with no id is in force. */
const hogarEn = (d, actual) => (actual === null ? "desconocido" : actual === d.nueva ? "importado" : actual === d.anterior ? "anterior" : "desconocido");

export const incierta = (hogar, punto = "ninguno") => ({ resultado: "incierta", hogar, punto });

/**
 * The one decision that ends an import, taken once from the journal, the pointer and the copy; nothing else decides. `hecha`: the
 * pointer is the imported household and the point is shown to be where it must be. `deshecha`: the
 * pointer is the previous household. Neither removes a household: both copies stay until the person deletes one. `incierta`: anything else or any doubt keeps both generations and
 * the journal. `hogar` says which household is in force and `punto` whether the restore point verifies.
 */
export function juzgarCierre(raiz, prep, d) {
  const estadoDelPunto = (id) => (id ? (puntoPresente(raiz, prep, id) ? "verificado" : "sin-verificar") : "ninguno");
  let actual;
  try { actual = leerPuntero(raiz); } catch { return incierta("desconocido"); }
  const hogar = hogarEn(d, actual);
  if (hogar !== "desconocido" && !hogarUtilizable(raiz, actual)) return incierta("desconocido", estadoDelPunto(d.punto ?? null));
  // Taking the preparation back needs no restore point: the previous household is in force whatever the import had made by then.
  if (hogar === "anterior") return { resultado: "deshecha", hogar, punto: "ninguno" };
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
    return { resultado: "hecha", hogar, punto: id ? "verificado" : "ninguno", id, mover, destino, dePunto };
  } catch { return incierta(hogar, estadoDelPunto(id)); }
}

/**
 * Acts on a judged outcome and on nothing else: it moves the restore point and verifies it where it lands. A step that fails makes
 * the outcome `incierta`. It deletes no household.
 */
export function ejecutarCierre(raiz, prep, d, c) {
  if (c.resultado === "incierta") return c;
  const hogarAhora = () => { try { const id = leerPuntero(raiz); return { id, hogar: hogarEn(d, id) }; } catch { return { id: null, hogar: "desconocido" }; } };
  if (c.resultado === "hecha" && c.id) {
    try {
      // A journal from before the point's id gets it written, durably, before anything moves.
      if (d.punto === undefined) escribirDiario(prep, { ...d, punto: c.id });
      if (c.mover) { mkdirSync(c.destino, { recursive: true, mode: 0o700 }); renameSync(join(c.dePunto, c.id), join(c.destino, c.id)); }
      verificarPunto({ raizDatos: join(raizHogar(raiz), "data"), id: c.id });
    } catch { return incierta(hogarAhora().hogar, "sin-verificar"); }
  }
  // The pointer is read once more, after the point moved: a closing is given only for the household that is still in force and can be opened.
  const ahora = hogarAhora();
  if (ahora.hogar !== c.hogar || !hogarUtilizable(raiz, ahora.id)) return incierta(ahora.hogar === c.hogar ? "desconocido" : ahora.hogar, c.punto);
  return c;
}

export const cerrarImportacion = (raiz, prep, d) => ejecutarCierre(raiz, prep, d, juzgarCierre(raiz, prep, d));

