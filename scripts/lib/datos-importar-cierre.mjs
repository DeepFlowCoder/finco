// The closing of an import: the journal, the one judgement of how it ended and the act on that judgement. `datos-importar.mjs`
// builds and swaps the household; this file decides, from the journal, the pointer and the copy, what is retired and what is kept.
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync, chmodSync } from "node:fs";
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
  if (!existsSync(ruta)) return null;
  let d;
  try { d = JSON.parse(readFileSync(ruta, "utf8")); } catch { d = null; }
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
  const duda = () => falloDatos("datos-recuperacion-pendiente", "La carpeta de la generación no es la de esta instalación: no borro nada.");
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
 * Deletes the copies `copiasSobrantes` lists, because the person asked: the one act that removes a household. Nothing goes while an
 * import's journal waits (its generations are still in play) and each folder is checked physically and against a fresh reading of the
 * pointer just before it is removed; a doubt stops with what was already removed counted.
 */
export function borrarCopiasSobrantes(raiz, hayImportacionPendiente) {
  if (hayImportacionPendiente()) throw falloDatos("datos-recuperacion-pendiente", "Hay una importación sin terminar de cerrar: no borro ninguna copia hasta que se atienda.");
  let borradas = 0;
  for (const { id } of copiasSobrantes(raiz)) {
    const ruta = generacionInactiva(raiz, id);
    if (ruta === null) continue;
    const activo = leerPuntero(raiz);
    if (activo === null || activo === id) throw falloDatos("datos-recuperacion-pendiente", "No pude confirmar qué hogar está en uso: no borro nada más.");
    quitarGeneracion(ruta);
    borradas++;
  }
  return { ok: true, borradas };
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

/** Which household a pointer reading names. A missing pointer names none: it is never proof that a previous household with no id is in force. */
const hogarEn = (d, actual) => (actual === null ? "desconocido" : actual === d.nueva ? "importado" : actual === d.anterior ? "anterior" : "desconocido");

export const incierta = (hogar, punto = "ninguno") => ({ resultado: "incierta", hogar, punto, limpieza: "completa" });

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
  // Taking the preparation back needs no restore point: the previous household is in force whatever the import had made by then.
  if (hogar === "anterior") return { resultado: "deshecha", hogar, punto: "ninguno", limpieza: "completa" };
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
    return { resultado: "hecha", hogar, punto: id ? "verificado" : "ninguno", id, mover, destino, dePunto, limpieza: "completa" };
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
  return { ...c, limpieza: "completa" };
}

export const cerrarImportacion = (raiz, prep, d) => ejecutarCierre(raiz, prep, d, juzgarCierre(raiz, prep, d));

