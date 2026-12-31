// The act behind «Tus datos» in Tu registro: what the screen says when the app opens after an import: the record `importarDatos` left in
// data/ultima-importacion.json. Counts and sentences only, never a file name or a value.
import { readFileSync } from "node:fs";
import { REGISTRO_DE_IMPORTACION } from "../datos-hogar.mjs";
import { copiasDelHogar, hogarEnUso } from "../datos-importar.mjs";
import { rutaHogar } from "../hogar-unidad.mjs";
import { comprobarEspacio } from "../volumen-espacio.mjs";

/**
 * How many earlier households the disk still keeps: a number, or `null` when it could not be read (never taken as zero).
 * An install without a pointer, or one whose import waits to be closed, offers none: that is a real zero, not a failed read.
 */
export function copiasQueQuedan(raiz) {
  if (!raiz) return null;
  try { return copiasDelHogar({ raiz }).copias; } catch (e) { return e?.codigo === "hogar-sin-puntero" || e?.codigo === "datos-recuperacion-pendiente" ? 0 : null; }
}

/** The record of the last import, or `null` when there is none readable with the expected shape. */
export function leerImportacion(raiz) {
  if (!raiz) return null;
  let r;
  try { r = JSON.parse(readFileSync(rutaHogar(REGISTRO_DE_IMPORTACION, raiz), "utf8")); } catch { return null; }
  if (r?.formato !== 1 || !Number.isSafeInteger(r.archivos) || !Number.isSafeInteger(r.bytes) || r.iguales !== true || !Number.isFinite(Date.parse(r.importado_en))) return null;
  return {
    importado_en: r.importado_en, origen: r.origen === "zip" ? "zip" : "carpeta", archivos: r.archivos, bytes: r.bytes,
    migrado: r.migrado?.de && r.migrado?.a ? { de: String(r.migrado.de).slice(0, 4), a: String(r.migrado.a).slice(0, 4) } : null,
    guardado: typeof r.antes === "string",
    falta: Array.isArray(r.falta) ? r.falta.filter((t) => typeof t === "string").slice(0, 8).map((t) => t.slice(0, 300)) : [],
  };
}

/**
 * Does the household hold something the person made? It is the importer's own judge (`hogarEnUso`), so the welcome of
 * «Tu registro» and the import's second «sí» never disagree. Without a root, or when the judge cannot read the household,
 * it answers `false`: a doubt keeps the plain welcome.
 */
export function hogarConDatos(raiz) {
  if (!raiz) return false;
  try { return !hogarEnUso(raiz).vacio; } catch { return false; }
}

/** «Comprobar si cabe en el volumen cifrado»: sizes only (`comprobarEspacio` writes nothing). A household it cannot read says so instead of guessing. */
export function comprobarVolumen(raiz) {
  try { return comprobarEspacio({ raiz }); } catch { return { veredicto: "no-se-pudo" }; }
}
