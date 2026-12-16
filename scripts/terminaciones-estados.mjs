#!/usr/bin/env node
// terminaciones-estados — RELLENA las tarjetas que imprimen los estados YA ingeridos (migración
// 0036), sin re-ingerir nada: relee cada PDF en SÓLO LECTURA, lo casa con su estado por la huella
// (sha256) y guarda sólo la terminación y su rol.
//
// Uso:
//   node scripts/terminaciones-estados.mjs [--escribir] [--db <ledger.sqlite>] [--raiz <estados>]
//
// DRY-RUN por default: abre el libro en sólo lectura y dice, por carpeta, cuántos estados hay,
// cuántos tienen su PDF, y cuántas titulares y adicionales declararía. Es también el CENSO de los
// patrones de `terminaciones.mjs`: si en una carpeta que tiene adicionales sale «adicionales=0»,
// el patrón no muerde ese documento (y la cuenta se atará por historial, o no se atará).
// `--escribir` migra y escribe; idempotente (no duplica, no pisa lo que la ingesta ya guardó).
//
// LEAK-SAFE: carpetas y conteos. Nunca una terminación, un número, un nombre de archivo ni un monto.

import { parseArgsCLI } from "./lib/cli-args.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  openLedger, abrirLedgerLectura, migrate, exigirEscrituraSegura, estadosParaTerminaciones, insertTerminaciones,
} from "./lib/ledger.mjs";
import { pdfsPorHuella, terminacionesDelPdf } from "./lib/terminaciones-disco.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");
const BOOLEANAS = new Set(["escribir"]);
const BANDERAS = new Set(["db", "raiz", ...BOOLEANAS]);
const args = parseArgsCLI("terminaciones-estados", process.argv.slice(2), BOOLEANAS, BANDERAS);
if (args._.length) {
  console.error("terminaciones-estados: uso: [--escribir] [--db <ruta>] [--raiz <estados>]");
  process.exit(2);
}
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const raiz = args.raiz || rutaHogar("data/estados_cuenta");

let db;
try {
  if (args.escribir) {
    tomarHogarParaEscribir([dbPath], "terminaciones-estados", "terminaciones-estados");
    db = openLedger(dbPath);
    exigirEscrituraSegura(db, "terminaciones-estados");
    migrate(db, MIGRATIONS);
  } else {
    db = abrirLedgerLectura(dbPath);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

try {
  const pdfs = pdfsPorHuella(raiz);
  const porCarpeta = new Map();
  let escritas = 0;
  for (const e of estadosParaTerminaciones(db)) {
    const c = porCarpeta.get(e.institucion) ?? { estados: 0, con_pdf: 0, ya: 0, titulares: 0, adicionales: new Set() };
    porCarpeta.set(e.institucion, c);
    c.estados += 1;
    if (e.terminaciones > 0) c.ya += 1;
    const ruta = pdfs.get(e.origen_sha256);
    if (!ruta) continue;
    c.con_pdf += 1;
    const ts = terminacionesDelPdf(ruta);
    if (ts.some((t) => t.rol === "titular")) c.titulares += 1;
    for (const t of ts) if (t.rol === "adicional") c.adicionales.add(t.terminacion);
    if (args.escribir) escritas += insertTerminaciones(db, e.id, ts, "relleno");
  }
  console.log(`terminaciones-estados: ${args.escribir ? "ESCRITO" : "DRY-RUN (nada se escribe; --escribir para escribir)"}`);
  for (const [carpeta, c] of [...porCarpeta].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${carpeta}: estados=${c.estados} con_pdf=${c.con_pdf} con_titular=${c.titulares} adicionales_distintas=${c.adicionales.size} ya_con_terminaciones=${c.ya}`);
  }
  if (args.escribir) console.log(`  filas nuevas: ${escritas}`);
  console.log("  (sólo carpetas y conteos: las terminaciones viven en el libro y no se imprimen)");
} finally {
  db.close();
}
