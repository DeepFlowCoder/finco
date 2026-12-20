#!/usr/bin/env node
// hogar-unidad — where this install's household lives, and the one act that moves a legacy install into the
// single-unit layout (scripts/lib/hogar-unidad.mjs). `ruta` is what the shell launchers use to find a household
// file; `migrar` is a decision of the person who runs it, never something a reader does on its own. `recuperar`
// only finishes a move that was interrupted: the launchers run it before they start or create anything.
//
//   node scripts/hogar-unidad.mjs ruta data/base_datos/ledger.sqlite   prints the file's current path
//   node scripts/hogar-unidad.mjs consultar data/…                      same, but never finishes a pending move (status commands)
//   node scripts/hogar-unidad.mjs migrar                               moves a legacy install (or finishes an interrupted move)
//   node scripts/hogar-unidad.mjs recuperar                            finishes an interrupted move, and does nothing otherwise
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { ARCHIVO_PUNTERO, DIARIO_DE_MIGRACION, leerPuntero, migrarHogar, raizHogar, recuperarHogar, rutaHogar } from "./lib/hogar-unidad.mjs";
import { exigirAppCerrada } from "./lib/carpeta-de-uso.mjs";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const args = parseArgsCLI("hogar-unidad", process.argv.slice(2), new Set(), new Set());
const [sub, rel, ...extra] = args._;
const raiz = process.cwd();
// A shortcut that was given another installation (its `FC_RAIZ`) passes it as `FC_HOGAR_RAIZ`; without it the
// household is the working folder's.
const raizPedida = process.env.FC_HOGAR_RAIZ ? resolve(process.env.FC_HOGAR_RAIZ) : undefined;

try {
  if (sub === "ruta" && rel && !extra.length && /^(data|config|output)(\/|$)/.test(rel) && !rel.split("/").includes("..")) {
    recuperarHogar(raizPedida ?? raiz);
    console.log(rutaHogar(rel, raizPedida));
  } else if (sub === "consultar" && rel && !extra.length && /^(data|config|output)(\/|$)/.test(rel) && !rel.split("/").includes("..")) {
    // Read-only: status commands must not start (or finish) a migration; a pending one makes this fail.
    console.log(rutaHogar(rel, raizPedida));
  } else if (sub === "recuperar" && !rel) {
    // Also frees the locks a migrator left behind when it died after removing its journal.
    recuperarHogar(raizPedida ?? raiz);
    raizHogar(raizPedida ?? raiz);
  } else if (sub === "migrar" && !rel) {
    if (leerPuntero(raiz) !== null && !existsSync(join(raiz, DIARIO_DE_MIGRACION))) { raizHogar(raiz); console.log("El hogar ya está en una sola unidad."); process.exit(0); }
    exigirAppCerrada(raiz);
    const cambio = migrarHogar(raiz);
    // The pointer alone is not success: the generation it names must open complete.
    if (cambio) raizHogar(raiz);
    console.log(cambio ? `Hogar migrado: ${ARCHIVO_PUNTERO} nombra la unidad actual. Reinicia la app y los servicios si estaban abiertos.` : "No hay un hogar que migrar.");
  } else {
    console.error("uso: node scripts/hogar-unidad.mjs ruta|consultar <data|config|output>/… | migrar | recuperar");
    process.exit(2);
  }
} catch (e) {
  console.error(`hogar-unidad: [${e.codigo ?? "hogar-fallo"}] ${e.codigo ? e.message : "operación no completada."}`);
  process.exit(1);
}
