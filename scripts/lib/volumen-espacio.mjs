// «Tus datos»: would the household fit in the encrypted volume? A check that reads sizes and nothing else: it opens no file, takes
// no lock, mounts nothing and writes nothing, so it can run on any install at any time. It reports counts and bytes, never a name.
import { lstatSync, readdirSync, statfsSync } from "node:fs";
import { join, resolve } from "node:path";
import { CARPETAS_DEL_HOGAR, raizHogar } from "./hogar-unidad.mjs";
import { encryptedEntry } from "./hogar-retenido.mjs";
import { TAMANO_POR_DEFECTO } from "./volumen-hogar.mjs";
import { volumenActivo } from "./volumen-estado.mjs";

const MARGEN_MINIMO = 256 * 1024 * 1024;

/** The volume's size in bytes, from the same «64g» the creation passes to diskutil. */
const tamanoDelVolumen = (texto = TAMANO_POR_DEFECTO) => Number(/^(\d+)g$/.exec(texto)?.[1]) * 1024 ** 3;

const tipo = (ruta) => { try { return lstatSync(ruta); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

// A link is counted as one entry and never followed: the move copies a link as a link, and following one could leave the household.
function medir(ruta, cuenta) {
  const t = tipo(ruta);
  if (t === null) return;
  if (t.isDirectory()) {
    cuenta.carpetas += 1;
    for (const n of readdirSync(ruta)) medir(join(ruta, n), cuenta);
  } else { cuenta.archivos += 1; if (t.isFile()) cuenta.bytes += t.size; }
}

/** What would travel: data/, config/ and output/ of the household, plus the entries of data/ that stay with the install and enter the volume. */
function inventario(raiz) {
  const cuenta = { archivos: 0, carpetas: 0, bytes: 0 };
  const hogar = raizHogar(raiz);
  for (const c of CARPETAS_DEL_HOGAR) medir(join(hogar, c), cuenta);
  if (hogar !== raiz) {
    for (const n of tipo(join(raiz, "data"))?.isDirectory() ? readdirSync(join(raiz, "data")) : []) {
      if (encryptedEntry(`data/${n}`) !== null) medir(join(raiz, "data", n), cuenta);
    }
    medir(join(raiz, "data", "hogar", "personas.json"), cuenta);
  }
  return cuenta;
}

/**
 * Whether the household would fit. `libre(ruta)` is the bytes available to this user on the disk that holds `ruta`.
 * The verdicts: `ya-en-volumen`, `cabe`, `no-cabe-en-el-volumen` (bigger than the volume's declared size) and
 * `no-cabe-en-el-disco` (the disk could not hold the copy while the plain household still stands).
 */
export function comprobarEspacio({ raiz, libre = (ruta) => { const f = statfsSync(ruta); return f.bavail * f.bsize; } }) {
  raiz = resolve(raiz);
  const volumen = tamanoDelVolumen();
  if (volumenActivo(raiz)) return { veredicto: "ya-en-volumen", volumen };
  const { archivos, carpetas, bytes } = inventario(raiz);
  const necesita = bytes + Math.max(MARGEN_MINIMO, Math.ceil(bytes * 0.1));
  const enDisco = libre(raiz);
  const veredicto = necesita > volumen ? "no-cabe-en-el-volumen" : necesita > enDisco ? "no-cabe-en-el-disco" : "cabe";
  return { veredicto, archivos, carpetas, bytes, necesita, volumen, libre: enDisco };
}
