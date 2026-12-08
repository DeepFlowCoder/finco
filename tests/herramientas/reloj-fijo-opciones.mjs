// reloj-fijo-opciones — el valor de NODE_OPTIONS que precarga `reloj-fijo.mjs` en los procesos hijos.
// La ruta viaja como URL: node parte NODE_OPTIONS por espacios, y una copia de trabajo bajo una ruta
// con espacio (p. ej. «Application Support») rompía `--import <ruta>` con «Cannot find module».
import { pathToFileURL, fileURLToPath } from "node:url";

export const RELOJ_FIJO = fileURLToPath(new URL("./reloj-fijo.mjs", import.meta.url));

export function nodeOptionsConRelojFijo(previas = process.env.NODE_OPTIONS, reloj = RELOJ_FIJO) {
  return `${previas ?? ""} --import ${pathToFileURL(reloj).href}`.trim();
}
