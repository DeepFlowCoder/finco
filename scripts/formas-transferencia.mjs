#!/usr/bin/env node
// formas-transferencia — QUÉ FORMA tienen las transferencias que la taxonomía no sabe nombrar, sólo
// con conteos (recibo 0326; diseño: informe `finanzas-transferencias-lado-contradicho` §6.1).
//
// Uso:
//   node scripts/formas-transferencia.mjs [--lado cargo|abono] [--json] \
//        [--db <ruta>] [--local <ruta>] [--reclasificaciones <ruta>] [--taxonomy <ruta>]
//
// El atajo que cabe en la terminal del capitán es `sh ops/categorias.sh formas [abonos]`.
//
// Compone el ledger con LA composición de `categorizar` (`categorizarLedger`, cuatro capas: el
// «por declarar» que ves aquí es el MISMO de `probar`) y le pasa el resultado al censo PURO
// (`lib/formas-transferencia.mjs`): cuántas son, qué forma tienen (vocabulario cerrado, `#` por
// número, `·` por otra palabra), qué señales traen, en qué carpeta y mes, si tienen par, y qué
// camino que ya existe las absorbe (`grupos`, `sueltas`).
//
// NO ESCRIBE NADA: abre el ledger en SÓLO LECTURA (`abrirLedgerLectura`, no migra) y no cambia
// ninguna categoría.
//
// LEAK-SAFE: conteos, máscaras sobre vocabulario cerrado, ids de categoría, tokens de la taxonomía,
// carpetas y meses. Ni una descripción, ni un importe, ni una terminación.
//
// `--json`: el mismo censo como DATO, una sola línea por stdout (`{version, ok, …}`); un rechazo
// viaja como `{ok:false, motivo}` y además se dice por stderr.
//
// Exit: 0 ok · 1 archivo inválido · 2 uso/rutas

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirLedgerLectura, tablaExiste, leerTerminaciones } from "./lib/ledger.mjs";
import { validarTaxonomia } from "./lib/categorizar.mjs";
import { RUTA_LOCAL, validarLocal } from "./lib/categorizacion-local.mjs";
import { normalizarStore } from "./lib/reclasificacion.mjs";
import { categorizarLedger } from "./lib/categorizacion-ledger.mjs";
import { leerLedger } from "./lib/acciones/comun.mjs";
import { censoDeFormas, CATEGORIA_TRANSFERENCIA, OTRAS } from "./lib/formas-transferencia.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const NOMBRE = "formas";

// LISTA BLANCA (AGENTS.md «Banderas de CLI»).
const BANDERAS = new Set(["db", "json", "lado", "local", "reclasificaciones", "taxonomy"]);
const BOOLEANAS = new Set(["json"]);
const VERSION_JSON = 1;
const JSON_PEDIDO = process.argv.slice(2).includes("--json");

function rechazar(codigo, motivo, mensaje) {
  if (mensaje) console.error(`${NOMBRE}: ${mensaje}`);
  if (JSON_PEDIDO) console.log(JSON.stringify({ version: VERSION_JSON, ok: false, motivo }));
  process.exit(codigo);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) rechazar(2, "argumento-no-reconocido", `argumento no reconocido: ${a}`);
    const k = a.slice(2);
    if (!BANDERAS.has(k)) rechazar(2, "bandera-desconocida", mensajeBanderaDesconocida(a, BANDERAS));
    if (BOOLEANAS.has(k)) { out[k] = true; continue; }
    const v = argv[++i];
    if (v === undefined) rechazar(2, "falta-valor", `--${k} pide un valor`);
    out[k] = v;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const lado = args.lado ?? "cargo";
if (lado !== "cargo" && lado !== "abono") rechazar(2, "lado-invalido", "--lado es cargo o abono");
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const localPath = rutaHogar(args.local || RUTA_LOCAL);
const storePath = args.reclasificaciones || rutaHogar("data/reclasificaciones.json");
const taxPath = args.taxonomy || join(HERE, "..", "taxonomy.json");

function leerJson(ruta, motivo) {
  try { return JSON.parse(readFileSync(ruta, "utf8")); }
  catch { return rechazar(motivo === "taxonomia-ilegible" ? 2 : 1, motivo, `RECHAZADO — [${motivo}] ${ruta} no es JSON válido`); }
}

const tax = leerJson(taxPath, "taxonomia-ilegible");
const vt = validarTaxonomia(tax);
if (!vt.ok) rechazar(1, "taxonomia-invalida", `taxonomía inválida: [${vt.errores.join(", ")}]`);

let reglasLocales = [];
let viviendaMensual = null;
let cuentasPropias = [];
let nombresPropios = [];
if (existsSync(localPath)) {
  const v = validarLocal(leerJson(localPath, "local-ilegible"), tax);
  if (!v.ok) rechazar(1, "local-invalido", `RECHAZADO — [local-invalido] ${localPath}: [${v.errores.join(", ")}]`);
  reglasLocales = v.reglas;
  viviendaMensual = v.vivienda ?? null;
  cuentasPropias = v.cuentasPropias;
  nombresPropios = v.nombresPropios;
}
const store = existsSync(storePath) ? normalizarStore(leerJson(storePath, "store-ilegible")) : null;

if (!existsSync(dbPath)) rechazar(2, "ledger-ausente", `no encuentro el ledger en ${dbPath}`);
const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "transaccion")) rechazar(2, "sin-transacciones", "el ledger no tiene transacciones.");
const L = leerLedger(db);
const terminaciones = leerTerminaciones(db).map((t) => t.terminacion);
db.close();

const comp = categorizarLedger({
  texto: L.texto, movimientos: L.movimientos, tax, reglasLocales, viviendaMensual, convenciones: L.convenciones, store,
  detalles: L.detalles, tarjetas: L.tarjetas, cuentasPropias, nombresPropios, participantes: L.participantes,
});
const censo = censoDeFormas({ texto: L.texto, movimientos: L.movimientos, asignaciones: comp.asignaciones, tax, convenciones: L.convenciones, terminaciones, lado });

if (args.json) {
  console.log(JSON.stringify({ version: VERSION_JSON, ok: true, ...censo }));
  process.exit(0);
}

// --- la terminal del capitán (~56 columnas) --------------------------------------------------------
const n = (x) => String(x).padStart(4);
const fila = (etiqueta, x) => console.log(`    ${etiqueta.padEnd(30)}${String(x).padStart(4)}`);
const SUB = lado === "cargo"
  ? { reclamadas: "por declarar", cabeza: ["por declarar (lado-contradicho:", `     ${CATEGORIA_TRANSFERENCIA})`] }
  : { reclamadas: "en ingreso.transferencia", cabeza: ["la taxonomía las llama", `     ${CATEGORIA_TRANSFERENCIA}`] };

console.log(lado === "cargo"
  ? `${NOMBRE} — cargos POR DECLARAR (sólo conteos)`
  : `${NOMBRE} — abonos por transferencia (sólo conteos)`);
console.log("");
console.log(`  ${censo.reclamadas.n} ${SUB.cabeza[0]}`);
console.log(SUB.cabeza[1]);
console.log(`  +${censo.gemelas.n} gemelas OCR (SPEl, SPE|…) sin regla`);
console.log(`  +${censo.sinSpei.n} «pago transf» sin spei, sin regla`);
if (censo.porDeclararOtras) console.log(`  (${censo.porDeclararOtras} por declarar por otra categoría)`);

function bloque(titulo, r) {
  console.log("");
  console.log(`━━ ${titulo} · ${r.n}`);
  if (!r.n) return;
  if (r.reclamo) console.log(`  las reclamó: ${Object.entries(r.reclamo).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
  console.log("  forma (· = otra palabra, # = número):");
  const formas = Object.entries(r.formas).filter(([m]) => m !== OTRAS);
  for (const [m, k] of formas) console.log(`  ${n(k)}  ${m}`);
  if (r.formas[OTRAS]) console.log(`  ${n(r.formas[OTRAS])}  ${OTRAS} (una sola fila cada una)`);
  if (r.negadas) console.log(`  ${n(r.negadas)}  (forma negada: no sale)`);
  console.log("  señales:");
  fila("beneficiario impreso", r.senales.beneficiario);
  fila("hora o codi", r.senales.horaOCodi);
  fila("número 4+ (no hora)", r.senales.numero4);
  fila("  termina como tarjeta tuya", r.senales.terminaTuya);
  fila("número 10+", r.senales.numero10);
  fila("alguna palabra que nombra", r.senales.nombra);
  fila("importe que se repite", r.importeRepetido.filas);
  console.log(`      (en ${r.importeRepetido.importes} importe(s); sin cifras)`);
  fila("par 1:1 con tu ledger", r.par.deuda + r.par.cuenta + r.par.otra);
  console.log(`      deuda ${r.par.deuda} · cuenta ${r.par.cuenta} · otra ${r.par.otra} · ambiguo ${r.par.ambiguo}`);
  console.log("  lo que ya las resuelve:");
  if (r.caminos.categorizada) fila("ya tienen categoría", r.caminos.categorizada);
  fila("grupo por nombre   → grupos", r.caminos.nombre);
  fila("grupo por importe  → grupos", r.caminos.importe);
  fila("de a una           → sueltas", r.caminos.suelta);
}

bloque(SUB.reclamadas, censo.reclamadas);
bloque("gemelas OCR", censo.gemelas);
bloque("«pago transf» sin spei", censo.sinSpei);

console.log("");
console.log(`━━ todas · ${censo.todas.n}`);
if (censo.todas.n) {
  console.log("  por carpeta:");
  for (const [c, k] of Object.entries(censo.todas.carpetas)) console.log(`  ${n(k)}  ${c}`);
  console.log("  por mes:");
  for (const [m, k] of Object.entries(censo.todas.meses)) console.log(`  ${n(k)}  ${m}`);
}
console.log("");
console.log("  (sólo lectura: no se escribió nada)");
process.exit(0);
