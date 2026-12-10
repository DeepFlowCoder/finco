#!/usr/bin/env node
// texto-pr — el reconocedor del gate de privacidad sobre el TÍTULO y el CUERPO de un pull request.
//
// El texto llega por el entorno (`PR_TITULO`, `PR_CUERPO`) y se lee como DATO: jamás se interpola
// en un comando ni se ejecuta. El workflow lo corre con `pull_request` y sin secretos, así que no
// tiene la lista privada de marcadores (esa sólo la tiene el pre-push de la Mac del titular).
// Salida leak-safe: campo, línea y categoría; nunca el valor. Exit: 0 limpio · 1 acusa.

import { parseArgsCLI } from "./lib/cli-args.mjs";
import { scanLine } from "./lib/finance-recognizers.mjs";

// Sin banderas ni argumentos: el texto llega sólo por el entorno. Un argumento de más es un uso mal
// hecho (`--titulo x` juzgaría un entorno vacío y saldría «sin avisos»).
const BANDERAS = new Set();
const args = parseArgsCLI("texto-pr", process.argv.slice(2), new Set(), BANDERAS);
if (args._.length) {
  console.error(`texto-pr: argumento no reconocido: ${args._[0]}`);
  process.exit(2);
}

const campos = [["título", process.env.PR_TITULO ?? ""], ["cuerpo", process.env.PR_CUERPO ?? ""]];
const avisos = [];
for (const [campo, texto] of campos) {
  texto.split(/\r?\n/).forEach((l, i) => {
    const cats = scanLine(l);
    if (cats.length) avisos.push(`${campo}:${i + 1} [${[...new Set(cats)].join(",")}]`);
  });
}
if (avisos.length) {
  console.error(`texto-pr: el título o el cuerpo del PR acusan — ${avisos.length} avisos del gate de privacidad:`);
  for (const a of avisos) console.error(`  ${a}`);
  console.error("  (salida leak-safe: campo y línea, nunca el valor)");
  process.exit(1);
}
console.log("texto-pr: título y cuerpo sin avisos del gate de privacidad");
