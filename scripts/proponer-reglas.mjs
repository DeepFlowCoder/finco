#!/usr/bin/env node
// proponer-reglas — mira lo que quedó en `sin-categoria` y te dice qué reglas escribir.
//
// Uso:
//   node scripts/proponer-reglas.mjs [--db <ruta>] [--taxonomy <ruta>] [--top N]
//                                    [--min-n N] [--simular "<token>"] [--ver-residuo]
//                                    [--local <ruta>] [--reclasificaciones <ruta>]
//
// SÓLO LECTURA. No escribe en el ledger, no toca taxonomy.json, no recategoriza.
// El sistema señala; vos decidís qué regla entra y en qué categoría.
//
// POR QUÉ NO VIVE DENTRO DE `categorizar`: ese comando declara en su contrato
// "NUNCA montos ni descripciones", y todo el ledger de garantías del proyecto descansa
// en que esas frases sean ciertas. Este comando SÍ muestra descripciones —tiene que
// hacerlo, la descripción es la futura regla— así que va aparte en vez de erosionar
// una garantía que ya existe.
//
// LO QUE IGUAL NO IMPRIME: **ni un peso**. Todo se reporta como % del residuo, que
// además es el número con el que se decide ("esta regla se come el 22% de lo que
// falta"). El monto absoluto no agrega nada a esa decisión.
//
// Exit: 0 ok · 2 uso/rutas

import { readFileSync, existsSync } from "node:fs";
import { abrirLedgerLectura, tablaExiste, leerTransacciones, leerMovimientosParaEstructura, convencionesPorInstitucion, leerDetallesDeTransferencia, leerTerminaciones, leerParticipantes } from "./lib/ledger.mjs";
import { validarTaxonomia } from "./lib/categorizar.mjs";
import { validarLocal, RUTA_LOCAL } from "./lib/categorizacion-local.mjs";
import { normalizarStore } from "./lib/reclasificacion.mjs";
import { categorizarLedger } from "./lib/categorizacion-ledger.mjs";
import { proponer, simular, normalizarDescripcion } from "./lib/proponer.mjs";
import { formaDeTraspaso } from "./lib/descriptor.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["db", "local", "min-n", "reclasificaciones", "simular", "taxonomy", "top", "ver-residuo"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ver-residuo") out.verResiduo = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`proponer-reglas: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`proponer-reglas: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const taxPath = args.taxonomy || "taxonomy.json";
if (!existsSync(dbPath)) { console.error(`proponer-reglas: no encuentro el ledger en ${dbPath}`); process.exit(2); }
if (!existsSync(taxPath)) { console.error(`proponer-reglas: no encuentro ${taxPath}`); process.exit(2); }

const tax = JSON.parse(readFileSync(taxPath, "utf8"));
const v = validarTaxonomia(tax);
if (v && v.ok === false) { console.error(`proponer-reglas: taxonomía inválida: ${(v.errores || []).join(", ")}`); process.exit(2); }

const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "transaccion")) { console.error("proponer-reglas: el ledger no tiene transacciones."); process.exit(2); }
// Los montos van en una consulta APARTE a propósito: `leerTransacciones` es la vista de la mitad
// de TEXTO (id, descripción, lado, institución — sin montos), y este comando necesita el peso.
const filas = db.prepare("SELECT id, descripcion, monto_centavos FROM transaccion ORDER BY id").all();

// Se reparte con la MISMA composición que escribe `categorizar` (taxonomía con contrato de lado →
// reglas locales → estructura → overrides). Si acá se usara otra, la lista propondría reglas para
// un residuo que no es el residuo real — y nadie lo notaría hasta aplicarlas y ver que la
// cobertura no se mueve. Medido 2026-10-05: con la taxonomía sola, las 8 primeras «RECOMENDADAS»
// eran traspasos.
let reglasLocales = [];
let viviendaMensual = null;
let cuentasPropias = [];
let nombresPropios = [];
const localPath = rutaHogar(args.local || RUTA_LOCAL);
if (existsSync(localPath)) {
  let raw;
  try { raw = JSON.parse(readFileSync(localPath, "utf8")); } catch { console.error(`proponer-reglas: ${localPath} no es JSON válido`); process.exit(2); }
  const vl = validarLocal(raw, tax);
  if (!vl.ok) { console.error(`proponer-reglas: ${localPath} inválido: [${vl.errores.join(", ")}]`); process.exit(2); }
  reglasLocales = vl.reglas;
  viviendaMensual = vl.vivienda;
  cuentasPropias = vl.cuentasPropias;
  nombresPropios = vl.nombresPropios;
}
const storePath = args.reclasificaciones || rutaHogar("data/reclasificaciones.json");
let store = null;
if (existsSync(storePath)) {
  try { store = normalizarStore(JSON.parse(readFileSync(storePath, "utf8"))); } catch { console.error(`proponer-reglas: ${storePath} no es JSON válido`); process.exit(2); }
}
const comp = categorizarLedger({
  texto: leerTransacciones(db), movimientos: leerMovimientosParaEstructura(db), tax, reglasLocales, viviendaMensual,
  convenciones: convencionesPorInstitucion(db), store,
  detalles: leerDetallesDeTransferencia(db), tarjetas: leerTerminaciones(db), cuentasPropias,
  nombresPropios, participantes: leerParticipantes(db).map((p) => p.nombre),
});
const catPorId = new Map(comp.asignaciones.map((a) => [a.id, a.categoria]));
const residuo = [];
const clasificadas = [];
// EXCLUIR TRASPASOS: una fila sin categoría que lleva la forma de una mecánica (una domiciliación
// sin par, p. ej.) espera ESTRUCTURA o una declaración, no una regla de comercio. Proponerle un
// token es cómo un traspaso termina en `gasto.*`. Se cuenta y se dice.
let traspasos = 0;
for (const f of filas) {
  const categoria = catPorId.get(f.id);
  const peso = Math.abs(f.monto_centavos ?? 0);
  if (categoria === tax.sin_categoria) {
    if (formaDeTraspaso(f.descripcion, tax)) { traspasos += 1; continue; }
    residuo.push({ descripcion: f.descripcion, peso });
  } else clasificadas.push({ descripcion: f.descripcion, categoria });
}

const pesoTotal = filas.reduce((s, f) => s + Math.abs(f.monto_centavos ?? 0), 0);

// GUARD: hay transacciones pero pesan cero. Eso no es un hecho sobre tu dinero — es que
// el peso no llegó (una consulta sin la columna, un nombre de campo cambiado). Sin este
// guard, el comando imprime "0.0%" en todas las filas y la lista se lee como si el
// residuo no importara. Es POBLADO ≠ REAL en su forma más barata: un número que existe,
// es falso, y no se queja. Ya pasó una vez mientras se escribía esto.
if (filas.length && pesoTotal === 0) {
  console.error("proponer-reglas: ABORTA — [peso-cero] hay transacciones pero suman cero.");
  console.error("  El ranking por dinero sería una lista de ceros disfrazada de análisis.");
  console.error("  Revisa que la consulta traiga `monto_centavos` y que el ledger no esté vacío.");
  process.exit(1);
}

const pctResiduo = pesoTotal > 0 ? (residuo.reduce((s, r) => s + r.peso, 0) / pesoTotal) * 100 : 0;

console.log(`proponer-reglas: ${filas.length} transacción(es) · ${residuo.length} sin categoría`);
console.log(`  el residuo pesa ${pctResiduo.toFixed(1)}% del dinero que se movió`);
if (traspasos) console.log(`  ${traspasos} más sin categoría llevan la FORMA de un traspaso (esperan su par o tu declaración): fuera de la lista`);
console.log(`  (porcentajes SIEMPRE sobre el residuo; este comando no imprime montos)\n`);

if (args.simular) {
  const s = simular(args.simular, { residuo, clasificadas });
  console.log(`simulación de la regla "${s.token}":`);
  console.log(`  capturaría ${s.n} transacción(es) del residuo = ${s.pct.toFixed(1)}% de lo que falta`);
  if (s.roba.length) {
    console.log(`  ⚠ LE ROBARÍA a: ${s.roba.map((r) => `${r.categoria} (${r.n})`).join(", ")}`);
    console.log("    Esas transacciones YA están bien clasificadas. Si esta regla queda en una");
    console.log("    categoría anterior, se las lleva y la cobertura global no se mueve: sólo");
    console.log("    cambiaron de lugar, en silencio.");
  } else {
    console.log("  ✓ no le roba a ninguna categoría existente");
  }
  process.exit(0);
}

if (!residuo.length) { console.log("No hay residuo: todo está clasificado."); process.exit(0); }

const { propuestas, cubiertoPct } = proponer({
  residuo, clasificadas,
  minN: Number(args["min-n"] ?? 2),
  top: Number(args.top ?? 20),
});

const buenas = propuestas.filter((p) => p.bueno);
const sospechosas = propuestas.filter((p) => p.seguro && !p.especifico);
const conflictivas = propuestas.filter((p) => !p.seguro);

const fila = (p) => `  ${(p.pct.toFixed(1) + "%").padStart(13)}  ${String(p.n).padStart(4)}  ${(p.fracInicio * 100).toFixed(0).padStart(3)}%  "${p.token}"`;

console.log(`RECOMENDADAS — no le roban a nadie Y parecen nombre de comercio:\n`);
console.log(`  ${"% del residuo".padStart(13)}  ${"movs".padStart(4)}  enc.  regla propuesta`);
for (const p of buenas) console.log(fila(p));
if (!buenas.length) console.log("  (ninguna)");

if (sospechosas.length) {
  console.log(`\nPROBABLEMENTE UBICACIÓN — no roban, pero aparecen TARDE en la descripción:\n`);
  for (const p of sospechosas) console.log(fila(p));
  console.log("\n  'enc.' = en qué % de sus apariciones el token ENCABEZA la descripción.");
  console.log("  Los descriptores de tarjeta arrancan con el comercio y terminan con avenida,");
  console.log("  ciudad y estado. Un token que nunca encabeza suele ser ubicación — y clasificar");
  console.log("  por DÓNDE compraste en vez de por QUÉ compraste no se ve en ninguna métrica:");
  console.log("  la cobertura sube igual y el tablero miente distinto.");
}

if (conflictivas.length) {
  console.log(`\nCANDIDATAS QUE ROBAN — sirven, pero mueven transacciones ya clasificadas:\n`);
  for (const p of conflictivas) {
    console.log(`  ${(p.pct.toFixed(1) + "%").padStart(13)}  ${String(p.n).padStart(4)}  "${p.token}"`);
    console.log(`  ${" ".repeat(13)}        ↳ le robaría a ${p.roba.map((r) => `${r.categoria} (${r.n})`).join(", ")}`);
  }
  console.log("\n  Ojo: `categorizar` es primer-match-gana en orden de categoría. Si una de estas");
  console.log("  entra en una categoría que va ANTES, se lleva lo de la otra y la cobertura");
  console.log("  global ni se mueve. Es la falla que ninguna métrica muestra.");
}

console.log(`\n  Aplicando sólo las recomendadas cubrirías ~${cubiertoPct.toFixed(1)}% del residuo`);
console.log(`  (≈ ${(pctResiduo * cubiertoPct / 100).toFixed(1)} puntos de cobertura global).`);
console.log("\n  Para probar un token propio antes de escribirlo:");
console.log('    node scripts/proponer-reglas.mjs --simular "tu token"');
console.log("  Para decidir grupo por grupo (tu regla queda LOCAL, gitignored, y se simula):");
console.log("    sh ops/categorias.sh grupos");
console.log("  A taxonomy.json (trackeado) sólo va lo GENÉRICO, a mano y por acto aparte: un");
console.log("  nombre de persona o un comercio local no tienen que salir de tu máquina.");

if (args.verResiduo) {
  // Opt-in explícito: acá SÍ salen descripciones completas, porque para los casos únicos
  // —los que ningún token agrupa— no hay forma de decidir sin verlos. Es tu terminal.
  const sinCubrir = residuo
    .filter((r) => !buenas.some((p) => normalizarDescripcion(r.descripcion).includes(p.token)))
    .sort((a, b) => b.peso - a.peso)
    .slice(0, 20);
  const pesoR = residuo.reduce((s, r) => s + r.peso, 0);
  console.log(`\nRESIDUO QUE NINGUNA RECOMENDADA CUBRE (top 20 por peso):\n`);
  for (const r of sinCubrir) {
    console.log(`  ${((r.peso / pesoR) * 100).toFixed(1).padStart(5)}%  ${r.descripcion.slice(0, 70)}`);
  }
}
