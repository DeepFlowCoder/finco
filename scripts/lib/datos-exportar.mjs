// «Exportar mis datos»: the household's data/, config/ and output/ in ONE plain .zip (the captain chose a
// zip without a password, SCR-560) with `finco-datos.json` listing every file's path, size and sha256.
// The ledger travels as sqlite's own `backup` taken under the household's write locks, journal mode
// DELETE and checked with integrity_check, never as a raw copy of a file that may be mid-write. The export
// ends by READING THE ZIP BACK and comparing it with the household it came from.
import { backup } from "node:sqlite";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { inventario, tomarHogar } from "./carpeta-de-uso.mjs";
import { abrirLedgerLectura } from "./ledger.mjs";
import { abrirZip, escribirZip } from "./datos-zip.mjs";
import {
  FORMATO, LIBRO, MANIFIESTO, abrirCopiaDeLibro, carpetaSincronizada, conteosDelLibro, excluida, falloDatos, huellaDeArchivo,
  libroSano, listarHogar, migracionesDelLibro, perfilesAprendidos, versionDeFinco,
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

/** El libro, con el backup de sqlite, a un archivo de descarte: devuelve su ruta, sus bytes y lo que dice de sí. */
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
    return { ruta: copia, bytes: readFileSync(copia), migraciones: migracionesDelLibro(c), conteos: conteosDelLibro(c) };
  } finally { c.close(); }
}

/**
 * Exporta el hogar de `raiz` a `destino` (un .zip nuevo, o uno que la persona confirmó reemplazar). Devuelve
 * `{archivos, bytes, destino, igualesAlLibro, sincronizada, texto}`. No imprime nada y no nombra un archivo.
 * `hoy`/`ahora` existen para las pruebas; `antesDeRelear` deja a una prueba tocar el hogar entre escribir y releer.
 */
export async function exportarDatos({ raiz, destino, ahora = new Date(), antesDeRelear = () => {}, sincroniza = carpetaSincronizada }) {
  raiz = realpathSync(raiz);
  const final = exigirDestinoFuera(raiz, destino);
  const sincronizada = sincroniza(final);
  let candado = null, desarmar = () => {};
  const descarte = mkdtempSync(join(tmpdir(), "finco-exportar-"));
  const temporal = join(dirname(final), `.${final.slice(dirname(final).length + 1)}.finco-${process.pid}`);
  try {
    try { ({ candado, desarmar } = tomarHogar([raiz], "datos.exportar")); }
    catch (e) { throw e.codigo === "carpeta-escritura-en-curso" ? falloDatos("datos-escritura-en-curso", MENSAJE_ESCRITURA) : e; }

    const libro = await libroParaExportar(raiz, descarte);
    const lista = listarHogar(raiz, inventario);
    lista.delete(LIBRO);
    const archivos = [];
    const entradas = [];
    const poner = (ruta, bytes, modo, mtimeMs) => {
      archivos.push({ ruta, bytes: bytes.length, sha256: huellaDeArchivo(bytes) });
      entradas.push({ nombre: ruta, bytes, modo, mtimeMs });
    };
    for (const ruta of [...lista.keys(), ...(libro ? [LIBRO] : [])].sort()) {
      if (ruta === LIBRO) { poner(ruta, libro.bytes, 0o600, ahora.getTime()); continue; }
      const p = join(raiz, ruta);
      const antes = lstatSync(p);
      const bytes = readFileSync(p);
      const despues = lstatSync(p);
      // Un archivo que cambió mientras se leía no es una foto del hogar: se repite el export.
      if (antes.size !== despues.size || antes.mtimeMs !== despues.mtimeMs || bytes.length !== antes.size) throw falloDatos("datos-cambio-en-curso", "Un archivo cambió mientras se exportaba: repite el export.");
      poner(ruta, bytes, antes.mode & 0o777, antes.mtimeMs);
    }
    const perfiles = perfilesAprendidos(raiz);
    if (perfiles) poner("perfiles.json", perfiles, 0o644, ahora.getTime());
    if (!archivos.length) throw falloDatos("datos-nada-que-exportar", "Aún no hay datos que exportar.");

    const manifiesto = {
      formato: FORMATO,
      finco: { version: versionDeFinco(raiz) },
      libro: libro ? { migraciones: libro.migraciones.n, ultima: libro.migraciones.ultima } : null,
      creado_en: ahora.toISOString(),
      archivos,
    };
    const textoManifiesto = Buffer.from(`${JSON.stringify(manifiesto, null, 2)}\n`);
    mkdirSync(dirname(final), { recursive: true });
    escribirZip(temporal, [{ nombre: MANIFIESTO, bytes: textoManifiesto, modo: 0o644, mtimeMs: ahora.getTime() }, ...entradas]);

    antesDeRelear();
    const releido = relerExportado({ zip: temporal, raiz, libro, esperados: archivos });
    renameSync(temporal, final);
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
 * Relee el .zip recién escrito y lo compara con el hogar: cada archivo contra su huella y contra el archivo vivo,
 * y el libro contra el vivo por conteo de filas de cada tabla (sin leer un valor). Lanza si algo no es igual.
 */
function relerExportado({ zip, raiz, libro, esperados }) {
  const z = abrirZip(zip);
  try {
    const porNombre = new Map(z.entradas.map((e) => [e.nombre, e]));
    const manifiesto = JSON.parse(z.leer(porNombre.get(MANIFIESTO)).toString("utf8"));
    if (manifiesto.archivos.length !== esperados.length || z.entradas.length !== esperados.length + 1) throw falloDatos("datos-zip-distinto", "El .zip no quedó con los mismos archivos: no lo uses.");
    for (const a of esperados) {
      const e = porNombre.get(a.ruta);
      if (!e) throw falloDatos("datos-zip-distinto", "El .zip no quedó con los mismos archivos: no lo uses.");
      const bytes = z.leer(e);
      if (huellaDeArchivo(bytes) !== a.sha256) throw falloDatos("datos-zip-distinto", "El .zip no quedó igual a tus datos: no lo uses.");
      if (a.ruta === LIBRO || a.ruta === "perfiles.json" || excluida(a.ruta)) continue;
      // El hogar vivo sigue igual: el mismo archivo, byte por byte.
      if (huellaDeArchivo(readFileSync(join(raiz, a.ruta))) !== a.sha256) throw falloDatos("datos-cambio-en-curso", "Un archivo cambió mientras se exportaba: repite el export.");
    }
    if (libro) {
      const vivo = abrirLedgerLectura(join(raiz, LIBRO));
      try {
        const ahora = conteosDelLibro(vivo);
        if (JSON.stringify(ahora) !== JSON.stringify(libro.conteos)) throw falloDatos("datos-cambio-en-curso", "Tu libro cambió mientras se exportaba: repite el export.");
      } finally { vivo.close(); }
    }
    return true;
  } finally { z.cerrar(); }
}
