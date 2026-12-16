// «Exportar mis datos»: the household's data/, config/ and output/ in ONE plain .zip (the captain chose a
// zip without a password, SCR-560) with `finco-datos.json` listing every file's path, size and sha256.
// The ledger travels as sqlite's own `backup` taken under the household's write locks, journal mode
// DELETE and checked with integrity_check, never as a raw copy of a file that may be mid-write. The export
// ends by READING THE ZIP BACK and comparing it with the household it came from.
import { backup } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { inventario, tomarHogar } from "./carpeta-de-uso.mjs";
import { abrirLedgerLectura } from "./ledger.mjs";
import { raizHogar } from "./hogar-unidad.mjs";
import { MAXIMO_ARCHIVO, MAXIMO_TOTAL, abrirZip, escribirZip } from "./datos-zip.mjs";
import {
  FORMATO, LIBRO, MANIFIESTO, abrirCopiaDeLibro, carpetaSincronizada, exigirCarpetasReales, exigirNombresDeVuelta, exigirRegular, exigirTamanos, falloDatos, fijarArchivo, huellaDeArchivo, huellaDelLibro,
  leerRegular, libroSano, listarHogar, migracionesDelLibro, perfilesAprendidos, versionDeFinco,
} from "./datos-hogar.mjs";

/** The name the save panel proposes: `finco-datos-YYYY-MM-DD.zip`, with the local calendar day. */
export const nombreDelZip = (hoy) => `finco-datos-${hoy}.zip`;

const MENSAJE_GRANDE = "Tus datos son demasiado grandes para exportarlos con seguridad en un .zip.";
const MENSAJE_ESCRITURA = "Otro proceso está escribiendo tus datos: espera a que termine y repite.";

/** The .zip cannot land inside what is exported: it would read itself. */
function exigirDestinoFuera(raiz, destino) {
  let carpeta;
  try { carpeta = realpathSync(dirname(destino)); } catch { throw falloDatos("datos-destino-invalido", "La carpeta donde guardar el .zip no existe."); }
  const real = join(carpeta, resolve(destino).slice(dirname(resolve(destino)).length + 1));
  for (const n of ["data", "config", "output"]) {
    const base = join(realpathSync(raiz), n);
    if (real === base || real.startsWith(base + sep)) throw falloDatos("datos-destino-dentro", "Guarda el .zip fuera de las carpetas de datos de finco.");
  }
  return real;
}

/** The ledger, through sqlite's backup, into a scratch file: returns its path, what it says about itself and its row digest. */
async function libroParaExportar(raiz, descarte) {
  const origen = join(raiz, LIBRO);
  if (!existsSync(origen)) return null;
  // The ledger itself, and its write-ahead sidecars, must be plain files: sqlite would follow a link.
  for (const lado of ["", "-wal", "-shm"]) if (existsSync(origen + lado)) exigirRegular(origen + lado);
  // sqlite opens by name, so a descriptor opened without following links holds the file meanwhile: afterwards the name must
  // still be that very file (device and inode) under real folders, or the export is refused.
  const fijo = fijarArchivo(origen, raiz);
  const copia = join(descarte, "ledger.sqlite");
  try {
    if (fijo.tamano > MAXIMO_ARCHIVO) throw falloDatos("datos-demasiado-grande", MENSAJE_GRANDE);
    const db = abrirLedgerLectura(origen);
    try { await backup(db, copia); } finally { db.close(); }
    fijo.comprobar();
  } finally { fijo.cerrar(); }
  if (statSync(copia).size > MAXIMO_ARCHIVO) throw falloDatos("datos-demasiado-grande", MENSAJE_GRANDE);
  const c = abrirCopiaDeLibro(copia);
  try {
    // The backup inherits the live ledger's WAL mode; the copy travels self-sufficient.
    if (c.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete") throw falloDatos("datos-libro-invalido", "No pude dejar el libro en un solo archivo.");
    if (!libroSano(c)) throw falloDatos("datos-libro-invalido", "Tu libro no pasó la comprobación de integridad: no exporto una copia dañada.");
    return { ruta: copia, migraciones: migracionesDelLibro(c), huella: huellaDelLibro(c), fecha: statSync(origen).mtime.toISOString() };
  } finally { c.close(); }
}

function CAMBIO() { return falloDatos("datos-cambio-en-curso", "Un archivo cambió mientras se exportaba: repite el export."); }

/** Reads a household file and checks that it did not change while being read. */
function leerEstable(p, raiz) {
  const antes = lstatSync(p);
  const bytes = leerRegular(p, MAXIMO_ARCHIVO, raiz);
  const despues = lstatSync(p);
  if (antes.size !== despues.size || antes.mtimeMs !== despues.mtimeMs || bytes.length !== antes.size) throw CAMBIO();
  return { bytes, st: antes };
}

/**
 * Exports the household of `raiz` to `destino` (a new .zip, or one the person confirmed replacing). Returns
 * `{archivos, bytes, destino, igualesAlLibro, sincronizada, texto}`. It prints nothing and names no file.
 * `ahora` and `antesDeRelear` exist for tests. `yaBloqueado` is set by whoever already holds the household locks
 * (the import, which saves this .zip and replaces under ONE exclusion); `sinReemplazar` refuses to overwrite a .zip.
 * `autorizada` is the cloud service (or `null`) the person approved for the destination: if it now classifies differently
 * the .zip is not written. `permitirSinDatos` is set only by the import's safety copy: a household with settings or reports but
 * no data/ still gets saved before it is replaced (a person's export refuses it, as it could not be imported back).
 */
export async function exportarDatos({ raiz, destino, ahora = new Date(), antesDeRelear = () => {}, sincroniza = carpetaSincronizada, yaBloqueado = false, sinReemplazar = false, autorizada, permitirSinDatos = false }) {
  const instalacion = realpathSync(raiz);
  // The household may live in a generation behind a pointer; what stays with the installation is read from its own folder.
  raiz = raizHogar(instalacion);
  const final = exigirDestinoFuera(raiz, destino);
  const sincronizada = sincroniza(final);
  if (autorizada !== undefined && sincronizada !== autorizada) throw falloDatos("datos-destino-cambio", "Esa carpeta ya no es la que aprobaste (ahora se sincroniza distinto). No guardo el .zip.");
  // The approval is for THIS folder: before the clear .zip is created and again before it is published, the folder must still
  // be the same one (device and inode, no link in its path) and classify as it did.
  const carpetaDestino = dirname(final), idDestino = statSync(carpetaDestino);
  const mismoDestino = () => {
    let real = null;
    try { real = realpathSync(carpetaDestino); } catch { /* falls to the refusal below */ }
    const ahora = real === carpetaDestino ? statSync(carpetaDestino) : null;
    if (!ahora || ahora.ino !== idDestino.ino || ahora.dev !== idDestino.dev || sincroniza(final) !== sincronizada) throw falloDatos("datos-destino-cambio", "Esa carpeta ya no es la que aprobaste. No guardo el .zip.");
  };
  let candado = null, desarmar = () => {};
  const descarte = mkdtempSync(join(tmpdir(), "finco-exportar-"));
  const temporal = join(dirname(final), `.${final.slice(dirname(final).length + 1)}.finco-${process.pid}-${randomUUID().slice(0, 8)}`);
  let creado = false;
  try {
    if (!yaBloqueado) {
      try { ({ candado, desarmar } = tomarHogar([instalacion], "datos.exportar")); }
      catch (e) { throw e.codigo === "carpeta-escritura-en-curso" ? falloDatos("datos-escritura-en-curso", MENSAJE_ESCRITURA) : e; }
    }
    exigirCarpetasReales(raiz);

    const libro = await libroParaExportar(raiz, descarte);
    const lista = listarHogar(raiz, inventario);
    lista.delete(LIBRO);
    // Same bounds and same names as the importer applies, checked BEFORE any file is read: finco never writes a zip it would refuse.
    exigirNombresDeVuelta([...lista.keys(), ...(libro ? [LIBRO] : [])]);
    exigirTamanos([...(libro ? [statSync(libro.ruta).size] : []), ...lista.values()]);
    // First pass: each file's digest, without keeping it. The second pass reads it again when writing and checks it.
    const archivos = [];
    const lecturas = new Map();
    const poner = (ruta, huella, bytes, leer, modo, mtimeMs) => {
      archivos.push({ ruta, bytes, sha256: huella });
      lecturas.set(ruta, { leer, modo, mtimeMs });
    };
    for (const ruta of [...lista.keys(), ...(libro ? [LIBRO] : [])].sort()) {
      if (ruta === LIBRO) {
        const bytes = leerRegular(libro.ruta);
        poner(ruta, huellaDeArchivo(bytes), bytes.length, () => leerRegular(libro.ruta), 0o600, ahora.getTime());
        continue;
      }
      const { bytes, st } = leerEstable(join(raiz, ruta), raiz);
      poner(ruta, huellaDeArchivo(bytes), bytes.length, () => leerEstable(join(raiz, ruta), raiz).bytes, st.mode & 0o777, st.mtimeMs);
    }
    const perfiles = perfilesAprendidos(instalacion);
    if (perfiles) poner("perfiles.json", huellaDeArchivo(perfiles), perfiles.length, () => perfiles, 0o644, ahora.getTime());
    // The total that really travels: a profile that is the app's own does not, and the sizes read are the ones that count.
    exigirTamanos(archivos.map((a) => a.bytes));
    // A .zip with nothing under data/ could not be imported back: a useless backup is not handed over.
    if (!permitirSinDatos && !archivos.some((a) => a.ruta.startsWith("data/"))) throw falloDatos("datos-nada-que-exportar", "Aún no hay datos que exportar.");

    const manifiesto = {
      formato: FORMATO,
      finco: { version: versionDeFinco(instalacion) },
      libro: libro ? { migraciones: libro.migraciones.n, ultima: libro.migraciones.ultima, fecha: libro.fecha } : null,
      creado_en: ahora.toISOString(),
      archivos,
    };
    const textoManifiesto = Buffer.from(`${JSON.stringify(manifiesto, null, 2)}\n`);
    mkdirSync(dirname(final), { recursive: true });
    const entradas = archivos.map((a) => {
      const l = lecturas.get(a.ruta);
      const leer = () => { const b = l.leer(); if (huellaDeArchivo(b) !== a.sha256) throw CAMBIO(); return b; };
      return { nombre: a.ruta, bytes: leer, modo: l.modo, mtimeMs: l.mtimeMs };
    });
    mismoDestino();
    // Cleanup removes the temporary only once this process created it: an exclusive open that fails owns nothing.
    escribirZip(temporal, [{ nombre: MANIFIESTO, bytes: textoManifiesto, modo: 0o644, mtimeMs: ahora.getTime() }, ...entradas], { alCrear: () => { creado = true; } });

    antesDeRelear();
    const releido = relerExportado({ zip: temporal, raiz, instalacion, libro, manifiesto, textoManifiesto });
    mismoDestino();
    if (sinReemplazar) {
      try { linkSync(temporal, final); }
      catch (e) { throw e.code === "EEXIST" ? falloDatos("datos-destino-existe", "Ya hay un .zip con ese nombre: no lo piso.") : e; }
    } else renameSync(temporal, final);
    const bytes = archivos.reduce((s, a) => s + a.bytes, 0);
    return { ok: true, archivos: archivos.length, bytes, destino: final, sincronizada, igualesAlLibro: releido, texto: `${archivos.length} archivos, iguales a tu libro` };
  } finally {
    if (creado) rmSync(temporal, { force: true });
    rmSync(descarte, { recursive: true, force: true });
    desarmar();
    candado?.liberar();
  }
}

/**
 * Rereads the .zip just written and compares it with the live household: the whole fingerprint list, each file of the
 * .zip against its fingerprint, the live inventory (nothing extra, missing or changed, profiles included) and the live
 * ledger by a digest of all its rows. Throws if anything differs.
 */
function relerExportado({ zip, raiz, instalacion, libro, manifiesto, textoManifiesto }) {
  const distinto = () => falloDatos("datos-zip-distinto", "El .zip no quedó igual a tus datos: no lo uses.");
  const z = abrirZip(zip);
  try {
    const porNombre = new Map(z.entradas.map((e) => [e.nombre, e]));
    const esperados = manifiesto.archivos;
    if (z.entradas.length !== esperados.length + 1 || !porNombre.has(MANIFIESTO)) throw distinto();
    if (!z.leer(porNombre.get(MANIFIESTO)).equals(textoManifiesto)) throw distinto();
    for (const a of esperados) {
      const e = porNombre.get(a.ruta);
      if (!e || e.bytes !== a.bytes || huellaDeArchivo(z.leer(e)) !== a.sha256) throw distinto();
    }
    // The live household is unchanged: no file more, none less, none different, byte by byte.
    const vivos = listarHogar(raiz, inventario);
    vivos.delete(LIBRO);
    const enZip = new Map(esperados.filter((a) => a.ruta !== LIBRO && a.ruta !== "perfiles.json").map((a) => [a.ruta, a]));
    if (vivos.size !== enZip.size) throw CAMBIO();
    for (const [ruta, a] of enZip) {
      if (!vivos.has(ruta) || huellaDeArchivo(leerRegular(join(raiz, ruta), MAXIMO_ARCHIVO, raiz)) !== a.sha256) throw CAMBIO();
    }
    const perfiles = perfilesAprendidos(instalacion);
    const trae = esperados.find((a) => a.ruta === "perfiles.json");
    if (!!perfiles !== !!trae || (perfiles && huellaDeArchivo(perfiles) !== trae.sha256)) throw CAMBIO();
    if (!!libro !== existsSync(join(raiz, LIBRO))) throw CAMBIO();
    if (libro) {
      const fijo = fijarArchivo(join(raiz, LIBRO), raiz);
      try {
        const vivo = abrirLedgerLectura(join(raiz, LIBRO));
        try { if (huellaDelLibro(vivo) !== libro.huella) throw falloDatos("datos-cambio-en-curso", "Tu libro cambió mientras se exportaba: repite el export."); }
        finally { vivo.close(); }
        fijo.comprobar();
      } finally { fijo.cerrar(); }
    }
    return true;
  } finally { z.cerrar(); }
}
