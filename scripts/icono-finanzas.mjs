#!/usr/bin/env node
// icono-finanzas — escribe el PNG maestro del icono de la app local «finco».
//
// Es el único lado IMPURO del icono: el dibujo vive en `lib/icono-finanzas.mjs`. Lo consume
// `ops/instalar-icono.sh`, igual que a `scripts/icono-huecos.mjs`.
//
// Uso:
//   node scripts/icono-finanzas.mjs --salida <ruta.png> [--lado 1024]
import { writeFileSync } from "node:fs";

import { parseArgsCLI } from "./lib/cli-args.mjs";
import { LADO_FUENTE, pngDelIcono } from "./lib/icono-finanzas.mjs";

// Lista blanca obligatoria (recibo 0099).
const BANDERAS = new Set(["salida", "lado"]);

const args = parseArgsCLI("icono-finanzas", process.argv.slice(2), new Set(), BANDERAS);

if (!args.salida) {
  console.error("icono-finanzas: falta --salida <ruta.png>");
  process.exit(2);
}
const lado = args.lado === undefined ? LADO_FUENTE : Number(args.lado);
if (!Number.isInteger(lado) || lado < 8 || lado > 4096) {
  console.error(`icono-finanzas: --lado inválido (${args.lado}); se espera un entero entre 8 y 4096`);
  process.exit(2);
}

writeFileSync(args.salida, pngDelIcono(lado));
console.log(`icono escrito: ${args.salida} (${lado}×${lado})`);
