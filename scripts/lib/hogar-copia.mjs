// Household copies: the primitives that move a household's folders without losing a byte.
// `inventario` lists sizes and modes without reading content, `tomarHogar` takes the write locks of every
// household file it will read, and `copiarYCotejar` copies the folders and compares the copy against the source.
// Used by the export and import of "Your registry" (datos-exportar, datos-importar) and by the unit-household
// migration (scripts/hogar-unidad.mjs, which needs the app-closed guard). Nothing here chooses a destination.
import { instalacionDe } from "./instalaciones-hogar.mjs";
import { chmodSync, closeSync, constants, cpSync, copyFileSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, readFileSync, utimesSync, writeSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, relative } from "node:path";
import { exigirRutaReal, falloDatos } from "./datos-hogar.mjs";
import { tomarCandados, liberarAlSalir } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { contextoDeHogar, exigirDestinosDelHogar, listaDelHogar, retirarHuerfanosDelLibro, tipoDeclarado } from "./recibos-hogar.mjs";
import { ARCHIVOS_RESTAURABLES } from "./restauracion-disco.mjs";
import { dirRetenidaDeInstalacion } from "./volumen-estado.mjs";
import { ARCHIVO_PUNTERO, dirDeGeneracion, leerPuntero, raizHogar } from "./hogar-unidad.mjs";

const falloCarpeta = (codigo, texto) => Object.assign(new Error(texto), { codigo });

/**
 * Measure metadata without opening the contents. A refusal must not name a link or special file:
 * household filenames are private.
 */
export function inventario(base, medir = (st) => st.size, excluir = () => false) {
  const mapa = new Map();
  const andar = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, e.name);
      // What is excluded is neither measured nor judged: a link inside a folder that does not travel is no obstacle.
      if (excluir(relative(base, ruta))) continue;
      const st = lstatSync(ruta);
      if (st.isSymbolicLink()) throw falloCarpeta("carpeta-enlace", "Hay un enlace simbólico dentro del hogar: no se muda lo que puede apuntar fuera de la carpeta.");
      if (st.isDirectory()) andar(ruta);
      else if (st.isFile()) mapa.set(relative(base, ruta), medir(st, relative(base, ruta)));
      else throw falloCarpeta("carpeta-archivo-especial", "Hay un archivo que no es regular (socket, tubería o dispositivo) dentro del hogar: no se muda.");
    }
  };
  andar(base);
  return mapa;
}

/**
 * Size, permissions and date to the second: what `cpSync` with `preserveTimestamps` must leave unchanged. The date is
 * read at the millisecond the copy gets: with a `filter`, cpSync copies in JavaScript and dates the copy from
 * `Stats.mtime`, a Date rounded to the millisecond, so a file written in a second's last half millisecond is copied
 * into the next second.
 */
const medirMetadatos = (st) => `${st.size}:${st.mode & 0o7777}:${Math.floor(Math.round(st.mtimeMs) / 1000)}`;

function compararInventarios(a, b) {
  const dif = [];
  for (const [k, v] of a) if (!b.has(k)) dif.push(`falta ${k}`); else if (b.get(k) !== v) dif.push(`tamaño distinto ${k}`);
  for (const k of b.keys()) if (!a.has(k)) dif.push(`sobra ${k}`);
  return dif;
}

export function exigirAppCerrada(raiz) {
  try {
    const pids = execFileSync("lsof", ["-nP", `-iTCP:${instalacionDe(raiz).puertoApp}`, "-sTCP:LISTEN", "-t"], { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 });
    if (pids.trim()) throw falloCarpeta("carpeta-app-abierta", "Cierra la app local antes de mudar los datos: sh ops/app.sh cerrar.");
  } catch (e) {
    if (e.codigo) throw e;
    if (e.status !== 1 || String(e.stderr ?? "").trim() || String(e.stdout ?? "").trim()) throw falloCarpeta("carpeta-app-no-verificable", "No se pudo comprobar si la app local está cerrada.");
  }
}

/** The files a household operation locks: where the household lives now, and what stays with the installation. */
function rutasDeCandados(raices, restauracion) {
  // The household's files are locked where they live now (its generation, for a unit install); what stays with the
  // installation, in `<raiz>/data`.
  return raices.flatMap((r) => [
    ...[...ARCHIVOS_RESTAURABLES, "estados_cuenta"].map((f) => join(raizHogar(r), "data", f)),
    // An import into a unit household copies no restore point and makes its own (which takes this lock itself).
    ...(restauracion ? [join(dirRetenidaDeInstalacion(r, "restauracion"), "restauracion")] : []),
    join(r, "data", "version-instalada.json"),
  ]);
}

/**
 * Clears the locks a shared-book save killed halfway left behind (that act's own only, and only with its owner dead). Only a
 * household that declares a shared book and whose every destination was checked physically has its resources named, and they
 * are the ones a save of the book takes (its ledger and its list of people, from that same checked context, and the household's
 * own): a lock is never retired through a path that was not checked, so another installation's lock stays whatever a link says.
 */
function retirarDelHogar(raices) {
  const comprobados = raices.flatMap((r) => {
    try { const ctx = contextoDeHogar(r); if (tipoDeclarado(ctx.dirConfig) !== "libro-compartido") return []; exigirDestinosDelHogar(ctx); return [ctx]; } catch { return []; }
  });
  if (!comprobados.length) return 0;
  return retirarHuerfanosDelLibro(comprobados.map((c) => c.rutaLibro), comprobados.map(listaDelHogar));
}

/** For an operation that must act before it can take the household's locks, such as the move to a unit household. */
export function liberarEscritorMuerto(raices) { return retirarDelHogar(raices); }

/** Acquire the household locks together or refuse without waiting. */
export function tomarHogar(raices, acto, { restauracion = true } = {}) {
  const rutas = rutasDeCandados(raices, restauracion);
  let candado;
  const tomar = () => tomarCandados(rutas, autorDeEscritura({ acto }));
  try {
    try { candado = tomar(); } catch (e) {
      // A shared-book save killed halfway leaves its lock behind: only that lock, and only when its owner is dead, is cleared, so
      // the first access after the cut can be the household's own export or import. A live or foreign holder is never touched.
      if (e?.codigo !== "escritura-en-curso" || !e.huerfano || !retirarDelHogar(raices)) throw e;
      candado = tomar();
    }
  } catch (e) {
    // `huerfano` survives the translation: a lock whose owner is dead is a blocked recovery, not a writer that is still working.
    if (e.codigo === "escritura-en-curso") throw Object.assign(falloCarpeta("carpeta-escritura-en-curso", "Otro proceso está escribiendo en el hogar: espera a que termine y repite."), { huerfano: e.huerfano === true });
    throw e;
  }
  return { candado, desarmar: liberarAlSalir(candado) };
}

/** Copies a plain file in blocks, never past `limite` bytes, into a new file created private (0600): the copy never holds more than was approved. */
function copiarAcotado(origen, destino, limite, raiz) {
  exigirRutaReal(origen, raiz);
  const demasiado = () => falloDatos("datos-demasiado-grande", "Un archivo es demasiado grande para tratarlo con seguridad. No se cambió nada.");
  let fd;
  try { fd = openSync(origen, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (e) {
    if (e.code === "ELOOP") throw falloDatos("datos-enlace", "Hay un enlace simbólico donde debía haber un archivo: no lo sigo. No se cambió nada.");
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw falloDatos("datos-archivo-especial", "Hay algo que no es un archivo común donde debía haber uno. No se cambió nada.");
    if (st.size > limite) throw demasiado();
    const salida = openSync(destino, "wx", 0o600);
    try {
      const trozo = Buffer.alloc(Math.min(1 << 20, Math.max(limite + 1, 1)));
      let total = 0, n;
      while ((n = readSync(fd, trozo, 0, Math.min(trozo.length, limite + 1 - total), null)) > 0) {
        total += n;
        if (total > limite) throw demasiado();
        for (let escritos = 0; escritos < n;) escritos += writeSync(salida, trozo, escritos, n - escritos);
      }
    } finally { closeSync(salida); }
    return st;
  } finally { closeSync(fd); }
}

/**
 * Copies `n` by blocks, one confirmed file at a time. Folders are created private (0700) so a source folder the person can read but
 * not write (0555) can still be filled; the source's modes are returned for the caller to apply, deepest first, after its own last write.
 */
function copiarPorBloques(raiz, prep, n, excluir, limiteDe, privado) {
  const modos = [];
  const recorrer = (rel) => {
    mkdirSync(join(prep, rel), { recursive: true, mode: 0o700 });
    modos.push([join(prep, rel), lstatSync(join(raiz, rel)).mode & 0o777]);
    for (const e of readdirSync(join(raiz, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (excluir(r)) continue;
      const st = lstatSync(join(raiz, r));
      if (st.isDirectory()) { recorrer(r); continue; }
      if (!st.isFile()) continue;
      const limite = limiteDe(r);
      if (limite === null) throw falloCarpeta("carpeta-no-coincide", `${n} no coincide con su origen (1 diferencias): no la uses.`);
      const destino = join(prep, r);
      const copiado = copiarAcotado(join(raiz, r), destino, limite, raiz);
      // chmod ignores the process mask that the mode of the creation lost.
      if (!privado(r)) chmodSync(destino, copiado.mode & 0o777);
      utimesSync(destino, copiado.atime, copiado.mtime);
    }
  };
  recorrer(n);
  return modos;
}

/**
 * The comparison uses file names, sizes, permissions and dates, not file contents. `excluir(ruta)` receives the path relative to
 * `raiz` (`data/…`) and leaves out of the copy and of the comparison whatever it says yes to. With `limiteDe(ruta)` the copy is made of
 * what was confirmed: every file is copied in blocks and never past the bytes that function gives it, and a file it gives `null`
 * (one the inspection never saw) refuses the folder at once, and the source's own pointer is never copied. A file `privado(ruta)` says yes to is written
 * 0600 from its first byte and compared against that mode, whatever its source has. Without `limiteDe`, the system copies whole.
 */
export function copiarYCotejar(raiz, prep, nombres, excluir = () => false, limiteDe = null, privado = () => false) {
  const total = { archivos: 0, bytes: 0 };
  const modos = [];
  for (const n of nombres) {
    const fuera = (r) => excluir(`${n}/${r}`.replace(/\/+$/, ""));
    // With `filter`, cpSync copies in JS and refuses a special file with its own message, which may name it:
    // the source inventory goes FIRST so that refusal is the usual one, without a name.
    inventario(join(raiz, n), undefined, fuera);
    if (limiteDe) modos.push(...copiarPorBloques(raiz, prep, n, excluir, limiteDe, privado));
    else cpSync(join(raiz, n), join(prep, n), { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true, filter: (src) => !excluir(relative(raiz, src)) });
    // A copy must not broaden access to household data.
    if (!limiteDe) chmodSync(join(prep, n), lstatSync(join(raiz, n)).mode & 0o777);
    const a = inventario(join(raiz, n), undefined, fuera);
    const esperado = (st, r) => medirMetadatos(privado(`${n}/${r}`) ? { size: st.size, mtimeMs: st.mtimeMs, mode: 0o600 } : st);
    const dif = compararInventarios(a, inventario(join(prep, n), undefined, fuera));
    const difMeta = compararInventarios(inventario(join(raiz, n), esperado, fuera), inventario(join(prep, n), medirMetadatos, fuera));
    if (dif.length || difMeta.length) throw falloCarpeta("carpeta-no-coincide", `${n} no coincide con su origen (${Math.max(dif.length, difMeta.length)} diferencias): no la uses.`);
    total.archivos += a.size;
    for (const v of a.values()) total.bytes += v;
  }
  // Importing confirmed data never materializes the source's pointer: the importer writes the one it installs.
  if (!limiteDe && existsSync(join(raiz, ARCHIVO_PUNTERO))) {
    // The pointer travels with the generations it names, and only if the copy holds that generation complete.
    copyFileSync(join(raiz, ARCHIVO_PUNTERO), join(prep, ARCHIVO_PUNTERO));
    const id = leerPuntero(prep);
    if (id !== leerPuntero(raiz) || !existsSync(dirDeGeneracion(prep, id)) || readFileSync(join(prep, ARCHIVO_PUNTERO), "utf8") !== readFileSync(join(raiz, ARCHIVO_PUNTERO), "utf8")) {
      throw falloCarpeta("carpeta-no-coincide", "El puntero del hogar no coincide con su origen: no la uses.");
    }
  }
  // With `limiteDe` the folders stay private and writable until the caller has written everything else it installs.
  total.aplicarModos = () => { for (const [dir, modo] of [...modos].reverse()) chmodSync(dir, modo); };
  return total;
}
