// «Exportar mis datos»: the household's data/, config/ and output/ in ONE plain .zip (the captain chose a
// zip without a password, SCR-560) with `finco-datos.json` listing every file's path, size and sha256.
// The ledger travels as a copy read through descriptors (`copiarLibroFijo`) under the household's write locks, put in
// journal mode DELETE and checked with integrity_check; sqlite never opens the live ledger. The .zip is written and READ
// BACK in a private temporary folder of this process, compared with the household it came from, and only then published
// into the folder the person approved (`publicarEnCarpeta`): the clear .zip never exists anywhere else.
import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, ftruncateSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { inventario, tomarHogar } from "./hogar-copia.mjs";
import { volumeWorkRoot } from "./volumen-estado.mjs";
import { raizHogar } from "./hogar-unidad.mjs";
import { cerrarRecibosPendientes, contextoDeHogar, exigirDestinosDelHogar, limiteDeLectura, tipoDeBytes, tipoDeclarado, verificarRecibosDelLibro, MAX_RECIBO_BYTES } from "./recibos-hogar.mjs";
import { MAXIMO_ARCHIVO, abrirZip, escribirZip } from "./datos-zip.mjs";
import {
  FORMATO, LIBRO, MANIFIESTO, abrirCopiaDeLibro, archivosIguales, carpetaSincronizada, copiarLibroFijo, exigirCarpetasReales, exigirNombresDeVuelta, exigirTamanos, falloDatos, huellaDeArchivo, huellaDelLibro,
  leerRegular, libroSano, listarHogar, migracionesDelLibro, perfilesAprendidos, versionDeFinco,
} from "./datos-hogar.mjs";

/** The name the save panel proposes: `finco-datos-YYYY-MM-DD.zip`, with the local calendar day. */
export const nombreDelZip = (hoy) => `finco-datos-${hoy}.zip`;

const MENSAJE_GRANDE = "Tus datos son demasiado grandes para exportarlos con seguridad en un .zip.";
const MENSAJE_ESCRITURA = "Otro proceso está escribiendo tus datos: espera a que termine y repite.";

/** The .zip cannot land inside what is exported: it would read itself. The accountant's package (`paquete-contador-disco.mjs`) keeps the same rule. */
export function exigirDestinoFuera(raiz, destino) {
  let carpeta;
  try { carpeta = realpathSync(dirname(destino)); } catch { throw falloDatos("datos-destino-invalido", "La carpeta donde guardar el .zip no existe."); }
  const real = join(carpeta, resolve(destino).slice(dirname(resolve(destino)).length + 1));
  for (const n of ["data", "config", "output"]) {
    const base = join(realpathSync(raiz), n);
    if (real === base || real.startsWith(base + sep)) throw falloDatos("datos-destino-dentro", "Guarda el .zip fuera de las carpetas de datos de finco.");
  }
  return real;
}

const existe = (p) => lstatSync(p, { throwIfNoEntry: false }) !== undefined;

/** The ledger, copied through descriptors into `descarte`: returns its path, its identity, what it says about itself and its row digest. */
function libroParaExportar(raiz, descarte, alPaso) {
  const origen = join(raiz, LIBRO);
  if (!existe(origen)) return null;
  const carpeta = join(descarte, "libro");
  mkdirSync(carpeta, { mode: 0o700 });
  const fijo = copiarLibroFijo(origen, raiz, carpeta, { alPaso });
  let libro;
  const c = abrirCopiaDeLibro(fijo.ruta);
  try {
    // A copy of a ledger in WAL mode brings its log; journal mode DELETE folds it in, so the copy travels self-sufficient.
    if (c.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !== "delete") throw falloDatos("datos-libro-invalido", "No pude dejar el libro en un solo archivo.");
    if (!libroSano(c)) throw falloDatos("datos-libro-invalido", "Tu libro no pasó la comprobación de integridad: no exporto una copia dañada.");
    libro = { ruta: fijo.ruta, dev: fijo.dev, ino: fijo.ino, migraciones: migracionesDelLibro(c), huella: huellaDelLibro(c), fecha: fijo.fecha.toISOString() };
  } finally { c.close(); }
  if (statSync(fijo.ruta).size > MAXIMO_ARCHIVO) throw falloDatos("datos-demasiado-grande", MENSAJE_GRANDE);
  return libro;
}

function CAMBIO() { return falloDatos("datos-cambio-en-curso", "Un archivo cambió mientras se exportaba: repite el export."); }
function DESTINO_CAMBIO() { return falloDatos("datos-destino-cambio", "Esa carpeta ya no es la que aprobaste. No guardo el .zip."); }

/** Reads a household file and checks that it did not change while being read. */
function leerEstable(p, raiz, limite = MAXIMO_ARCHIVO) {
  const antes = lstatSync(p);
  const bytes = leerRegular(p, limite, raiz);
  const despues = lstatSync(p);
  if (antes.size !== despues.size || antes.mtimeMs !== despues.mtimeMs || bytes.length !== antes.size) throw CAMBIO();
  return { bytes, st: antes };
}

/** The SHA-256 of a whole file read through `fd`, a piece at a time (a .zip may be larger than one buffer). */
function huellaDeDescriptor(fd) {
  const h = createHash("sha256"), trozo = Buffer.alloc(1 << 20);
  for (let pos = 0, n; (n = readSync(fd, trozo, 0, trozo.length, pos)) > 0; pos += n) h.update(trozo.subarray(0, n));
  return h.digest("hex");
}

/**
 * Exports the household of `raiz` to `destino` (a new .zip, or one the person confirmed replacing). Returns
 * `{archivos, bytes, destino, igualesAlLibro, sincronizada, texto}`. It prints nothing and names no file.
 * `ahora`, `antesDeRelear` and `ganchos` exist for tests (`ganchos.libro(paso)` from `copiarLibroFijo`, `ganchos.publicando(paso)`
 * from `publicarEnCarpeta`). `yaBloqueado` is set by whoever already holds the household locks (the import, which saves this
 * .zip and replaces under ONE exclusion); `sinReemplazar` refuses to overwrite a .zip; `carpetaAprobada` ({dev, ino}) is the
 * folder the caller checked itself (the import's `antes-de-importar`). `autorizada` is the cloud service (or `null`) the person
 * approved for the destination: if it now classifies differently the .zip is not written. `permitirSinDatos` is set only by the
 * import's safety copy: a household with settings or reports but no data/ still gets saved before it is replaced (a person's
 * export refuses it, as it could not be imported back). Nothing in it awaits: `publicarEnCarpeta` moves the working directory.
 */
export async function exportarDatos({ raiz, destino, ahora = new Date(), antesDeRelear = () => {}, ganchos = {}, sincroniza = carpetaSincronizada, yaBloqueado = false, sinReemplazar = false, carpetaAprobada, autorizada, permitirSinDatos = false }) {
  const instalacion = realpathSync(raiz);
  // The household may live in a generation behind a pointer; what stays with the installation is read from its own folder.
  raiz = raizHogar(instalacion);
  const final = exigirDestinoFuera(raiz, destino);
  const sincronizada = sincroniza(final);
  if (autorizada !== undefined && sincronizada !== autorizada) throw falloDatos("datos-destino-cambio", "Esa carpeta ya no es la que aprobaste (ahora se sincroniza distinto). No guardo el .zip.");
  // The approval is for THIS folder: the one at that place now, or the one the caller checked.
  const carpetaDestino = dirname(final), idDestino = statSync(carpetaDestino);
  if (carpetaAprobada && (carpetaAprobada.dev !== idDestino.dev || carpetaAprobada.ino !== idDestino.ino)) throw DESTINO_CAMBIO();
  let candado = null, desarmar = () => {}, entregado = null, enVuelo = null;
  // finco's own temporary folder (private to this user, 0700): the ledger copies and the clear .zip live only here until published.
  const descarte = mkdtempSync(join(volumeWorkRoot(instalacion, tmpdir()), "finco-exportar-"));
  try {
    if (!yaBloqueado) {
      try { ({ candado, desarmar } = tomarHogar([instalacion], "datos.exportar")); }
      catch (e) { throw e.codigo === "carpeta-escritura-en-curso" ? falloDatos("datos-escritura-en-curso", MENSAJE_ESCRITURA) : e; }
    }
    exigirCarpetasReales(raiz);
    // Under the lock, before the first effect: the household is still the generation this export chose and, for a shared book, every
    // file it will open is that generation's own and reached by no link.
    if (raizHogar(instalacion) !== raiz) throw CAMBIO();
    // What the household's recovery closed before a later failure: the copy is not handed over, but "nothing changed" would be false.
    let recuperado = 0;
    const pendiente = (e) => {
      if (e?.motivo === "recuperacion-sin-registro") return falloDatos("datos-recuperacion-sin-registro", "Cerré un recibo del libro compartido pero no pude anotarlo: no se entregó la copia. Repite la exportación.");
      if (e?.recuperado > 0 || recuperado > 0) return falloDatos("datos-recuperacion-parcial", "Cerré recibos del libro compartido pero no pude terminar: no se entregó la copia. Repite la exportación.");
      if (e?.motivo === "recibos-por-verificar" || e?.motivo === "hogar-fuera-de-raiz" || e?.motivo === "tipo-de-hogar-ilegible") return falloDatos("datos-recibo-pendiente", "Un recibo del libro compartido quedó a medias y no pude verificarlo. No se exportó nada.");
      return e;
    };
    let compartido = false, declarado = null, propio = null;
    try {
      propio = contextoDeHogar(instalacion);
      declarado = tipoDeclarado(propio.dirConfig);
      compartido = declarado === "libro-compartido";
      if (compartido) exigirDestinosDelHogar(propio);
    } catch (e) { throw pendiente(e); }
    const libro = libroParaExportar(raiz, descarte, ganchos.libro);
    // A shared book's save cut off between its commit and its receipt's name is closed before any file is listed, judged by the
    // fixed copy of the ledger this export just made and not by the live one; the whole set of receipts its expenses name must
    // then be in the household, or nothing is handed over.
    try {
      // The declaration is read again right before the first effect the closer may have: a kind that turned to finances while the
      // ledger was being copied leaves every staged file where it is.
      if (tipoDeclarado(propio.dirConfig) !== declarado) throw CAMBIO();
      recuperado = cerrarRecibosPendientes({ base: instalacion, dirDatos: join(raiz, "data"), dirConfig: join(raiz, "config"), completo: true, tipo: declarado, abrir: () => { if (!libro) throw new Error("sin-libro"); return abrirCopiaDeLibro(libro.ruta, { readOnly: true }); } });
    } catch (e) { throw pendiente(e); }
    // From here a failure still has to say that the household changed when the recovery closed something.
    try {
    const lista = listarHogar(raiz, inventario);
    lista.delete(LIBRO);
    // Same bounds and same names as the importer applies, checked BEFORE any file is read: finco never writes a zip it would refuse.
    exigirNombresDeVuelta([...lista.keys(), ...(libro ? [LIBRO] : [])]);
    exigirTamanos([...(libro ? [statSync(libro.ruta).size] : []), ...lista.values()]);
    // First pass: each file's digest, without keeping it. The second pass reads it again when writing and checks it.
    const archivos = [];
    const lecturas = new Map();
    let viaja = null;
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
      // A shared book's receipt and the declaration are read with their own caps, applied before anything is loaded: the generic cap
      // is for the household's other files.
      const limite = limiteDeLectura(ruta, compartido, MAXIMO_ARCHIVO);
      let leido;
      try { leido = leerEstable(join(raiz, ruta), raiz, limite); } catch (e) { throw limite !== MAXIMO_ARCHIVO && e?.codigo === "datos-demasiado-grande" ? pendiente(Object.assign(new Error("recibos-por-verificar"), { motivo: "recibos-por-verificar" })) : e; }
      const { bytes, st } = leido;
      if (ruta === "config/tipo-hogar.json") viaja = bytes;
      poner(ruta, huellaDeArchivo(bytes), bytes.length, () => leerEstable(join(raiz, ruta), raiz, limite).bytes, st.mode & 0o777, st.mtimeMs);
    }
    const perfiles = perfilesAprendidos(instalacion);
    if (perfiles) poner("perfiles.json", huellaDeArchivo(perfiles), perfiles.length, () => perfiles, 0o644, ahora.getTime());
    // The total that really travels: a profile that is the app's own does not, and the sizes read are the ones that count.
    exigirTamanos(archivos.map((a) => a.bytes));
    // The book's references are judged against the very manifest that is published, not against a second reading of each receipt.
    // The declaration that travels is the one this export judged under the lock; a file that changed since is refused.
    let tipoQueViaja = null;
    try { tipoQueViaja = viaja ? tipoDeBytes(viaja) : null; } catch { throw CAMBIO(); }
    if (tipoQueViaja !== declarado) throw CAMBIO();
    if (compartido) {
      const copia = abrirCopiaDeLibro(libro.ruta, { readOnly: true });
      try { verificarRecibosDelLibro(copia, null, (ruta, sha) => archivos.some((a) => a.ruta === `data/${ruta}` && a.sha256 === sha && a.bytes <= MAX_RECIBO_BYTES)); } catch (e) { throw pendiente(e); } finally { copia.close(); }
    }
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
    const entradas = archivos.map((a) => {
      const l = lecturas.get(a.ruta);
      const leer = () => { const b = l.leer(); if (huellaDeArchivo(b) !== a.sha256) throw CAMBIO(); return b; };
      return { nombre: a.ruta, bytes: leer, modo: l.modo, mtimeMs: l.mtimeMs };
    });
    const zip = join(descarte, "datos.zip");
    escribirZip(zip, [{ nombre: MANIFIESTO, bytes: textoManifiesto, modo: 0o644, mtimeMs: ahora.getTime() }, ...entradas]);

    antesDeRelear();
    const releido = relerExportado({ zip, raiz, instalacion, libro, manifiesto, textoManifiesto, descarte, compartido });
    publicarEnCarpeta({ zip, carpeta: carpetaDestino, id: idDestino, nombre: final.slice(carpetaDestino.length + 1), sincroniza, sincronizada, sinReemplazar, alPaso: ganchos.publicando });
    const bytes = archivos.reduce((s, a) => s + a.bytes, 0);
    // The delivery, what the recovery closed and the cleanup are three facts: the last two are set below, after the copy is out.
    return (entregado = { ok: true, archivos: archivos.length, bytes, destino: final, sincronizada, igualesAlLibro: releido, texto: archivosIguales(archivos.length, "a tu libro"), recuperado, limpieza: true, sinLiberar: false });
    } catch (e) { throw recuperado > 0 ? pendiente(e) : e; }
  } catch (e) { enVuelo = e; throw e;
  } finally {
    // Neither step may replace the outcome already decided (a delivered copy, or what the recovery closed): a step that fails is
    // recorded on that outcome as its own fact, and the lock is released before the exit hook is disarmed so a failed release
    // leaves the hook armed.
    let limpieza = true, liberado = true;
    try { rmSync(descarte, { recursive: true, force: true }); } catch { limpieza = false; }
    try { candado?.liberar(); desarmar(); } catch { liberado = false; }
    const destinoDelHecho = entregado ?? (enVuelo !== null && typeof enVuelo === "object" ? enVuelo : null);
    if (destinoDelHecho) {
      if (!limpieza) destinoDelHecho.limpieza = false;
      if (!liberado) destinoDelHecho.sinLiberar = true;
      if (!yaBloqueado && !entregado && (!limpieza || !liberado) && typeof destinoDelHecho.message === "string" && /^(datos|zip|carpeta|hogar|contador)-/.test(destinoDelHecho.codigo ?? "")) destinoDelHecho.message += " Quedó algo temporal de finco sin limpiar.";
      if (entregado && (!limpieza || !liberado)) entregado.texto += " La copia está entregada; quedó algo temporal de finco sin limpiar: no repitas la exportación.";
    }
  }
}

/**
 * Puts the finished, reread `zip` (in finco's temporary folder) into `carpeta` as `nombre`. Node has no openat: the one
 * folder reference it can hold is the working directory, which the kernel keeps by inode, like a descriptor. While it
 * points at the approved folder, the temporary is created there, renamed there and, on any failure, removed from there,
 * by relative names, wherever that folder's name has gone meanwhile. Before the temporary is placed, once it is placed
 * and once the .zip is published, the folder must still be at the place it had, be the same folder (`id`) and classify
 * as approved (`sincronizada`); otherwise the .zip is taken away and nothing is left there. It never awaits, so no other
 * code of this process runs with the moved working directory, and it puts the previous one back before returning.
 * `alPaso(paso)` exists for tests: `antes`, `colocado`, `publicado`, each just before its check. The accountant's package
 * publishes through it too.
 */
export function publicarEnCarpeta({ zip, carpeta, id, nombre, sincroniza, sincronizada, sinReemplazar, alPaso = () => {} }) {
  let previa = null;
  try { previa = process.cwd(); } catch { /* a working directory that no longer exists is not put back */ }
  const temporal = `.${nombre}.finco-${process.pid}-${randomUUID().slice(0, 8)}`;
  // `nuestro` is the inode of the .zip once it is in the folder: cleanup removes a name only while it still is that file.
  let nuestro = null, publicado = false;
  const quitarSiEsNuestro = (n) => {
    const st = lstatSync(n, { throwIfNoEntry: false });
    if (st && nuestro && st.ino === nuestro.ino && st.dev === nuestro.dev) unlinkSync(n);
  };
  try {
    try { process.chdir(carpeta); } catch { throw DESTINO_CAMBIO(); }
    const aqui = statSync(".");
    if (aqui.ino !== id.ino || aqui.dev !== id.dev) throw DESTINO_CAMBIO();
    // The place is judged as the kernel spells it (realpath(3) of "."), compared only with that same spelling.
    const lugar = realpathSync.native(".");
    if (realpathSync.native(carpeta) !== lugar) throw DESTINO_CAMBIO();
    const enSuSitio = (paso) => {
      alPaso(paso);
      let ahora = null, st = null;
      try { ahora = realpathSync.native("."); st = statSync(lugar); } catch { /* falls to the refusal below */ }
      if (ahora !== lugar || !st || st.ino !== aqui.ino || st.dev !== aqui.dev || sincroniza(join(carpeta, nombre)) !== sincronizada) throw DESTINO_CAMBIO();
    };

    enSuSitio("antes");
    try {
      // Same volume: one rename, so no partial .zip is ever in the folder. A rename keeps the inode, so it is known first.
      nuestro = lstatSync(zip);
      renameSync(zip, temporal);
    } catch (e) {
      if (e.code !== "EXDEV") throw e;
      // Another volume: a new file of the folder, written, synced, closed, then reopened and compared with the reread .zip
      // byte for byte. macOS's FAT drivers give an empty file one placeholder inode, and FSKit's gives it as well to a
      // descriptor open for writing, however much it wrote; only a lookup after close names the file's own number.
      const de = openSync(zip, constants.O_RDONLY);
      try {
        const a = openSync(temporal, "wx", 0o600);
        // The empty file's identity: what a lookup reports for it while it stays empty, on every file system.
        nuestro = fstatSync(a);
        try {
          const trozo = Buffer.alloc(1 << 20);
          for (let pos = 0, n; (n = readSync(de, trozo, 0, trozo.length, pos)) > 0; pos += n) {
            for (let w = 0; w < n;) w += writeSync(a, trozo, w, n - w);
          }
          fsyncSync(a);
        } catch (fallo) {
          // A write that failed (a full drive) leaves part of the clear .zip: emptied through its own descriptor, the file
          // is back to the identity it was created with, so the cleanup removes it.
          try { ftruncateSync(a, 0); } catch { /* the cleanup still tries the name */ }
          throw fallo;
        } finally { closeSync(a); }
        const copia = openSync(temporal, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const st = fstatSync(copia);
          if (!st.isFile()) throw falloDatos("datos-zip-distinto", "El .zip no quedó igual a tus datos: no lo uses.");
          // The file at this export's own random name, just written: from here the cleanup knows it by this lookup, taken
          // before its bytes are compared, so a copy that reads back wrong is removed too.
          nuestro = st;
          if (huellaDeDescriptor(copia) !== huellaDeDescriptor(de)) throw falloDatos("datos-zip-distinto", "El .zip no quedó igual a tus datos: no lo uses.");
        } finally { closeSync(copia); }
      } finally { closeSync(de); }
    }
    enSuSitio("colocado");
    if (sinReemplazar) {
      try { linkSync(temporal, nombre); }
      catch (e) { throw e.code === "EEXIST" ? falloDatos("datos-destino-existe", "Ya hay un .zip con ese nombre: no lo piso.") : e; }
      publicado = true;
      unlinkSync(temporal);
    } else {
      renameSync(temporal, nombre);
      publicado = true;
    }
    enSuSitio("publicado");
  } catch (e) {
    // Relative names: these act on the approved folder itself, wherever it is now. A .zip it replaced stays replaced.
    if (publicado) try { quitarSiEsNuestro(nombre); } catch { /* the error that brought us here is the one to report */ }
    throw e;
  } finally {
    if (nuestro) try { quitarSiEsNuestro(temporal); } catch { /* nothing more can be done from here */ }
    try { process.chdir(previa ?? tmpdir()); } catch { process.chdir(tmpdir()); }
  }
}

/**
 * Rereads the .zip just written and compares it with the live household: the whole fingerprint list, each file of the
 * .zip against its fingerprint, the live inventory (nothing extra, missing or changed, profiles included) and the live
 * ledger, copied again through descriptors: the same file, with the same digest of all its rows. Throws if anything differs.
 */
function relerExportado({ zip, raiz, instalacion, libro, manifiesto, textoManifiesto, descarte, compartido }) {
  const distinto = () => falloDatos("datos-zip-distinto", "El .zip no quedó igual a tus datos: no lo uses.");
  const z = abrirZip(zip);
  try {
    const porNombre = new Map(z.entradas.map((e) => [e.nombre, e]));
    const esperados = manifiesto.archivos;
    if (z.entradas.length !== esperados.length + 1 || !porNombre.has(MANIFIESTO)) throw distinto();
    if (!z.leer(porNombre.get(MANIFIESTO)).equals(textoManifiesto)) throw distinto();
    for (const a of esperados) {
      const e = porNombre.get(a.ruta);
      if (!e || e.bytes !== a.bytes || huellaDeArchivo(z.leer(e, limiteDeLectura(a.ruta, compartido, MAXIMO_ARCHIVO))) !== a.sha256) throw distinto();
    }
    // The live household is unchanged: no file more, none less, none different, byte by byte.
    const vivos = listarHogar(raiz, inventario);
    vivos.delete(LIBRO);
    const enZip = new Map(esperados.filter((a) => a.ruta !== LIBRO && a.ruta !== "perfiles.json").map((a) => [a.ruta, a]));
    if (vivos.size !== enZip.size) throw CAMBIO();
    for (const [ruta, a] of enZip) {
      if (!vivos.has(ruta) || huellaDeArchivo(leerRegular(join(raiz, ruta), limiteDeLectura(ruta, compartido, MAXIMO_ARCHIVO), raiz)) !== a.sha256) throw CAMBIO();
    }
    const perfiles = perfilesAprendidos(instalacion);
    const trae = esperados.find((a) => a.ruta === "perfiles.json");
    if (!!perfiles !== !!trae || (perfiles && huellaDeArchivo(perfiles) !== trae.sha256)) throw CAMBIO();
    if (!!libro !== existe(join(raiz, LIBRO))) throw CAMBIO();
    if (libro) {
      const carpeta = join(descarte, "relectura");
      mkdirSync(carpeta, { mode: 0o700 });
      const otra = copiarLibroFijo(join(raiz, LIBRO), raiz, carpeta);
      const cambio = () => falloDatos("datos-cambio-en-curso", "Tu libro cambió mientras se exportaba: repite el export.");
      if (otra.dev !== libro.dev || otra.ino !== libro.ino) throw cambio();
      const vivo = abrirCopiaDeLibro(otra.ruta);
      try { if (huellaDelLibro(vivo) !== libro.huella) throw cambio(); }
      finally { vivo.close(); }
    }
    return true;
  } finally { z.cerrar(); }
}
