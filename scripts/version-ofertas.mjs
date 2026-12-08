#!/usr/bin/env node
// Lo corre la ventana de finco (`ofertas` en finco.app): lee la fuente LOCAL de versiones, deja la oferta
// en data/version-oferta.json y dice el resultado en una línea. No instala nada ni abre red.
// La raíz la fija este archivo, no una bandera ni el directorio del operador.
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { buscarOferta, guardarOferta } from "./lib/version-ofertas.mjs";

parseArgsCLI("version-ofertas", process.argv.slice(2), new Set(), new Set());
const raiz = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "");
try {
  const o = buscarOferta({ codigo: raiz });
  guardarOferta(raiz, o);
  console.log(JSON.stringify({ estado: o.estado, version: o.version ?? null, actual: o.actual?.version ?? null, puede_volver: o.puede_volver }));
} catch {
  console.error("version-ofertas: no se pudo leer la fuente de versiones.");
  process.exitCode = 1;
}
