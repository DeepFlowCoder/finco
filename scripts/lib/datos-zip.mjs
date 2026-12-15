// A minimal zip writer and reader on node:zlib alone (no npm package: AGENTS.md «cero dependencias npm»).
// Only what the data export needs: regular files and folders, stored or deflated, UTF-8 names, no
// encryption (the captain chose a plain zip, SCR-560 question 2) and no zip64 (a file or a total over
// 4 GiB, or 65 535 entries, is refused instead of written in a form other tools may misread).
// It judges nothing about WHAT is inside: names are parsed and handed back untouched, and
// `datos-importar.mjs` decides what is acceptable.
import { closeSync, constants, fstatSync, openSync, readSync, writeSync } from "node:fs";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export const LIMITE_ZIP = 0xFFFFFFFF;
export const MAXIMO_ENTRADAS = 0xFFFF;
/** One entry is held whole in memory while it is read or written, so one entry is bounded; the total is the caller's limit. */
export const MAXIMO_ARCHIVO = 1 << 30;
/** The most a household may expand to, on export and on import alike: finco never writes a zip it would refuse. */
export const MAXIMO_TOTAL = 8 * 2 ** 30;
/** The central directory is read whole, so it is bounded before it is allocated. */
const MAXIMO_CENTRAL = 64 * 2 ** 20;
const FIRMA_LOCAL = 0x04034b50;
const FIRMA_CENTRAL = 0x02014b50;
const FIRMA_FIN = 0x06054b50;
const FIRMA_FIN64 = 0x07064b50;
const UTF8 = 0x0800;
const CIFRADO = 0x0001;
export const S_IFMT = 0o170000;
export const S_IFREG = 0o100000;
export const S_IFDIR = 0o040000;
export const S_IFLNK = 0o120000;

export const falloZip = (codigo, texto) => Object.assign(new Error(texto), { codigo });

/** DOS date and time of an instant, in local time as the format has it; years before 1980 clamp to 1980. */
function fechaDos(ms) {
  const d = new Date(ms);
  if (d.getFullYear() < 1980) return { hora: 0, dia: (1 << 5) | 1 };
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dia = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { hora, dia };
}

const cabecera = (tam) => Buffer.alloc(tam);

/**
 * Writes `entradas` ({nombre, bytes, modo, mtimeMs}) to `destino`, which must not exist. A name that ends in
 * `/` is a folder. Returns the entries as they were written, with their offsets and crc, so a caller can
 * compare them with what it reads back.
 */
export function escribirZip(destino, entradas, { alCrear = () => {} } = {}) {
  if (entradas.length > MAXIMO_ENTRADAS) throw falloZip("zip-demasiados", "Son demasiados archivos para un .zip.");
  const fd = openSync(destino, "wx", 0o600);
  alCrear();
  const escritas = [];
  let posicion = 0;
  const poner = (b) => { let n = 0; while (n < b.length) n += writeSync(fd, b, n, b.length - n); posicion += b.length; };
  try {
    for (const e of entradas) {
      const nombre = Buffer.from(e.nombre, "utf8");
      const esDir = e.nombre.endsWith("/");
      // `bytes` may be a function: the file is read when its turn comes, so the whole household is never held at once.
      const bytes = esDir ? Buffer.alloc(0) : typeof e.bytes === "function" ? e.bytes() : e.bytes;
      if (bytes.length > MAXIMO_ARCHIVO) throw falloZip("zip-grande", "Los datos son demasiado grandes para un .zip (más de 4 GB).");
      const comprimido = esDir ? bytes : deflateRawSync(bytes);
      // Stored when deflate does not help (PDFs, already compressed files): the reader gets the same bytes either way.
      const metodo = !esDir && comprimido.length < bytes.length ? 8 : 0;
      const datos = metodo === 8 ? comprimido : bytes;
      if (bytes.length > MAXIMO_ARCHIVO || bytes.length > LIMITE_ZIP || datos.length > LIMITE_ZIP || posicion + datos.length + nombre.length + 30 > LIMITE_ZIP) {
        throw falloZip("zip-grande", "Los datos son demasiado grandes para un .zip (más de 4 GB).");
      }
      const { hora, dia } = fechaDos(e.mtimeMs ?? 0);
      const crc = esDir ? 0 : crc32(bytes);
      const h = cabecera(30);
      h.writeUInt32LE(FIRMA_LOCAL, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(UTF8, 6); h.writeUInt16LE(metodo, 8);
      h.writeUInt16LE(hora, 10); h.writeUInt16LE(dia, 12); h.writeUInt32LE(crc, 14);
      h.writeUInt32LE(datos.length, 18); h.writeUInt32LE(bytes.length, 22); h.writeUInt16LE(nombre.length, 26); h.writeUInt16LE(0, 28);
      const offset = posicion;
      poner(h); poner(nombre); poner(datos);
      escritas.push({ nombre: e.nombre, bytes: bytes.length, comprimido: datos.length, crc, metodo, modo: e.modo, hora, dia, offset });
    }
    const inicioCentral = posicion;
    for (const e of escritas) {
      const nombre = Buffer.from(e.nombre, "utf8");
      // A caller that passes a file type in `modo` (a test building a hostile zip) gets exactly that type.
      const tipo = (e.modo & S_IFMT) || (e.nombre.endsWith("/") ? S_IFDIR : S_IFREG);
      const c = cabecera(46);
      c.writeUInt32LE(FIRMA_CENTRAL, 0); c.writeUInt16LE((3 << 8) | 20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(UTF8, 8);
      c.writeUInt16LE(e.metodo, 10); c.writeUInt16LE(e.hora, 12); c.writeUInt16LE(e.dia, 14); c.writeUInt32LE(e.crc, 16);
      c.writeUInt32LE(e.comprimido, 20); c.writeUInt32LE(e.bytes, 24); c.writeUInt16LE(nombre.length, 28);
      c.writeUInt32LE(((tipo | (e.modo & 0o7777)) << 16) >>> 0, 38); c.writeUInt32LE(e.offset, 42);
      poner(c); poner(nombre);
    }
    const tamCentral = posicion - inicioCentral;
    const f = cabecera(22);
    f.writeUInt32LE(FIRMA_FIN, 0); f.writeUInt16LE(escritas.length, 8); f.writeUInt16LE(escritas.length, 10);
    f.writeUInt32LE(tamCentral, 12); f.writeUInt32LE(inicioCentral, 16);
    poner(f);
  } finally { closeSync(fd); }
  return escritas;
}

function leerEn(fd, offset, largo) {
  const b = Buffer.alloc(largo);
  let n = 0;
  while (n < largo) {
    const r = readSync(fd, b, n, largo - n, offset + n);
    if (r === 0) throw falloZip("zip-invalido", "El .zip está cortado o dañado.");
    n += r;
  }
  return b;
}

/**
 * Opens a zip and reads its central directory. Returns `{entradas, leer, cerrar}`; `leer(entrada)` inflates one
 * entry and checks its size and crc, so a damaged entry never reaches the caller as bytes.
 */
export function abrirZip(ruta) {
  // The type is read from the descriptor that is actually read, and a link or a pipe is never opened.
  const fd = openSync(ruta, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw falloZip("zip-invalido", "El archivo no es un .zip.");
    const tam = st.size;
    if (tam < 22) throw falloZip("zip-invalido", "El archivo no es un .zip.");
    const cola = leerEn(fd, Math.max(0, tam - 22 - 0xFFFF), Math.min(tam, 22 + 0xFFFF));
    let fin = -1;
    for (let i = cola.length - 22; i >= 0; i--) if (cola.readUInt32LE(i) === FIRMA_FIN) { fin = i; break; }
    if (fin < 0) throw falloZip("zip-invalido", "El archivo no es un .zip.");
    if (fin >= 20 && cola.readUInt32LE(fin - 20) === FIRMA_FIN64) throw falloZip("zip-grande", "Este .zip usa un formato para archivos de más de 4 GB, que finco no lee.");
    const cuantas = cola.readUInt16LE(fin + 10);
    const tamCentral = cola.readUInt32LE(fin + 12);
    const inicioCentral = cola.readUInt32LE(fin + 16);
    if (cuantas === 0xFFFF && tamCentral === 0xFFFFFFFF) throw falloZip("zip-grande", "Este .zip usa un formato para archivos de más de 4 GB, que finco no lee.");
    if (tamCentral > MAXIMO_CENTRAL) throw falloZip("zip-grande", "La lista de archivos de este .zip es demasiado grande para leerla con seguridad.");
    if (inicioCentral + tamCentral > tam) throw falloZip("zip-invalido", "El .zip está cortado o dañado.");
    const central = leerEn(fd, inicioCentral, tamCentral);
    const entradas = [];
    let p = 0;
    for (let i = 0; i < cuantas; i++) {
      if (p + 46 > central.length || central.readUInt32LE(p) !== FIRMA_CENTRAL) throw falloZip("zip-invalido", "El .zip está cortado o dañado.");
      const flags = central.readUInt16LE(p + 8);
      const lNombre = central.readUInt16LE(p + 28), lExtra = central.readUInt16LE(p + 30), lComentario = central.readUInt16LE(p + 32);
      if (p + 46 + lNombre > central.length) throw falloZip("zip-invalido", "El .zip está cortado o dañado.");
      const anfitrion = central.readUInt16LE(p + 4) >> 8;
      const atributos = central.readUInt32LE(p + 38);
      const nombreCrudo = central.subarray(p + 46, p + 46 + lNombre);
      entradas.push({
        // A name that is not valid UTF-8 is read lossily here and refused by the importer's name check (U+FFFD).
        nombre: nombreCrudo.toString("utf8"), cifrada: (flags & CIFRADO) !== 0,
        metodo: central.readUInt16LE(p + 10), crc: central.readUInt32LE(p + 16),
        comprimido: central.readUInt32LE(p + 20), bytes: central.readUInt32LE(p + 24),
        offset: central.readUInt32LE(p + 42),
        // Only a Unix-made entry (host 3) or a macOS-made one (host 19) carries a mode; a DOS-made one is a plain file unless it says it is a folder.
        modo: anfitrion === 3 || anfitrion === 19 ? (atributos >>> 16) : null,
        dosDir: (atributos & 0x10) !== 0,
      });
      p += 46 + lNombre + lExtra + lComentario;
    }
    const leer = (e) => {
      if (e.bytes > MAXIMO_ARCHIVO) throw falloZip("zip-grande", "Un archivo del .zip es demasiado grande para leerlo con seguridad.");
      if (e.comprimido > MAXIMO_ARCHIVO) throw falloZip("zip-grande", "Un archivo del .zip es demasiado grande para leerlo con seguridad.");
      if (e.cifrada) throw falloZip("zip-cifrado", "Este .zip tiene contraseña, y finco no lo abre.");
      if (e.metodo !== 0 && e.metodo !== 8) throw falloZip("zip-metodo", "Este .zip usa una compresión que finco no lee.");
      const h = leerEn(fd, e.offset, 30);
      if (h.readUInt32LE(0) !== FIRMA_LOCAL) throw falloZip("zip-invalido", "El .zip está cortado o dañado.");
      const inicio = e.offset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
      if (inicio + e.comprimido > tam) throw falloZip("zip-invalido", "El .zip está cortado o dañado.");
      const crudo = leerEn(fd, inicio, e.comprimido);
      let bytes;
      try { bytes = e.metodo === 8 ? inflateRawSync(crudo, { maxOutputLength: Math.max(1, e.bytes) }) : crudo; }
      catch { throw falloZip("zip-invalido", "El .zip está cortado o dañado."); }
      if (bytes.length !== e.bytes || crc32(bytes) !== e.crc) throw falloZip("zip-invalido", "El .zip está cortado o dañado.");
      return bytes;
    };
    return { entradas, leer, cerrar: () => closeSync(fd) };
  } catch (e) { closeSync(fd); throw e; }
}
