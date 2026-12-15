#!/usr/bin/env node
// costo-tarjetas — intereses e IVA explícitos en estados ya ingeridos.
//
// Sólo lectura. Reporta un dato del propio estado; no estima impuestos, no hace planeación
// fiscal, no emite dictamen y no prepara declaraciones. Montos sólo con --montos.
//
// Uso: node scripts/costo-tarjetas.mjs [--db <ruta>] [--periodo YYYY-MM] [--montos]

import { existsSync } from "node:fs";
import { abrirLedgerLectura, leerTarjetas, leerMovimientosParaCostoTarjetas, tablaExiste } from "./lib/ledger.mjs";
import { costosPorTarjetaPeriodo } from "./lib/costo-tarjetas.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const BANDERAS = new Set(["db", "montos", "periodo"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--montos") out.montos = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) {
        console.error(`costo-tarjetas: ${mensajeBanderaDesconocida(a, BANDERAS)}`);
        process.exit(2);
      }
      out[a.slice(2)] = argv[++i];
    } else {
      console.error(`costo-tarjetas: argumento no reconocido: ${a}`);
      process.exit(2);
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.periodo && !/^\d{4}-(0[1-9]|1[0-2])$/.test(args.periodo)) {
  console.error("costo-tarjetas: --periodo debe ser YYYY-MM");
  process.exit(2);
}

const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
if (!existsSync(dbPath)) { console.error(`costo-tarjetas: no hay ledger en ${dbPath} — nada que leer.`); process.exit(2); }
const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "tarjeta") || !tablaExiste(db, "estado_cuenta")) {
  console.error("costo-tarjetas: el ledger no tiene todavía modelo de tarjetas y estados ingeridos.");
  process.exit(2);
}
const tarjetas = leerTarjetas(db);
const movimientos = leerMovimientosParaCostoTarjetas(db, { periodo: args.periodo || null });
const reporte = costosPorTarjetaPeriodo(tarjetas, movimientos);
const pesos = (c) => `$${(c / 100).toFixed(2)}`;

console.log(`costo-tarjetas: ${reporte.filas.length} tarjeta-periodo · dato observado en estados ingeridos`);
console.log("  límite: reporte de datos propios; NO es asesoría ni cálculo fiscal.");
for (const f of reporte.filas) {
  let linea = `  ${f.tarjeta} ${f.periodo}: intereses=${f.n_intereses} renglón(es) · IVA=${f.n_iva} renglón(es)`;
  if (args.montos) linea += ` · intereses ${pesos(f.intereses_centavos)} · IVA ${pesos(f.iva_centavos)}`;
  if (f.n_mixtos) linea += ` · ⚠ ${f.n_mixtos} cargo(s) mixto(s) no separable(s), FUERA de las sumas`;
  console.log(linea);
}
for (const p of reporte.problemas) {
  if (p.motivo === "sin-institucion") console.log(`  ⚠ ${p.tarjeta}: [sin-institucion] no se puede vincular a sus estados.`);
  else console.log(`  ⚠ ${p.institucion}: [tarjeta-ambigua] ${p.tarjetas} tarjetas comparten la ruta; no se elige una.`);
}
if (!args.montos) console.log("  (conteos solamente; usa --montos para ver los importes en TU terminal)");
process.exit(reporte.ok ? 0 : 3);
