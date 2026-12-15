// «Exportar mis datos»: the household's data/, config/ and output/ in ONE plain .zip (the captain chose a
// zip without a password, SCR-560) with `finco-datos.json` listing every file's path, size and sha256.
// The ledger travels as sqlite's own `backup` taken under the household's write locks, journal mode
// DELETE and checked with integrity_check, never as a raw copy of a file that may be mid-write. The export
// ends by READING THE ZIP BACK and comparing it with the household it came from.
import { backup } from "node:sqlite";
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { inventario, tomarHogar } from "./carpeta-de-uso.mjs";
import { abrirLedgerLectura } from "./ledger.mjs";
import { abrirZip, escribirZip } from "./datos-zip.mjs";
import {
  FORMATO, LIBRO, MANIFIESTO, abrirCopiaDeLibro, carpetaSincronizada, exigirCarpetasReales, falloDatos, huellaDeArchivo, huellaDelLibro,
  leerRegular, libroSano, listarHogar, migracionesDelLibro, perfilesAprendidos, versionDeFinco,
} from "./datos-hogar.mjs";

/** El nombre que propone el panel de guardar: `finco-datos-AAAA-MM-DD.zip` con el día del calendario local. */
export const nombreDelZip = (hoy) => `finco-datos-${hoy}.zip`;

const MENSAJE_ESCRITURA = "Otro proceso está escribiendo tus datos: espera a que termine y repite.";

/** El .zip no puede caer dentro de lo que se exporta: se leería a sí mismo. */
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

/** El libro, con el backup de sqlite, a un archivo de descarte: devuelve su ruta, lo que dice de sí y su huella de filas. */
async function libroParaExportar(raiz, descarte) {
  const origen = join(raiz, LIBRO);
  if (!existsSync(origen)) return null;
  const copia = join(descarte, "ledger.sqlite");
  const db = abrirLedgerLectura(origen);
  try { await backup(db, copia); } finally { db.close(); }
  const c = abrirCopiaDeLibro(copia);
  try {
    // El backup hereda el modo WAL del libro vivo; la copia viaja autosuficiente.
    if (c.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete") throw falloDatos("datos-libro-invalido", "No pude dejar el libro en un solo archivo.");
    if (!libroSano(c)) throw falloDatos("datos-libro-invalido", "Tu libro no pasó la comprobación de integridad: no exporto una copia dañada.");
    return { ruta: copia, migraciones: migracionesDelLibro(c), huella: huellaDelLibro(c), fecha: statSync(origen).mtime.toISOString() };
  } finally { c.close(); }
}

const CAMBIO = () => falloDatos("datos-cambio-en-curso", "Un archivo cambió mientras se exportaba: repite el export.");

/** Lee un archivo del hogar y comprueba que no cambió mientras se leía. */
function leerEstable(p) {
  const antes = lstatSync(p);
  const bytes = leerRegular(p);
  const despues = lstatSync(p);
  if (antes.size !== despues.size || antes.mtimeMs !== despues.mtimeMs || bytes.length !== antes.size) throw CAMBIO();
  return { bytes, st: antes };
}

/**
 * Exporta el hogar de `raiz` a `destino` (un .zip nuevo, o uno que la persona confirmó reemplazar). Devuelve
 * `{archivos, bytes, destino, igualesAlLibro, sincronizada, texto}`. No imprime nada y no nombra un archivo.
 * `ahora` y `antesDeRelear` existen para las pruebas. `yaBloqueado` lo pone quien ya tiene los candados del hogar
 * (la importación, que guarda este .zip y reemplaza bajo UNA exclusión); `sinReemplazar` se niega a pisar un .zip.
 */
export async function exportarDatos({ raiz, destino, ahora = new Date(), antesDeRelear = () => {}, sincroniza = carpetaSincronizada, yaBloqueado = false, sinReemplazar = false }) {
  raiz = realpathSync(raiz);
  const final = exigirDestinoFuera(raiz, destino);
  const sincronizada = sincroniza(final);
  let candado = null, desarmar = () => {};
  const descarte = mkdtempSync(join(tmpdir(), "finco-exportar-"));
  const temporal = join(dirname(final), `.${final.slice(dirname(final).length + 1)}.finco-${process.pid}`);
  try {
    if (!yaBloqueado) {
      try { ({ candado, desarmar } = tomarHogar([raiz], "datos.exportar")); }
      catch (e) { throw e.codigo === "carpeta-escritura-en-curso" ? falloDatos("datos-escritura-en-curso", MENSAJE_ESCRITURA) : e; }
    }
    exigirCarpetasReales(raiz);

    const libro = await libroParaExportar(raiz, descarte);
    const lista = listarHogar(raiz, inventario);
    lista.delete(LIBRO);
    // Primera pasada: la huella de cada archivo, sin retenerlo. La segunda lo lee al escribirlo y la comprueba.
    const archivos = [];
    const lecturas = new Map();
    const poner = (ruta, huella, bytes, leer, modo, mtimeMs) => {
      archivos.push({ ruta, bytes, sha256: huella });
      lecturas.set(ruta, { leer, modo, mtimeMs });
    };
    for (const ruta of [...lista.keys(), ...(libro ? [LIBRO] : [])].sort()) {
      if (ruta === LIBRO) {
        const bytes = readFileSync(libro.ruta);
        poner(ruta, huellaDeArchivo(bytes), bytes.length, () => readFileSync(libro.ruta), 0o600, ahora.getTime());
        continue;
      }
      const { bytes, st } = leerEstable(join(raiz, ruta));
      poner(ruta, huellaDeArchivo(bytes), bytes.length, () => leerEstable(join(raiz, ruta)).bytes, st.mode & 0o777, st.mtimeMs);
    }
    const perfiles = perfilesAprendidos(raiz);
    if (perfiles) poner("perfiles.json", huellaDeArchivo(perfiles), perfiles.length, () => perfiles, 0o644, ahora.getTime());
    // Un .zip sin nada bajo data/ no se importaría de vuelta: no se entrega un respaldo inservible.
    if (!archivos.some((a) => a.ruta.startsWith("data/"))) throw falloDatos("datos-nada-que-exportar", "Aún no hay datos que exportar.");

    const manifiesto = {
      formato: FORMATO,
      finco: { version: versionDeFinco(raiz) },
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
    escribirZip(temporal, [{ nombre: MANIFIESTO, bytes: textoManifiesto, modo: 0o644, mtimeMs: ahora.getTime() }, ...entradas]);

    antesDeRelear();
    const releido = relerExportado({ zip: temporal, raiz, libro, manifiesto, textoManifiesto });
    if (sinReemplazar) {
      try { linkSync(temporal, final); }
      catch (e) { throw e.code === "EEXIST" ? falloDatos("datos-destino-existe", "Ya hay un .zip con ese nombre: no lo piso.") : e; }
    } else renameSync(temporal, final);
    const bytes = archivos.reduce((s, a) => s + a.bytes, 0);
    return { ok: true, archivos: archivos.length, bytes, destino: final, sincronizada, igualesAlLibro: releido, texto: `${archivos.length} archivos, iguales a tu libro` };
  } finally {
    rmSync(temporal, { force: true });
    rmSync(descarte, { recursive: true, force: true });
    desarmar();
    candado?.liberar();
  }
}

/**
 * Relee el .zip recién escrito y lo compara con el hogar vivo: la lista de huellas entera, cada archivo del .zip contra
 * su huella, el inventario vivo (que no sobre, falte ni cambie nada, perfiles incluidos) y el libro vivo por una huella
 * de todas sus filas. Lanza si algo no es igual.
 */
function relerExportado({ zip, raiz, libro, manifiesto, textoManifiesto }) {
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
    // El hogar vivo sigue igual: ni un archivo de más, ni de menos, ni distinto, byte por byte.
    const vivos = listarHogar(raiz, inventario);
    vivos.delete(LIBRO);
    const enZip = new Map(esperados.filter((a) => a.ruta !== LIBRO && a.ruta !== "perfiles.json").map((a) => [a.ruta, a]));
    if (vivos.size !== enZip.size) throw CAMBIO();
    for (const [ruta, a] of enZip) {
      if (!vivos.has(ruta) || huellaDeArchivo(leerRegular(join(raiz, ruta))) !== a.sha256) throw CAMBIO();
    }
    const perfiles = perfilesAprendidos(raiz);
    const trae = esperados.find((a) => a.ruta === "perfiles.json");
    if (!!perfiles !== !!trae || (perfiles && huellaDeArchivo(perfiles) !== trae.sha256)) throw CAMBIO();
    if (!!libro !== existsSync(join(raiz, LIBRO))) throw CAMBIO();
    if (libro) {
      const vivo = abrirLedgerLectura(join(raiz, LIBRO));
      try { if (huellaDelLibro(vivo) !== libro.huella) throw falloDatos("datos-cambio-en-curso", "Tu libro cambió mientras se exportaba: repite el export."); }
      finally { vivo.close(); }
    }
    return true;
  } finally { z.cerrar(); }
}
