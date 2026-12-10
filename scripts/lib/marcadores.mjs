// marcadores — la lista PRIVADA de marcadores (nombre, correos, pareja, otros proyectos) y cómo se
// busca en un texto. Puro: no toca disco ni git. Lo usan el exportador (repo privado) y el pre-push
// (los dos repos), por eso vive aparte de `exportar-publico.mjs`, que no viaja a la copia pública.
//
// LEAK-SAFE: nada de lo que devuelve este módulo contiene el texto de un marcador ni de una línea
// escaneada, sólo rutas, números de línea y conteos.

import { join } from "node:path";

/** Quita acentos y pasa a minúsculas: «Ágata» y «agata» son el mismo marcador. */
const plegar = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Lee la lista privada. Una línea por marcador; `#` abre un comentario. Un marcador es una palabra
 * ENTERA (un marcador «Ana» no acusa a «banana»); con prefijo `~` es una subcadena.
 * @param {string} texto
 * @returns {{ regex: RegExp, entero: boolean }[]}
 */
export function leerMarcadores(texto) {
  const salida = [];
  for (const cruda of String(texto).split("\n")) {
    const linea = cruda.trim();
    if (!linea || linea.startsWith("#")) continue;
    const subcadena = linea.startsWith("~");
    const palabra = plegar(subcadena ? linea.slice(1).trim() : linea);
    if (!palabra) continue;
    const cuerpo = escapar(palabra);
    salida.push({
      entero: !subcadena,
      regex: new RegExp(subcadena ? cuerpo : `(?<![\\p{L}\\p{N}])${cuerpo}(?![\\p{L}\\p{N}])`, "u"),
    });
  }
  return salida;
}

/**
 * Números de línea (1-based) donde aparece algún marcador. Sólo líneas, jamás el texto.
 * @param {string} texto
 * @param {{ regex: RegExp }[]} marcadores
 */
export function lineasConMarcador(texto, marcadores) {
  const lineas = [];
  String(texto).split("\n").forEach((l, i) => {
    const p = plegar(l);
    if (marcadores.some((m) => m.regex.test(p))) lineas.push(i + 1);
  });
  return lineas;
}

/** ¿El nombre de la ruta mismo delata un marcador? */
export const rutaConMarcador = (ruta, marcadores) => lineasConMarcador(ruta, marcadores).length > 0;

/** Dónde vive por omisión la lista privada: fuera de todo repo, de modo que ninguna versión la publica. */
export const rutaListaPorOmision = (env, casa) =>
  join(env.XDG_CONFIG_HOME || join(casa, ".config"), "finco", "marcadores-publicos.txt");
