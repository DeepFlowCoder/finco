// Who resolved a card, kept in the household's own folder and never in the ledger: the ledger says a payment was marked or a
// category changed, not by whom through «Tus tarjetas». One small private file, newest first, capped, written inside the same
// write lock as the act it records (`app-local/app.mjs`). A file that cannot be read is «unknown», never an empty history:
// the page then says it does not know, instead of crediting nobody.
import { dirname, join } from "node:path";
import { retainedPath } from "./volumen-estado.mjs";
import { archivoSeguro } from "./version-restaurar.mjs";
import { leerBytesPrivados, escribirPrivado } from "./sesiones-disco.mjs";
import { preparar } from "./hogar-disco.mjs";

const TOPE_DE_HECHAS = 100;
// «libro-visto»: «Se ve bien» on an expense of a shared book, which the book itself does not record.
const TIPOS = Object.freeze(["pago", "categoria", "libro-visto"]);
const texto = (v, max = 200) => typeof v === "string" && v.length > 0 && v.length <= max;

const valida = (h) => h && typeof h === "object" && TIPOS.includes(h.tipo) && texto(h.id, 300) && texto(h.titulo) && texto(h.quien, 80)
  && texto(h.persona, 20) && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(h.en ?? "") && /^\d{4}-\d{2}-\d{2}$/.test(h.dia ?? "") && (h.marca === undefined || Number.isInteger(h.marca))
  && (h.regla === undefined || /^[0-9a-f]{16}$/.test(h.regla));

const archivoDe = (dir) => {
  const archivo = retainedPath(join(dir, "tarjetas-hechas.json"));
  archivoSeguro(dirname(archivo), "tarjetas-hechas.json");
  return archivo;
};

/** `{ok:true, hechas}` (a missing file is an empty history) or `{ok:false}` when it exists and cannot be trusted. `dir` is the household's own folder (the one holding `personas.json`). */
export function leerHechas(dir) {
  if (typeof dir !== "string") return { ok: false };
  try {
    const b = leerBytesPrivados(archivoDe(dir));
    if (b === null) return { ok: true, hechas: [] };
    const v = JSON.parse(b);
    return v?.version === 1 && Array.isArray(v.hechas) && v.hechas.every(valida) ? { ok: true, hechas: v.hechas } : { ok: false };
  } catch { return { ok: false }; }
}

/**
 * Adds one entry at the top. Returns false (and writes nothing) when the file is unreadable or the entry is malformed: a
 * damaged journal is not overwritten, so the person can still see what it held.
 */
export function anotarHecha(dir, entrada) {
  const previa = leerHechas(dir);
  if (!previa.ok || !valida(entrada)) return false;
  const sin = previa.hechas.filter((h) => !(h.tipo === entrada.tipo && h.id === entrada.id && h.marca === entrada.marca));
  try {
    const archivo = archivoDe(dir);
    preparar(dirname(archivo));
    escribirPrivado(archivo, `${JSON.stringify({ version: 1, hechas: [entrada, ...sin].slice(0, TOPE_DE_HECHAS) })}\n`);
    return true;
  } catch { return false; }
}

/** Takes the entry of a resolved card off the journal (its answer was undone). A journal that cannot be read is left as it is. */
export function quitarHecha(dir, { tipo, id }) {
  const previa = leerHechas(dir);
  if (!previa.ok) return false;
  const quedan = previa.hechas.filter((h) => !(h.tipo === tipo && h.id === id));
  if (quedan.length === previa.hechas.length) return true;
  try {
    const archivo = archivoDe(dir);
    escribirPrivado(archivo, `${JSON.stringify({ version: 1, hechas: quedan })}\n`);
    return true;
  } catch { return false; }
}
