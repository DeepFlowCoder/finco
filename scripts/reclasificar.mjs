#!/usr/bin/env node
// reclasificar — corregís a mano; el sistema guarda el hecho y después propone la regla.
//
// Uso:
//   node scripts/reclasificar.mjs                      (revisa el residuo, por peso)
//   node scripts/reclasificar.mjs --categoria <id>     (revisa una categoría ya asignada)
//   node scripts/reclasificar.mjs --limite N           (default 20)
//   node scripts/reclasificar.mjs --lado abono         (sólo lo que entra; o `cargo`)
//   node scripts/reclasificar.mjs --convencion deuda   (sólo tarjetas/préstamos; o `activo` = cuentas)
//   node scripts/reclasificar.mjs --categoria a,b      (varias categorías a la vez)
//   node scripts/reclasificar.mjs --mes AAAA-MM        (sólo un mes: marcar la transferencia de un
//                                                       mes AMBIGUO de la vivienda, recibo 0237)
//   node scripts/reclasificar.mjs --vivienda --mes AAAA-MM
//                                                     (sólo las transferencias candidatas; elige una
//                                                      y re-simula el mes en el acto)
//   node scripts/reclasificar.mjs --categoria 'gasto.*' (un prefijo con `.*`: todas las de gasto)
//   node scripts/reclasificar.mjs --marcar gasto.boda  (MARCAR EN LOTE: una cola de sí/no hacia UNA
//        [--desde AAAA-MM] [--hasta AAAA-MM]             categoría; para las que se alcanzan SÓLO por
//        [--texto <t>]                                   override, como la boda. Sólo filas cuyo signo
//                                                        admite la categoría; --texto acota la cola y
//                                                        no se guarda en ningún lado)
//   node scripts/reclasificar.mjs --estado             (qué corregiste, sin preguntar nada)
//   node scripts/reclasificar.mjs --quitar <linea_hash>
//
// NO escribe en el ledger. Escribe UN archivo: `data/reclasificaciones.json` (gitignored).
// Para que las correcciones surtan efecto: `node scripts/categorizar.mjs`.
//
// OVERRIDE ≠ REGLA. Acá se guarda un hecho sobre UNA transacción. La generalización
// —"todo lo que diga X es despensa"— la propone `proponer-reglas` y la aceptás vos.
// Un sistema que asciende solo tus correcciones a reglas empieza a clasificar mal en
// silencio: tres correcciones se vuelven una regla que barre cien filas que nadie miró.
//
// Las descripciones salen a TU terminal y a ningún otro lado. El archivo que se escribe
// guarda hashes y nombres de categoría — ni descripciones ni montos.
//
// LOS ACTOS VIVEN EN `lib/acciones/` (SPEC-app-local§2): `reclasificar.mjs` (las colas de revisar y
// de marcar, y quitar) y `vivienda.mjs` (`marcarMes`). Este CLI conserva sus preguntas y sus
// mensajes; qué filas entran a la cola, el juicio de cada respuesta y la escritura (0600, atómica,
// con la huella comprobada) son las MISMAS funciones que llamará la pantalla.
//
// Exit: 0 ok · 2 uso/rutas

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { abrirLedgerLectura, tablaExiste } from "./lib/ledger.mjs";
import { validarTaxonomia } from "./lib/categorizar.mjs";
import { validarLocal, RUTA_LOCAL } from "./lib/categorizacion-local.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { lineasDeMeses } from "./lib/vivienda-mensual.mjs";
import { storeVacio, normalizarStore, resumenAprendizaje } from "./lib/reclasificacion.mjs";
import { leerJsonPrivado } from "./lib/acciones/json-privado.mjs";
import { armarInsumos, leerLedger, GLOSAS_DE_ACCION } from "./lib/acciones/comun.mjs";
import * as acciones from "./lib/acciones/reclasificar.mjs";
import { marcarMes } from "./lib/acciones/vivienda.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["categoria", "convencion", "db", "desde", "estado", "hasta", "hoy", "lado", "limite", "local", "marcar", "mes", "quitar", "store", "taxonomy", "texto", "vivienda"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--estado" || a === "--vivienda") out[a.slice(2)] = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`reclasificar: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`reclasificar: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const taxPath = args.taxonomy || join(HERE, "..", "taxonomy.json");
const storePath = args.store || rutaHogar("data/reclasificaciones.json");
const HOY = args.hoy || hoyLocal();

if (!existsSync(dbPath)) { console.error(`reclasificar: no encuentro el ledger en ${dbPath}`); process.exit(2); }
const tax = JSON.parse(readFileSync(taxPath, "utf8"));
const v = validarTaxonomia(tax);
if (!v.ok) { console.error(`reclasificar: taxonomía inválida: [${v.errores.join(", ")}]`); process.exit(2); }

// La huella de lo leído viaja con el store: la escritura se niega si alguien lo escribió en el medio.
let shaStore = null;
function leerStore() {
  const l = leerJsonPrivado(storePath);
  if (!l.existe) return storeVacio();
  shaStore = l.sha;
  if (!l.ok) { console.error(`reclasificar: store corrupto o no-JSON: ${storePath}`); process.exit(2); }
  return normalizarStore(l.valor);
}

const store = leerStore();
const insumosDe = (extra = {}) => armarInsumos({ tax, store, rutas: { store: storePath }, shas: { store: shaStore }, hoy: HOY, ...extra });

// Escribe un plan simulado en ESTA corrida. Una negativa (el store cambió debajo) se dice y sale 1.
function escribir(acto, plan) {
  registrarInvocacionEscritura("reclasificar");
  const acuse = acto.aplicar(plan, { token: plan.token });
  if (!acuse.ok) {
    console.error(`reclasificar: RECHAZADO — [${acuse.motivo}] ${GLOSAS_DE_ACCION[acuse.motivo] ?? ""}`.trimEnd());
    process.exit(1);
  }
}

if (args.quitar) {
  const plan = acciones.quitar.simular(insumosDe(), args.quitar);
  escribir(acciones.quitar, plan);
  console.log(`reclasificar: ${plan.quitados} override(s) quitado(s). Corre categorizar para aplicar.`);
  process.exit(0);
}

if (args.estado) {
  const res = resumenAprendizaje(store);
  console.log(`reclasificar: ${store.overrides.length} corrección(es) guardada(s)`);
  for (const r of res) console.log(`  ${String(r.n).padStart(4)}  → ${r.categoria}`);
  if (res.length) {
    console.log("\n  Cuando una categoría junta varias correcciones, vale la pena preguntarse");
    console.log("  qué REGLA las cubriría a todas — y a quién le robaría:");
    console.log("    node scripts/proponer-reglas.mjs");
  }
  process.exit(0);
}

const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "transaccion")) { console.error("reclasificar: el ledger no tiene transacciones."); process.exit(2); }

// Un filtro que no nombra ninguna categoría se RECHAZA: si no, la lista sale vacía y se lee como
// «no hay nada que revisar». El juez de la pregunta es `validarFiltros`; acá viven sus palabras.
const filtros = {
  categoria: args.categoria, lado: args.lado, convencion: args.convencion, mes: args.mes, desde: args.desde,
  hasta: args.hasta, texto: args.texto, marcar: args.marcar, vivienda: args.vivienda, limite: args.limite,
};
const juicio = acciones.validarFiltros(filtros, tax);
if (!juicio.ok) {
  const MENSAJE = {
    "categoria-desconocida": () => `--categoria nombra categoría(s) que no existen: ${juicio.desconocidas.join(", ")}`,
    "lado-invalido": () => "--lado es `cargo` o `abono`",
    "convencion-invalida": () => "--convencion es `deuda` (tarjetas/préstamos) o `activo` (cuentas)",
    "mes-invalido": () => `--${juicio.bandera} es AAAA-MM`,
    "ventana-al-reves": () => "--desde va antes que --hasta",
    "acota-sin-marcar": () => "--desde, --hasta y --texto acotan la cola de --marcar <categoria>",
    "marcar-y-vivienda": () => "--marcar y --vivienda son dos colas distintas: una por vez",
    "marcar-destino-invalido": () => `--marcar necesita una categoría de la taxonomía (no ${tax.sin_categoria})`,
  };
  console.error(`reclasificar: ${(MENSAJE[juicio.motivo] ?? (() => `[${juicio.motivo}]`))()}`);
  process.exit(2);
}
const objetivo = juicio.objetivo;

// La categoría «actual» de cada fila sale de la MISMA composición que escribe `categorizar`
// (taxonomía con contrato de lado → reglas locales → estructura → tus overrides). Si acá se
// usara sólo la taxonomía, esta lista te mostraría filas que ya no están donde dice.
const localPath = rutaHogar(args.local || RUTA_LOCAL);
let reglasLocales = [];
let viviendaMensual = null;
if (existsSync(localPath)) {
  let raw;
  try { raw = JSON.parse(readFileSync(localPath, "utf8")); } catch { console.error(`reclasificar: ${localPath} no es JSON válido`); process.exit(2); }
  const vl = validarLocal(raw, tax);
  if (!vl.ok) { console.error(`reclasificar: ${localPath} inválido: [${vl.errores.join(", ")}]`); process.exit(2); }
  reglasLocales = vl.reglas;
  viviendaMensual = vl.vivienda;
}
const insumos = insumosDe({ local: { reglas: reglasLocales, vivienda_mensual: viviendaMensual }, ledger: leerLedger(db) });

function montoDe(centavos) {
  const abs = Math.abs(centavos);
  const entero = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `$${entero}.${String(abs % 100).padStart(2, "0")}`;
}

if (args.vivienda) {
  if (!args.mes) { console.error("reclasificar: --vivienda requiere --mes AAAA-MM"); process.exit(2); }
  const estadoMes = marcarMes.ver(insumos, { mes: args.mes });
  if (!estadoMes.ok) {
    if (estadoMes.motivo === "sin-vivienda") { console.error("reclasificar: no hay una regla de vivienda mensual declarada"); process.exit(1); }
    if (estadoMes.motivo === "mes-no-solo-transferencia") {
      console.error(`reclasificar: ${args.mes} difiere también en los retiros; elegir una transferencia no lo resuelve`); process.exit(1);
    }
    console.error(`reclasificar: ${args.mes} no es un mes AMBIGUO de vivienda`); process.exit(1);
  }
  const candidatas = estadoMes.candidatas;
  console.log(`reclasificar: ${candidatas.length} transferencia(s) candidata(s) para vivienda en ${args.mes}.`);
  console.log("  Fecha, hora, importe y descripción salen sólo a esta terminal.");
  console.log("  El archivo guarda únicamente el hash y la categoría.\n");
  for (const [i, f] of candidatas.entries()) {
    console.log(`  ${i + 1}. ${String(f.fecha).slice(0, 10)} · ${f.hora ?? "hora no disponible"} · ${montoDe(f.monto_centavos)}`);
    console.log(`     ${f.descripcion}`);
  }
  const rlVivienda = createInterface({ input: stdin, output: stdout });
  let respuesta;
  try { respuesta = (await rlVivienda.question("\n  número de la transferencia de vivienda, ENTER para salir: ")).trim(); }
  finally { rlVivienda.close(); }
  if (!respuesta) { console.log("\nreclasificar: sin cambios. No se escribió nada."); process.exit(0); }
  const n = Number(respuesta);
  if (!Number.isInteger(n) || n < 1 || n > candidatas.length) {
    console.error("reclasificar: elección inválida; no se escribió nada."); process.exit(2);
  }
  const elegida = candidatas[n - 1];
  const plan = marcarMes.simular(estadoMes, { linea_hash: elegida.linea_hash });
  if (!plan.ok) {
    console.error("reclasificar: la elección no resolvió el mes; no se escribió nada."); process.exit(1);
  }
  escribir(marcarMes, plan);
  console.log(`\nreclasificar: ${args.mes} re-simulado después de marcar:`);
  for (const linea of lineasDeMeses([plan.mes])) console.log(`  ${linea}`);
  console.log(`  ✓ override guardado en ${storePath}. Corre categorizar para aplicar.`);
  process.exit(0);
}

const estado = acciones.reclasificar.ver(insumos, filtros, juicio);
// Una respuesta, juzgada por el MISMO simulador que escribe: su veredicto (o la negativa del lote).
function veredicto(categoria, f) {
  const plan = acciones.reclasificar.simular(estado, [{ linea_hash: f.linea_hash, categoria }]);
  if (!plan.ok) {
    console.error(`reclasificar: RECHAZADO — [${plan.motivo}] ${GLOSAS_DE_ACCION[plan.motivo] ?? ""}`.trimEnd());
    process.exit(1);
  }
  return plan.veredictos[0];
}

// MARCAR EN LOTE (`--marcar <categoria>`): la misma composición, la misma escritura (un override
// por fila en el store), pero cada fila se contesta con sí/no hacia UNA categoría. Es la vía de las
// categorías `solo_override` (la boda): no hay regla que las alcance, y elegir su número de la lista
// fila por fila es la forma de equivocarse de número a la décima.
if (args.marcar != null) {
  const destino = args.marcar;
  if (!estado.ok) { console.error(`reclasificar: --marcar rechazado: [${estado.detalle}]`); process.exit(2); }
  const cola = estado.cola;
  if (!cola.length) {
    console.log(`reclasificar --marcar ${destino}: no hay filas de '${objetivo}' en esa ventana que admitan ${destino}.`);
    process.exit(0);
  }
  const pesoTotal = estado.pesoTotal;
  console.log(`reclasificar --marcar ${destino}: ${cola.length} de ${estado.total} fila(s) de '${objetivo}', las de mayor peso primero.`);
  console.log("  Las descripciones salen a esta terminal y a ningún otro lado.");
  console.log(`  s = es ${destino} · ENTER = no · q = salir (lo marcado hasta ahí se guarda)\n`);
  // Las respuestas se leen por el ITERADOR de líneas, no con `rl.question`: con la entrada por
  // tubería `question` pierde las líneas que llegaron antes de preguntar (medido: la segunda
  // respuesta de «s\ns\n» se perdía y el proceso moría a media cola). Una cola de sí/no se contesta
  // de corrido, así que tiene que poder probarse así.
  const rl = createInterface({ input: stdin, terminal: false });
  const lineas = rl[Symbol.asyncIterator]();
  let marcadas = 0, vistas = 0;
  const aceptadas = [];
  try {
    for (const [i, f] of cola.entries()) {
      const pct = ((Math.abs(f.monto_centavos) / pesoTotal) * 100).toFixed(2);
      console.log(`\n[${i + 1}/${cola.length}]  ${f.fecha}  ·  ${pct}% del movimiento total  ·  hoy: ${f.actual}${f.manual ? " (corregida a mano)" : ""}`);
      console.log(`  ${f.descripcion}`);
      stdout.write(`  ¿${destino}? (s/ENTER/q): `);
      const sig = await lineas.next();
      if (sig.done) { stdout.write("\n"); break; } // sin más entrada = salir, nunca «sí»
      const r = String(sig.value).trim().toLowerCase();
      if (r === "q") break;
      vistas += 1;
      if (r !== "s") continue;
      const val = veredicto(destino, f);
      if (!val.ok) { console.log(`  (rechazado: ${val.errores.join(", ")})`); continue; }
      aceptadas.push({ linea_hash: f.linea_hash, categoria: destino });
      marcadas += 1;
      console.log(`  ✓ → ${destino}`);
    }
  } finally {
    rl.close();
  }
  if (marcadas) {
    escribir(acciones.reclasificar, acciones.reclasificar.simular(estado, aceptadas));
    console.log(`\nreclasificar --marcar ${destino}: ${marcadas} de ${vistas} contestada(s) marcada(s), guardadas en ${storePath}.`);
    console.log("  Para que surtan efecto:   node scripts/categorizar.mjs");
  } else {
    console.log(`\nreclasificar --marcar ${destino}: ninguna marcada. No se escribió nada.`);
  }
  process.exit(0);
}

// A revisar: las que HOY caen en la categoría objetivo, ordenadas por PESO EN DINERO. La
// cobertura por conteo halaga; la que decide es la del dinero.
const aRevisar = estado.cola;

if (!aRevisar.length) {
  console.log(`reclasificar: no hay transacciones en '${objetivo}'.`);
  process.exit(0);
}

const cats = estado.cats;
const pesoTotal = estado.pesoTotal;

console.log(`reclasificar: ${aRevisar.length} de ${estado.total} fila(s) de '${objetivo}', las de mayor peso primero.`);
console.log("  Las descripciones salen a esta terminal y a ningún otro lado.");
console.log("  El archivo que se escribe guarda hashes y categorías: ni descripciones ni montos.\n");
console.log("  categorías:");
cats.forEach((c, i) => process.stdout.write(`   ${String(i).padStart(2)}. ${c.padEnd(26)}${(i + 1) % 3 === 0 ? "\n" : ""}`));
console.log("\n");

const rl = createInterface({ input: stdin, output: stdout });
let cambios = 0;
const aceptadas = [];
try {
  for (const [i, f] of aRevisar.entries()) {
    const pct = ((Math.abs(f.monto_centavos) / pesoTotal) * 100).toFixed(2);
    console.log(`\n[${i + 1}/${aRevisar.length}]  ${f.fecha}  ·  ${pct}% del movimiento total${f.manual ? "  · YA CORREGIDA" : ""}`);
    console.log(`  ${f.descripcion}`);
    const r = (await rl.question("  número de categoría, ENTER para saltar, q para salir: ")).trim().toLowerCase();
    if (r === "q") break;
    if (r === "") continue;
    const n = Number(r);
    if (!Number.isInteger(n) || n < 0 || n >= cats.length) { console.log("  (no es un número de la lista — salteada)"); continue; }
    const val = veredicto(cats[n], f);
    if (!val.ok) { console.log(`  (rechazado: ${val.errores.join(", ")})`); continue; }
    aceptadas.push({ linea_hash: f.linea_hash, categoria: cats[n] });
    cambios += 1;
    console.log(`  ✓ → ${cats[n]}`);
  }
} finally {
  rl.close();
}

if (cambios) {
  escribir(acciones.reclasificar, acciones.reclasificar.simular(estado, aceptadas));
  console.log(`\nreclasificar: ${cambios} corrección(es) guardada(s) en ${storePath}.`);
  console.log("  Para que surtan efecto:   node scripts/categorizar.mjs");
  console.log("  Para ver qué aprendiste:  node scripts/reclasificar.mjs --estado");
} else {
  console.log("\nreclasificar: sin cambios. No se escribió nada.");
}
