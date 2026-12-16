#!/usr/bin/env node
// recurrentes — lo que se COBRA SOLO (suscripciones y comisiones del banco), CONTADO desde la
// terminal (`SPEC-app-local§suscripciones`, PR 5).
//
// Uso:
//   node scripts/recurrentes.mjs --estado            (cuántos cargos, por confianza y por estado de tu decisión)
//   node scripts/recurrentes.mjs --estado --json     (lo mismo, en JSON)
//   [--db <ledger>] [--taxonomy <ruta>] [--local <ruta>] [--store <ruta>]
//   [--etiquetas <ruta>] [--recurrentes <ruta>] [--hoy AAAA-MM-DD]
//
// LA TERMINAL NO DECIDE. Es la primera acción de la app SIN gemelo de terminal para decidir: decidir
// exige ver el comercio, y el comercio no sale a la terminal (recibo 0328). Se decide en la pantalla
// «Suscripciones» de la app de la Mac, con el acto `acciones/recurrentes.mjs`. Acá sólo hay CONTEOS:
// ni montos, ni nombres de comercio, ni anclas, ni carpetas — tampoco en `--json`.
//
// Sólo lectura: abre el libro por el armado único (`recurrentes-disco`) y no escribe nada.
//
// Exit: 0 ok · 2 uso · 1 no se pudo componer (motivo nombrado)

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { RUTA_LOCAL } from "./lib/categorizacion-local.mjs";
import { RUTA_ETIQUETAS, RUTA_RECURRENTES } from "./lib/recurrentes-disco.mjs";
import { leer, estadoDe } from "./lib/acciones/recurrentes.mjs";
import { GLOSAS_DE_ACCION } from "./lib/acciones/comun.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// LISTA BLANCA de banderas (recibo 0099): lo desconocido se rechaza nombrado, exit 2.
const BANDERAS = new Set(["db", "estado", "etiquetas", "hoy", "json", "local", "recurrentes", "store", "taxonomy"]);
const BOOLEANAS = new Set(["estado", "json"]);

const args = parseArgsCLI("recurrentes", process.argv.slice(2), BOOLEANAS, BANDERAS);
if (args._.length) { console.error(`recurrentes: argumento no reconocido: ${args._[0]}`); process.exit(2); }
for (const b of BANDERAS) {
  if (!BOOLEANAS.has(b) && b in args && typeof args[b] !== "string") { console.error(`recurrentes: --${b} lleva un valor`); process.exit(2); }
}
if (!args.estado) {
  console.error("recurrentes: la terminal sólo cuenta (--estado [--json]). Decidir qué conservar o cancelar se hace en la pantalla Suscripciones de la app de la Mac: decidir exige ver el comercio, y el comercio no sale a la terminal.");
  process.exit(2);
}
const HOY = args.hoy ?? hoyLocal();
if (!/^\d{4}-\d{2}-\d{2}$/.test(HOY)) { console.error("recurrentes: --hoy es AAAA-MM-DD"); process.exit(2); }

const est = leer({
  db: args.db ?? rutaHogar("data/base_datos/ledger.sqlite"),
  taxonomia: args.taxonomy ?? join(HERE, "..", "taxonomy.json"),
  local: rutaHogar(args.local ?? RUTA_LOCAL),
  store: args.store ?? rutaHogar("data/reclasificaciones.json"),
  etiquetas: rutaHogar(args.etiquetas ?? RUTA_ETIQUETAS),
  recurrentes: rutaHogar(args.recurrentes ?? RUTA_RECURRENTES),
}, { hoy: HOY });
if (!est.ok) {
  // El motivo y su glosa son palabras de catálogo: ninguna lleva un valor del libro.
  console.error(`recurrentes: RECHAZADO — [${est.motivo}${est.detalle ? `:${est.detalle}` : ""}] ${GLOSAS_DE_ACCION[est.motivo] ?? ""}`.trimEnd());
  process.exit(1);
}
const e = estadoDe(est);
if (args.json) {
  console.log(JSON.stringify(e));
  process.exit(0);
}
const renglon = (etq, n) => console.log(`  ${etq.padEnd(26)} ${String(n).padStart(4)}`);
console.log(`recurrentes: ${e.suscripciones.n} suscripción(es) detectada(s), ${e.comisiones.n} grupo(s) de comisiones`);
for (const [k, n] of Object.entries(e.suscripciones.por_confianza)) renglon(`confianza ${k}`, n);
renglon("ya no cobran", e.suscripciones.ya_no_cobran);
renglon("comisiones con cadencia", e.comisiones.con_cadencia);
renglon("posibles comisiones", e.comisiones.posibles);
renglon("patrones débiles", e.debiles);
console.log(`recurrentes: ${e.decisiones.n} decisión(es) guardada(s)`);
for (const [k, n] of Object.entries(e.decisiones.por_estado)) renglon(k, n);
renglon("huérfanas", e.decisiones.huerfanas);
console.log("  (decidir es en la pantalla Suscripciones de la app de la Mac; la terminal sólo cuenta)");
