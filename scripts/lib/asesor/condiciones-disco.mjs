// The disk side of the conditions the person confirmed: `data/asesor/condiciones-confirmadas.json`, next to the advisor's log. It belongs
// to this installation (the Claude account is the Mac's, not the household's), so it stays with `data/asesor/` (`esRetenido`) and never
// travels with an export. The record says WHEN and on WHICH wording; it cannot say the setting is off, and the screen never claims so.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { retainedPath } from "../volumen-estado.mjs";
import { permisoDeLibro } from "../confinamiento.mjs";
import { DIR_BITACORA_DEFAULT } from "./bitacora-disco.mjs";
import { estadoDeLaConfirmacion, registroDeConfirmacion } from "./condiciones.mjs";

const ARCHIVO_DE_CONDICIONES = "condiciones-confirmadas.json";

function dirDelArbol(dir) {
  const p = permisoDeLibro(retainedPath(dir ?? DIR_BITACORA_DEFAULT));
  return p.ok ? p.resuelta : null;
}

/** `{estado, fecha}`: «sin-confirmar», «confirmada», «texto-nuevo» or «ilegible». A folder outside the tree reads as «ilegible». */
export function leerConfirmacion(dir) {
  const d = dirDelArbol(dir);
  if (!d) return { estado: "ilegible", fecha: null };
  let texto;
  try { texto = readFileSync(join(d, ARCHIVO_DE_CONDICIONES), "utf8"); } catch (e) {
    return e.code === "ENOENT" ? { estado: "sin-confirmar", fecha: null } : { estado: "ilegible", fecha: null };
  }
  return estadoDeLaConfirmacion(texto);
}

/** Writes the record (0600 in a 0700 folder) with one rename, so a cut write never leaves half a file. `{ok}` or `{ok:false}`. */
export function guardarConfirmacion(dir, fecha) {
  const d = dirDelArbol(dir);
  if (!d) return { ok: false };
  const final = join(d, ARCHIVO_DE_CONDICIONES), tmp = `${final}.${process.pid}.nuevo`;
  try {
    mkdirSync(d, { recursive: true, mode: 0o700 });
    const fd = openSync(tmp, "wx", 0o600);
    try { writeSync(fd, registroDeConfirmacion(fecha)); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, final);
    return { ok: true };
  } catch { rmSync(tmp, { force: true }); return { ok: false }; }
}
