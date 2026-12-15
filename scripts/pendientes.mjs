#!/usr/bin/env node
// pendientes — la "caja de Pandora" (SPEC-finanzas§pendientes-financieros).
//
// Lista de tareas financieras con fechas + surfacing por deadline. NO usa el
// ledger. El sistema SEÑALA; el titular decide (cero acciones automáticas). El store es
// un JSON gitignored bajo `data/` (los pendientes reales nunca se trackean).
//
// Uso:
//   node scripts/pendientes.mjs add --titulo <t> [--deadline YYYY-MM-DD] \
//        [--periodicidad unica|mensual|...] [--estado abierto|hecho|pospuesto] \
//        [--nota <n>] [--store <ruta>]
//   node scripts/pendientes.mjs list [--hoy YYYY-MM-DD] [--all] [--store <ruta>]
//   (sin subcomando = list)
//
// LEAK-SAFE: los errores de validación son categorías (nunca el valor). El listado
// muestra títulos a TU terminal (es el producto); ningún título real entra a un
// archivo trackeado, recibo ni test.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { validatePendiente, addPendiente, surfacePendientes } from "./lib/pendientes.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { conEscritura } from "./lib/escritura-real.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const storeDefault = () => rutaHogar("data/pendientes.json");

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["all", "deadline", "estado", "hoy", "nota", "periodicidad", "store", "titulo"]);

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--all") out.all = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`pendientes: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else out._.push(a);
  }
  return out;
}

function leerStore(path) {
  if (!existsSync(path)) return [];
  try {
    const data = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(data)) throw new Error("no-array");
    return data;
  } catch {
    console.error(`pendientes: store corrupto o no-JSON: ${path}`);
    process.exit(2);
  }
}

function escribirStore(path, lista) {
  if (path !== storeDefault() || !existsSync(path)) {
    const dir = dirname(path);
    if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
  writeFileSync(path, `${JSON.stringify(lista, null, 2)}\n`);
}

function hoyISO() {
  return hoyLocal();
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || "list";
const store = args.store || storeDefault();

if (cmd === "add") {
  const cand = {
    titulo: args.titulo,
    deadline: args.deadline,
    periodicidad: args.periodicidad,
    estado: args.estado,
    nota: args.nota,
  };
  const v = validatePendiente(cand);
  if (!v.ok) {
    console.error(`pendientes: RECHAZADO — [${v.errores.join(", ")}]`);
    console.error("  (salida leak-safe: categorías de error, nunca el valor)");
    process.exit(1);
  }
  const lista = addPendiente(leerStore(store), cand);
  conEscritura([store], { acto: "pendientes" }, () => escribirStore(store, lista));
  const nuevo = lista[lista.length - 1];
  console.log(`pendientes: AGREGADO — id=${nuevo.id} titulo="${nuevo.titulo}" deadline=${nuevo.deadline ?? "—"}`);
  process.exit(0);
}

if (cmd === "list") {
  const hoy = args.hoy || hoyISO();
  const lista = leerStore(store);
  const vista = surfacePendientes(lista, hoy, { incluirHechos: !!args.all });
  if (vista.length === 0) {
    console.log(`pendientes: (vacío) — 0 pendientes activos al ${hoy}`);
    process.exit(0);
  }
  const ICON = { vencido: "⛔", urgente: "⚠️ ", proximo: "•", "sin-fecha": "·" };
  console.log(`pendientes: ${vista.length} activo(s) al ${hoy} (el sistema señala; el titular decide):`);
  for (const { p, grupo, dias } of vista) {
    const cola = grupo === "sin-fecha" ? "sin fecha" : `${p.deadline} (${dias < 0 ? `vencido ${-dias}d` : `${dias}d`})`;
    console.log(`  ${ICON[grupo]} [${grupo}] ${p.titulo} — ${cola}${p.estado !== "abierto" ? ` [${p.estado}]` : ""}`);
  }
  process.exit(0);
}

console.error(`pendientes: subcomando no reconocido: ${cmd} (usa: add | list)`);
process.exit(2);
