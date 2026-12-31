// The receipts of a shared book as the household keeps them: `data/libro/recibos/<sha256>.<ext>`. A save stages a receipt as
// `.parcial-<sha256>.<ext>` (a name the household export leaves out) and gives it its own name after the expense that names it is
// committed. Whoever opens or copies the household closes a publication that was cut off here, under the household's write lock, so
// that what they see is the version before the save or the whole version after it.
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { abrirLedgerLectura } from "./ledger.mjs";

export const MAX_RECIBO_BYTES = 10 * 1024 * 1024;
const PARCIAL = /^\.parcial-([0-9a-f]{64})\.(pdf|jpg|png)$/;
export const hashDe = (b) => createHash("sha256").update(b).digest("hex");
const error = (motivo) => Object.assign(new Error(motivo), { motivo });
export const carpetaDeRecibos = (dirDatos) => join(dirDatos, "libro", "recibos");

/** Reads at most `max` bytes of a regular file the open itself did not follow a link to; the cap holds while it reads, not only at the size check. */
export function leerAcotado(ruta, max = MAX_RECIBO_BYTES) {
  let fd;
  try { fd = openSync(ruta, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch (e) {
    if (e?.code === "ELOOP") throw error("recibo-invalido");
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) throw error("recibo-invalido");
    const b = Buffer.alloc(max + 1);
    let n = 0, r;
    while (n < b.length && (r = readSync(fd, b, n, b.length - n, null)) > 0) n += r;
    if (n > max) throw error("recibo-invalido");
    return b.subarray(0, n);
  } finally { closeSync(fd); }
}

/** The staged receipts of a cut-off save, by file name. */
export function recibosPendientes(dirDatos) {
  try { return readdirSync(carpetaDeRecibos(dirDatos)).filter((n) => PARCIAL.test(n)); } catch (e) { if (e?.code === "ENOENT") return []; throw e; }
}

/** The bytes of a file when they hash to `sha`; null when it is absent, unreadable or another file. */
function conHuella(ruta, sha) {
  try { const b = leerAcotado(ruta); return hashDe(b) === sha ? b : null; } catch { return null; }
}

/**
 * Closes every cut-off publication; the caller holds the household's write lock. A staged receipt whose expense is in the ledger
 * takes its name; one that duplicates a verified receipt in place goes; one whose ledger was read and holds no such expense goes.
 * Anything else (an unreadable ledger or staged file, a different file under the final name) is kept as it is, because it may be
 * the only copy, and the call fails with `recibos-por-verificar`: nothing is guessed.
 */
export function cerrarRecibosPendientes(dirDatos, rutaLibro) {
  const nombres = recibosPendientes(dirDatos);
  if (!nombres.length) return 0;
  let db = null;
  try { db = abrirLedgerLectura(rutaLibro); } catch { db = null; }
  // true or false only when the ledger answered; null when it could not be read, which proves nothing.
  const hayGasto = (sha) => { try { return Boolean(db?.prepare("SELECT 1 FROM lc_gasto WHERE recibo_sha256 = ?").get(sha)) || (db ? false : null); } catch { return null; } };
  let sinCerrar = 0;
  try {
    for (const nombre of nombres) {
      const [, sha, ext] = PARCIAL.exec(nombre);
      const parcial = join(carpetaDeRecibos(dirDatos), nombre), destino = join(carpetaDeRecibos(dirDatos), `${sha}.${ext}`);
      const usado = hayGasto(sha);
      if (usado === false) rmSync(parcial, { force: true });
      else if (usado === true && conHuella(destino, sha)) rmSync(parcial, { force: true });
      else if (usado === true && !existe(destino) && conHuella(parcial, sha)) renameSync(parcial, destino);
      else sinCerrar++;
    }
  } finally { db?.close(); }
  if (sinCerrar) throw error("recibos-por-verificar");
  return nombres.length;
}
const existe = (ruta) => { try { lstatSync(ruta); return true; } catch (e) { if (e?.code === "ENOENT") return false; throw e; } };
