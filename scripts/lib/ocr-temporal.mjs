// ocr-temporal — where the OCR lane keeps the page images of a statement while it reads, and who cleans up.
//
// The app ends a read that runs too long with SIGKILL, which runs no `finally`, so a `finally` alone cannot
// be what removes the page images of a statement. Three rules make the folder safe whoever ends the read:
//   · the folders live inside ONE parent that this user owns at 0700, checked on every use (a parent that
//     is a symlink, not ours or open to others is refused, never reused);
//   · the files a reader writes are 0600 (the reader runs under umask 077);
//   · each folder carries the pid of the process that made it, so any later start (the app's, or the next
//     read) removes the folders whose process is gone. A folder of a live process is never touched.

import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DIA_MS = 24 * 60 * 60 * 1000;
const NOMBRE = /^(leer|recorte)-(\d+)-/;

function err(codigo, mensaje) {
  const e = new Error(mensaje);
  e.codigo = codigo;
  return e;
}

/** Parent of every OCR folder of this user. `base` is only for tests. */
export const raizTemporalOcr = (base = tmpdir()) => join(base, `fc-ocr-${process.getuid()}`);

/**
 * Creates the parent when missing and refuses it when it is not ours alone (`lstat` reports a symlink as not a
 * directory, so a link is refused by the directory check). A real directory owned by this
 * user with wider modes is tightened (a former run or a umask left it open); anything else is refused.
 */
function asegurarRaiz(base) {
  const raiz = raizTemporalOcr(base);
  mkdirSync(raiz, { mode: 0o700, recursive: true });
  const st = lstatSync(raiz);
  if (!st.isDirectory() || st.uid !== process.getuid()) {
    throw err("ocr-temporal-ajeno", "la carpeta temporal de lectura no es solo tuya: no se leyó nada");
  }
  if (st.mode & 0o077) chmodSync(raiz, 0o700);
  return raiz;
}

/** A new private folder for one read. `tipo` is `leer` or `recorte`. */
export function crearTemporalOcr(tipo = "leer", base = tmpdir()) {
  return mkdtempSync(join(asegurarRaiz(base), `${tipo}-${process.pid}-`));
}

/** Runs `fn` with umask 077 so the files a reader writes are 0600, and restores the previous umask. */
export function conArchivosPrivados(fn) {
  const previo = process.umask(0o077);
  try { return fn(); } finally { process.umask(previo); }
}

const vivo = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};

/**
 * Removes the folders whose process is gone, and any folder older than a day (a pid can be reused). Never
 * throws: a sweep that cannot finish leaves its folders for the next one.
 * @returns {number} folders removed
 */
export function barrerTemporalesOcr({ base = tmpdir(), ahora = Date.now() } = {}) {
  let quitados = 0;
  try {
    const raiz = raizTemporalOcr(base);
    const st = lstatSync(raiz);
    if (!st.isDirectory() || st.uid !== process.getuid()) return 0;
    for (const nombre of readdirSync(raiz)) {
      const ruta = join(raiz, nombre);
      try {
        const m = NOMBRE.exec(nombre);
        const viejo = ahora - statSync(ruta).mtimeMs > DIA_MS;
        if (m && vivo(Number(m[2])) && !viejo) continue;
        if (!m && !viejo) continue;
        rmSync(ruta, { recursive: true, force: true });
        quitados++;
      } catch { /* the next sweep tries again */ }
    }
  } catch { /* no parent yet, or not readable */ }
  return quitados;
}
