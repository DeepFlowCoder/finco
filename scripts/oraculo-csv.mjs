#!/usr/bin/env node
// oraculo-csv — ejecuta SPEC-F2§B6 contra UN extract canónico ya clasificado.
//
// Uso:
//   node scripts/oraculo-csv.mjs --extract data/regresion/<cuenta>/<periodo>.json \
//     --csv <export-del-banco.csv> --corte <DD>
//   [--allowlist config/oraculo-cuentas.json]
//
// SÓLO LECTURA: no abre ni escribe el ledger y no ingiere ninguna fuente. El extract canónico
// lo produce `scripts/regresion-estados.mjs`; este CLI sólo lo cruza con el CSV independiente.
// La salida es una lista cerrada de conteos y direcciones. Nunca serializa los insumos ni el
// resultado interno completo: montos, fechas de fila, descripciones y cuentas no pueden salir.
//
// Exit: 0 verificable · 1 no-verificable/entrada inválida · 2 uso o bandera desconocida.

import { readFileSync } from "node:fs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { parseCsv } from "./lib/csv-parse.mjs";
import {
  RUTA_ALLOWLIST, cargarAllowlistCuentas, cruzarConOraculo,
} from "./lib/oraculo-csv.mjs";

const BANDERAS = new Set(["allowlist", "corte", "csv", "extract"]);
const args = parseArgsCLI("oraculo-csv", process.argv.slice(2), new Set(), BANDERAS);

if (args._.length || !args.extract || !args.csv || !args.corte) {
  console.error("oraculo-csv: uso: --extract <extract.json> --csv <export.csv> --corte <DD> [--allowlist <ruta>]");
  process.exit(2);
}

function leerJSON(ruta) {
  try { return JSON.parse(readFileSync(ruta, "utf8")); }
  catch { return null; }
}

const extract = leerJSON(args.extract);
if (!extract || typeof extract.periodo !== "string" || !Array.isArray(extract.filas)) {
  console.log("oraculo-csv: NO-VERIFICABLE [extract-invalido]");
  process.exit(1);
}

let filasCSV;
try { filasCSV = parseCsv(readFileSync(args.csv, "utf8")); }
catch {
  console.log("oraculo-csv: NO-VERIFICABLE [csv-ausente-o-invalido]");
  process.exit(1);
}

const cargada = cargarAllowlistCuentas(args.allowlist || RUTA_ALLOWLIST);
if (!cargada.ok) {
  console.log(`oraculo-csv: NO-VERIFICABLE [allowlist:${cargada.motivo}]`);
  process.exit(1);
}

const corte = Number(args.corte);
const resultado = cruzarConOraculo(extract, filasCSV, {
  periodo: extract.periodo,
  corte,
  allowlist: cargada.cuentas,
});

if (!resultado.verificable) {
  console.log(`oraculo-csv: NO-VERIFICABLE [${resultado.motivo}]`);
  if (Number.isInteger(resultado.cuentas_en_csv)) console.log(`  cuentas_en_csv: ${resultado.cuentas_en_csv}`);
  if (Number.isInteger(resultado.cuentas_desconocidas)) console.log(`  cuentas_desconocidas: ${resultado.cuentas_desconocidas}`);
  process.exit(1);
}

console.log("oraculo-csv: VERIFICABLE");
for (const clave of [
  "csv_total", "csv_creditos", "capturados", "matches_unicos",
  "sin_contraparte_csv", "sin_contraparte_extract", "colisiones", "cuentas_en_csv",
]) {
  if (Number.isInteger(resultado[clave])) console.log(`  ${clave}: ${resultado[clave]}`);
}
