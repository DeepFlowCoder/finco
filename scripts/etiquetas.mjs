#!/usr/bin/env node
// etiquetas — las ETIQUETAS MANUALES por transacción: beneficiario (para quién) y atribución
// (quién hizo la compra), ORTOGONALES a la categoría.
//
// Uso:
//   node scripts/etiquetas.mjs                      (historia: todas las filas, las de mayor peso
//                                                     primero, con su etiqueta o «sin asignar»)
//   node scripts/etiquetas.mjs --beneficiario padres  (sólo las marcadas para padres)
//   node scripts/etiquetas.mjs --atribucion hermano   (sólo las atribuidas al hermano)
//   node scripts/etiquetas.mjs --sin-etiqueta         (sólo las SIN asignar: las que quedan visibles)
//   node scripts/etiquetas.mjs --lado cargo           (sólo cargos; o `abono`)
//   node scripts/etiquetas.mjs --convencion deuda     (sólo tarjetas/préstamos; o `activo`)
//   node scripts/etiquetas.mjs --institucion amex,amex/Amex2  (sólo esas carpetas)
//   node scripts/etiquetas.mjs --mes AAAA-MM [--desde AAAA-MM] [--hasta AAAA-MM]
//   node scripts/etiquetas.mjs --limite N             (default 30)
//   node scripts/etiquetas.mjs --estado               (qué etiquetas hay, sin preguntar nada)
//   node scripts/etiquetas.mjs --quitar <linea_hash>  (saca todas las etiquetas de una fila)
//
// En la cola interactiva, por fila:
//   p        → beneficiario padres        m  → atribución propia (mía)     h  → atribución hermano
//   p h      → ambas a la vez             x  → quitar sus etiquetas (vuelve a «sin asignar»)
//   ENTER    → saltar                     q  → salir (lo contestado hasta ahí se guarda)
//
// NO escribe en el ledger. Escribe UN archivo: `data/etiquetas.json` (gitignored, 0600 atómico).
// Una etiqueta NUNCA cambia la categoría ni mueve la deuda del instrumento: los totales que
// filtrás son un SUBCONJUNTO explícitamente asignado; la base total del período se imprime al
// lado, intacta. El rol «adicional» de una tarjeta NO atribuye nada: esas filas nacen SIN ASIGNAR
// hasta que vos lo digás. El export trae una columna de titular por fila que la ingesta DESCARTA
// (scripts/lib/ingesta-adaptador.mjs): la atribución automática es trabajo futuro, no de esta vía.
//
// Los nombres de las etiquetas son un catálogo CERRADO (scripts/lib/etiquetas.mjs): un valor
// que no esté en él se rechaza con motivo, jamás se guarda «de todas formas».
//
// Exit: 0 ok · 2 uso/rutas · 1 rechazo de escritura

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { abrirLedgerLectura, tablaExiste } from "./lib/ledger.mjs";
import { validarTaxonomia } from "./lib/categorizar.mjs";
import { validarLocal, RUTA_LOCAL } from "./lib/categorizacion-local.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { storeVacio, normalizarStore, BENEFICIARIOS, ATRIBUCIONES } from "./lib/etiquetas.mjs";
import { leerJsonPrivado } from "./lib/acciones/json-privado.mjs";
import { armarInsumos, leerLedger, GLOSAS_DE_ACCION } from "./lib/acciones/comun.mjs";
import * as accion from "./lib/acciones/etiquetas.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// LISTA BLANCA de banderas (recibo 0099): lo desconocido se rechaza nombrado, exit 2.
const BANDERAS = new Set(["atribucion", "beneficiario", "convencion", "db", "desde", "estado", "etiquetas", "hasta", "hoy", "institucion", "lado", "limite", "local", "mes", "quitar", "sin-etiqueta", "store", "taxonomy"]);
const BOOLEANAS = new Set(["estado", "sin-etiqueta"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const nombre = a.slice(2);
      if (!BANDERAS.has(nombre)) { console.error(`etiquetas: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[nombre] = BOOLEANAS.has(nombre) ? true : argv[++i];
    } else { console.error(`etiquetas: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const taxPath = args.taxonomy || join(HERE, "..", "taxonomy.json");
const storePath = args.store || rutaHogar("data/reclasificaciones.json");
const etiquetasPath = args.etiquetas || rutaHogar("data/etiquetas.json");
const HOY = args.hoy || hoyLocal();

function leerEtiquetas() {
  const l = leerJsonPrivado(etiquetasPath);
  if (!l.existe) return { store: storeVacio(), sha: null };
  if (!l.ok) { console.error(`etiquetas: archivo corrupto o no-JSON: ${etiquetasPath}`); process.exit(2); }
  return { store: normalizarStore(l.valor), sha: l.sha };
}

let { store: etiquetasStore, sha: shaEtiquetas } = leerEtiquetas();

if (args.estado) {
  const e = accion.estadoDe(etiquetasStore);
  console.log(`etiquetas: ${e.marcas} marca(s) en ${etiquetasPath}`);
  for (const b of e.beneficiarios) console.log(`  beneficiario ${b.valor.padEnd(10)} ${String(b.n).padStart(4)} fila(s)`);
  for (const a of e.atribuciones) console.log(`  atribución  ${a.valor.padEnd(10)} ${String(a.n).padStart(4)} fila(s)`);
  if (!e.marcas) console.log("  (ninguna todavía: la cola interactiva es `node scripts/etiquetas.mjs`)");
  process.exit(0);
}

if (args.quitar) {
  const insumos = armarInsumos({ tax: null, local: null, etiquetas: etiquetasStore, rutas: { etiquetas: etiquetasPath }, shas: { etiquetas: shaEtiquetas }, hoy: HOY });
  const plan = accion.quitar.simular(insumos, args.quitar);
  registrarInvocacionEscritura("etiquetas");
  const acuse = accion.quitar.aplicar(plan, { token: plan.token });
  if (!acuse.ok) { console.error(`etiquetas: RECHAZADO — [${acuse.motivo}] ${GLOSAS_DE_ACCION[acuse.motivo] ?? ""}`.trimEnd()); process.exit(1); }
  console.log(`etiquetas: ${plan.quitados} marca(s) quitada(s) de esa fila.`);
  process.exit(0);
}

// El juez de la PREGUNTA va ANTES que el ledger: un filtro mal tecleado es un error de uso
// (exit 2) y no debería depender de que el libro exista.
const filtros = {
  lado: args.lado, convencion: args.convencion, mes: args.mes, desde: args.desde, hasta: args.hasta,
  beneficiario: args.beneficiario, atribucion: args.atribucion,
  sinEtiqueta: args["sin-etiqueta"] === true ? true : null,
  institucion: args.institucion, limite: args.limite,
};
const juicio = accion.validarFiltros(filtros, null);
if (!juicio.ok) {
  const MENSAJE = {
    "lado-invalido": () => "--lado es `cargo` o `abono`",
    "convencion-invalida": () => "--convencion es `deuda` (tarjetas/préstamos) o `activo` (cuentas)",
    "mes-invalido": () => `--${juicio.bandera} es AAAA-MM`,
    "ventana-al-reves": () => "--desde va antes que --hasta",
    "etiqueta-invalida": () => `--beneficiario es ${BENEFICIARIOS.map((b) => `\`${b}\``).join(" ")} y --atribucion es ${ATRIBUCIONES.map((a) => `\`${a}\``).join(" o ")}. Otra palabra no entra`,
    "limite-invalido": () => "--limite es un entero mayor que cero",
  };
  console.error(`etiquetas: ${(MENSAJE[juicio.motivo] ?? (() => `[${juicio.motivo}]`))()}`);
  process.exit(2);
}

if (!existsSync(dbPath)) { console.error(`etiquetas: no encuentro el ledger en ${dbPath}`); process.exit(2); }
const tax = JSON.parse(readFileSync(taxPath, "utf8"));
const v = validarTaxonomia(tax);
if (!v.ok) { console.error(`etiquetas: taxonomía inválida: [${v.errores.join(", ")}]`); process.exit(2); }

const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "transaccion")) { console.error("etiquetas: el ledger no tiene transacciones."); process.exit(2); }

const localPath = rutaHogar(args.local || RUTA_LOCAL);
let reglasLocales = [];
if (existsSync(localPath)) {
  let raw;
  try { raw = JSON.parse(readFileSync(localPath, "utf8")); } catch { console.error(`etiquetas: ${localPath} no es JSON válido`); process.exit(2); }
  const vl = validarLocal(raw, tax);
  if (!vl.ok) { console.error(`etiquetas: ${localPath} inválido: [${vl.errores.join(", ")}]`); process.exit(2); }
  reglasLocales = vl.reglas;
}

const insumos = armarInsumos({
  tax, local: { reglas: reglasLocales, vivienda_mensual: null }, store: null,
  etiquetas: etiquetasStore, ledger: leerLedger(db),
  rutas: { store: storePath, etiquetas: etiquetasPath }, shas: { store: null, etiquetas: shaEtiquetas }, hoy: HOY,
});

const estado = accion.etiquetas.ver(insumos, filtros, juicio);
if (!estado.ok) { console.error(`etiquetas: [${estado.motivo}]`); process.exit(2); }

function montoDe(centavos) {
  const abs = Math.abs(centavos);
  const entero = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `$${entero}.${String(abs % 100).padStart(2, "0")}`;
}
const deEtiqueta = (f) => {
  if (f.etiqueta == null) return "sin asignar";
  const partes = [
    f.etiqueta.beneficiario ? `beneficiario: ${f.etiqueta.beneficiario}` : null,
    f.etiqueta.atribucion ? `atribución: ${f.etiqueta.atribucion}` : null,
  ].filter(Boolean);
  return partes.join(" · ");
};

const cola = estado.cola;
console.log(`etiquetas: ${cola.length} de ${estado.total} fila(s) en la vista, las de mayor peso primero.`);
console.log(`  base del alcance (sin filtro de etiqueta): ${estado.base.n} fila(s) · ${montoDe(estado.base.peso_centavos)} movidos — intacta, los filtros no la tocan.`);
console.log(`  vista: ${estado.vista.n} fila(s) · ${montoDe(estado.vista.peso_centavos)} · ${estado.vista.sin_asignar} sin asignar en el alcance.`);
console.log("  Las descripciones salen a esta terminal y a ningún otro lado.");
console.log("  El archivo guarda hashes y palabras del catálogo: ni descripciones ni montos.\n");

if (!cola.length) {
  console.log("etiquetas: nada que mostrar en esa vista. No se escribió nada.");
  process.exit(0);
}

console.log("  p = beneficiario padres · m = atribución mía · h = atribución hermano");
console.log("  p h = ambas · x = quitar sus etiquetas (sin asignar) · ENTER = saltar · q = salir\n");

function respuestaDe(linea) {
  const partes = [];
  if (linea.includes("p")) partes.push("padres");
  if (linea.includes("m")) partes.push("propia");
  if (linea.includes("h")) partes.push("hermano");
  return partes;
}

// Una cola que se contesta de corrido se lee por el ITERADOR de líneas: con la entrada por tubería
// `rl.question` pierde las líneas que llegaron antes de preguntar (la medición vive en
// `reclasificar.mjs --marcar`).
const rl = createInterface({ input: stdin, terminal: false });
const lineas = rl[Symbol.asyncIterator]();
const aceptadas = [];
try {
  for (const [i, f] of cola.entries()) {
    const pct = estado.base.peso_centavos ? ((Math.abs(f.monto_centavos) / estado.base.peso_centavos) * 100).toFixed(2) : "0.00";
    console.log(`\n[${i + 1}/${cola.length}]  ${f.fecha}  ·  ${pct}% de la base  ·  ${f.categoria}  ·  ${deEtiqueta(f)}`);
    console.log(`  ${f.descripcion}`);
    stdout.write("  etiqueta (p/m/h, combinan; x quita; ENTER salta; q sale): ");
    const sig = await lineas.next();
    if (sig.done) { stdout.write("\n"); break; } // sin más entrada = salir, nunca «sí»
    const r = String(sig.value).trim().toLowerCase().replace(/\s+/g, "");
    if (r === "q") break;
    if (r === "") continue;
    if (r === "x") { aceptadas.push({ linea_hash: f.linea_hash, limpiar: true }); console.log("  ✓ sin asignar"); continue; }
    const tokens = respuestaDe(r);
    if (!tokens.length || [...r].some((c) => !"pmh".includes(c))) { console.log("  (no entendí: usa p, m, h, x, ENTER o q — salteada)"); continue; }
    aceptadas.push({
      linea_hash: f.linea_hash,
      beneficiario: tokens.includes("padres") ? "padres" : undefined,
      atribucion: tokens.includes("propia") ? "propia" : tokens.includes("hermano") ? "hermano" : undefined,
    });
    console.log(`  ✓ → ${tokens.join(" · ")}`);
  }
} finally {
  rl.close();
}

if (!aceptadas.length) {
  console.log("\netiquetas: sin cambios. No se escribió nada.");
  process.exit(0);
}
const plan = accion.etiquetas.simular(estado, aceptadas);
if (!plan.ok) { console.error(`etiquetas: RECHAZADO — [${plan.motivo}] ${GLOSAS_DE_ACCION[plan.motivo] ?? ""}`.trimEnd()); process.exit(1); }
if (!plan.aceptadas.length) {
  console.log(`\netiquetas: ninguna marca entró (${plan.veredictos.filter((x) => !x.ok).length} rechazada(s)). No se escribió nada.`);
  process.exit(1);
}
registrarInvocacionEscritura("etiquetas");
const acuse = accion.etiquetas.aplicar(plan, { token: plan.token });
if (!acuse.ok) { console.error(`etiquetas: RECHAZADO — [${acuse.motivo}] ${GLOSAS_DE_ACCION[acuse.motivo] ?? ""}`.trimEnd()); process.exit(1); }
console.log(`\netiquetas: ${plan.aceptadas.length} marca(s) guardada(s) en ${etiquetasPath}.`);
console.log("  La categoría y la deuda del instrumento no cambiaron: son etiquetas, no movimientos.");
console.log("  Para ver el estado:      node scripts/etiquetas.mjs --estado");
console.log("  Para verlas con filtros: node scripts/etiquetas.mjs --atribucion hermano");
