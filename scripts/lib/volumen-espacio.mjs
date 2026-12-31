// «Tus datos»: would the household fit in the encrypted volume? It measures what a move would carry from the metadata of the
// household's files (lstat, readdir) and the free space of the disk (statfs); it never reads, copies, moves, mounts or writes a file's
// content. To learn where the household is it reads two small control files, the household pointer and the volume's state.
// It reports counts and bytes, never a name.
import { lstatSync, readdirSync, statfsSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { CARPETAS_DEL_HOGAR, leerPuntero, raizHogar } from "./hogar-unidad.mjs";
import { encryptedEntry, esRetenido } from "./hogar-retenido.mjs";
import { CARPETA_DE_ANTES } from "./datos-hogar.mjs";
import { TAMANO_POR_DEFECTO } from "./volumen-hogar.mjs";
import { leerEstadoVolumen } from "./volumen-estado.mjs";

const MARGEN_MINIMO = 256 * 1024 * 1024;

/** The standard volume's size in bytes, from the same «64g» the creation passes to diskutil. */
const tamanoDelVolumen = (texto = TAMANO_POR_DEFECTO) => Number(/^(\d+)g$/.exec(texto)?.[1]) * 1024 ** 3;

const tipo = (ruta) => { try { return lstatSync(ruta); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

/** The lstat of `ruta` when it is an ordinary file (folder when `comoCarpeta`) of the install's device; null when absent, and also null, marking the measure `incompleto`, when it is anything else. */
function ordinario(ctx, ruta, comoCarpeta) {
  const t = tipo(ruta);
  if (t === null) return null;
  if (!(comoCarpeta ? t.isDirectory() : t.isFile()) || ctx.dispositivo(t) !== ctx.dev) { ctx.cuenta.incompleto = true; return null; }
  return t;
}

/**
 * Counts `ruta` and what it holds. Only ordinary files and folders on the install's device are counted: a link (never followed), another
 * device or any other kind of entry would put bytes that are not the household's in the total or leave some out, so it marks the measure
 * `incompleto` and no total is given.
 */
function medir(ruta, ctx) {
  const t = tipo(ruta);
  if (t === null) return;
  if (ctx.dispositivo(t) !== ctx.dev) { ctx.cuenta.incompleto = true; return; }
  if (t.isDirectory()) {
    ctx.cuenta.carpetas += 1;
    for (const n of readdirSync(ruta)) medir(join(ruta, n), ctx);
  } else if (t.isFile()) { ctx.cuenta.archivos += 1; ctx.cuenta.bytes += t.size; }
  else ctx.cuenta.incompleto = true;
}

/** `raiz/partes` when every folder on the way is an ordinary folder of the install's device (`todas`: the last one too); else null, marking the measure `incompleto` when something is there. */
function alcanzar(ctx, partes, todas) {
  let ruta = ctx.raiz;
  for (const [i, p] of partes.entries()) {
    ruta = join(ruta, p);
    if (i === partes.length - 1 && !todas) return ruta;
    const t = tipo(ruta);
    if (t === null) return null;
    if (!t.isDirectory() || ctx.dispositivo(t) !== ctx.dev) { ctx.cuenta.incompleto = true; return null; }
  }
  return ruta;
}

/**
 * Measures a `data/` folder by the rule the move uses: what stays with the installation (the version record, the dashboard
 * session, the offers) is not counted, and of `hogar/` only the people file travels. `soloRetenidas` is the install's own
 * `data/`, where a generation's household sits beside it: only the entries that stay with the install and still travel.
 */
function medirData(ctx, partesDeData, soloRetenidas) {
  const dir = alcanzar(ctx, partesDeData, true);
  if (dir === null) return;
  if (!soloRetenidas) ctx.cuenta.carpetas += 1;
  for (const n of readdirSync(dir)) {
    const rel = `data/${n}`;
    const retenido = esRetenido(rel);
    if (soloRetenidas && !retenido) continue;
    if (retenido && n.toLowerCase() === "hogar") {
      const ruta = alcanzar(ctx, [...partesDeData, n, "personas.json"], false);
      if (ruta !== null) medir(ruta, ctx);
    } else if (!retenido || encryptedEntry(rel) !== null) medir(join(dir, n), ctx);
  }
}

/** What a move would carry: the household's data/, config/ and output/, the entries of the install's data/ that travel with it, and the .zip copies saved before importing. Other generations kept in hogares/ (copies an import left) are not measured: «cabe» promises nothing for them, and the screen says so. */
function inventario(ctx) {
  const { raiz } = ctx;
  const hogar = relative(raiz, raizHogar(raiz)).split(sep).filter(Boolean);
  for (const c of CARPETAS_DEL_HOGAR) {
    if (c === "data") medirData(ctx, [...hogar, c], false);
    else { const ruta = alcanzar(ctx, [...hogar, c], false); if (ruta !== null) medir(ruta, ctx); }
  }
  if (hogar.length > 0) medirData(ctx, ["data"], true);
  const antes = alcanzar(ctx, [CARPETA_DE_ANTES], false);
  if (antes !== null) medir(antes, ctx);
  return ctx.cuenta;
}

/**
 * The volume's control files, read only after each one is checked to be an ordinary file or folder of the install's device, so a link
 * or another disk is never taken for the install's own. Null when something there is not.
 */
function leerControles(ctx) {
  const { raiz, cuenta } = ctx;
  const carpetaVolumen = join(raiz, "volumen");
  const hayCarpeta = ordinario(ctx, carpetaVolumen, true) !== null;
  const hayEstado = hayCarpeta && ordinario(ctx, join(carpetaVolumen, "estado.json"), false) !== null;
  const t = hayCarpeta ? tipo(join(carpetaVolumen, "hogar.sparsebundle")) : null;
  const imagen = t === null ? "ausente" : t.isDirectory() && ctx.dispositivo(t) === ctx.dev ? "carpeta" : "otra-cosa";
  if (cuenta.incompleto) return null;
  return { estado: hayEstado ? leerEstadoVolumen(raiz) : null, imagen, hayCarpeta };
}

/**
 * The household that is not in the volume: the pointer and each folder down to the generation must be ordinary and on the install's
 * device, and a folder that fails ends the walk, so nothing below it is asked. (A household in the volume is the other way round: its
 * generations sit on the volume's own device, which is why this is not asked of it.)
 */
function hogarEnClaroAlcanzable(ctx) {
  const { raiz } = ctx;
  if (ordinario(ctx, join(raiz, "hogar-actual"), false) === null) return !ctx.cuenta.incompleto;
  const id = leerPuntero(raiz);
  if (ordinario(ctx, join(raiz, "hogares"), true) !== null) ordinario(ctx, join(raiz, "hogares", id), true);
  return !ctx.cuenta.incompleto;
}

/**
 * Whether the household would fit. `libre(ruta)` is the bytes available to this user on the disk that holds `ruta`; `dispositivo(lstat)`
 * is the device an entry sits on. The verdicts: `ya-en-volumen`; `inventario-incompleto` (a link, another disk or an unusual entry inside
 * the household: no total is given); `cabe`; `no-cabe-en-el-volumen` (bigger than the standard volume a new one would get);
 * `no-cabe-en-el-disco` (the disk could not hold the copy while the plain household still stands); `volumen-existente` (a volume was
 * already created and its real size is not known without opening it, so the standard size is only an estimate and «cabe» is not
 * promised); `volumen-incoherente` (the volume's state, folder and image do not agree: said before anything about where the household is or how much it needs).
 */
export function comprobarEspacio({ raiz, libre = (ruta) => { const f = statfsSync(ruta); return f.bavail * f.bsize; }, dispositivo = (t) => t.dev }) {
  raiz = resolve(raiz);
  const volumen = tamanoDelVolumen();
  const ctx = { raiz, dispositivo, dev: dispositivo(tipo(raiz)), cuenta: { archivos: 0, carpetas: 0, bytes: 0, incompleto: false } };
  const controles = leerControles(ctx);
  if (controles === null) return { veredicto: "inventario-incompleto" };
  const coherente = controles.estado === null ? controles.imagen === "ausente" && !controles.hayCarpeta : controles.imagen === "carpeta";
  if (!coherente) return { veredicto: "volumen-incoherente" };
  if (controles.estado?.activo) return { veredicto: "ya-en-volumen", volumen };
  if (!hogarEnClaroAlcanzable(ctx)) return { veredicto: "inventario-incompleto" };
  const { archivos, carpetas, bytes, incompleto } = inventario(ctx);
  if (incompleto) return { veredicto: "inventario-incompleto" };
  const necesita = bytes + Math.max(MARGEN_MINIMO, Math.ceil(bytes * 0.1));
  const enDisco = libre(raiz);
  const veredicto = controles.estado === null
    ? (necesita > volumen ? "no-cabe-en-el-volumen" : necesita > enDisco ? "no-cabe-en-el-disco" : "cabe")
    : necesita > enDisco ? "no-cabe-en-el-disco" : "volumen-existente";
  return { veredicto, archivos, carpetas, bytes, necesita, volumen, libre: enDisco, superaElEstandar: necesita > volumen };
}
