#!/usr/bin/env node
// aprendizaje-ingesta — el RESUMEN del registro de aprendizaje del carril manual de ingesta.
// Sólo lectura: abre el ledger en read-only y agrupa por causa. LEAK-SAFE por construcción:
// conteos, porcentajes, modos, direcciones, perfiles y transiciones de glifo unitarias. Jamás un
// importe, una descripción, una fecha financiera, un token completo ni un motivo libre.
//
// Uso:
//   node scripts/aprendizaje-ingesta.mjs [--db <ruta>] [--por-perfil] [--glifos]
//
//   --por-perfil  cruza modo y perfil, para que una frecuencia global no mande a tocar el
//                 lector equivocado.
//   --glifos      agrega las transiciones unitarias y sus conteos; nunca reconstruye ni imprime
//                 tokens completos.
//
// Exit: 0 = resumen rendido (incluido sin-datos) · 1 = no hay ledger · 2 = uso · 5 = no se pudo abrir.

import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { exigirLibroDelArbol } from "./lib/confinamiento.mjs";
import { leerAprendizajeIngesta } from "./lib/ledger.mjs";
import { resumirAprendizaje, lineasDeResumen } from "./lib/aprendizaje-ingesta.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const BANDERAS = new Set(["db", "glifos", "por-perfil"]);
const BOOLEANAS = new Set(["glifos", "por-perfil"]);

const args = parseArgsCLI("aprendizaje-ingesta", process.argv.slice(2), BOOLEANAS, BANDERAS);
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");

if (!existsSync(dbPath)) {
  console.error(`aprendizaje-ingesta: no hay ledger en '${dbPath}' — nada que resumir.`);
  process.exit(1);
}

// El libro tiene que ser de ESTE árbol (SPEC-privacy-finanzas§4). Mismo patrón que
// `exportar-beancount`: no se pasa por `openLedger` (abre read-write y crearía el fichero), así
// que la guarda del chokepoint no lo ve; se llama a mano y se abre en READ-ONLY.
exigirLibroDelArbol(dbPath, "aprendizaje-ingesta");

const db = new DatabaseSync(dbPath, { readOnly: true });
const eventos = leerAprendizajeIngesta(db);
db.close();

const resumen = resumirAprendizaje(eventos);
for (const l of lineasDeResumen(resumen, { porPerfil: !!args["por-perfil"], glifos: !!args.glifos, eventos })) {
  console.log(l);
}
process.exit(0);
