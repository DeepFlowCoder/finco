#!/usr/bin/env node
// hogar-unidad — where this install's household lives, and the one act that moves a legacy install into the
// single-unit layout (scripts/lib/hogar-unidad.mjs). `ruta` is what the shell launchers use to find a household
// file; `migrar` is a decision of the person who runs it, never something a reader does on its own.
//
//   node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite   prints the file's current path
//   node scripts/hogar-unidad.mjs migrar                               moves a legacy install (or finishes an interrupted move)
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { ARCHIVO_PUNTERO, falloHogar, leerPuntero, migrarHogar, rutaHogar } from "./lib/hogar-unidad.mjs";
import { exigirAppCerrada } from "./lib/carpeta-de-uso.mjs";

const args = parseArgsCLI("hogar-unidad", process.argv.slice(2), new Set(), new Set());
const [sub, rel, ...extra] = args._;
const raiz = process.cwd();

try {
  if (sub === "ruta" && rel && !extra.length && /^(data|config|output)(\/|$)/.test(rel) && !rel.split("/").includes("..")) {
    console.log(rutaHogar(rel));
  } else if (sub === "migrar" && !rel) {
    if (leerPuntero(raiz) !== null) { console.log("El hogar ya está en una sola unidad."); process.exit(0); }
    exigirAppCerrada(raiz);
    const cambio = migrarHogar(raiz);
    console.log(cambio ? `Hogar migrado: ${ARCHIVO_PUNTERO} nombra la unidad actual. Reinicia la app y los servicios si estaban abiertos.` : "No hay un hogar que migrar.");
  } else {
    console.error("uso: node scripts/hogar-unidad.mjs ruta <data|config|output>/… | migrar");
    process.exit(2);
  }
} catch (e) {
  console.error(`hogar-unidad: [${e.codigo ?? "hogar-fallo"}] ${e.codigo ? e.message : "operación no completada."}`);
  process.exit(1);
}
