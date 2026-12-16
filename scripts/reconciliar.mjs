#!/usr/bin/env node
// reconciliar — snapshot + variance + reconciliación estado↔ledger (SPEC-finanzas§reconciliación).
//
// Deriva un snapshot point-in-time del ledger categorizado, lo guarda APPEND-ONLY en
// `data/base_datos/ledger.sqlite` (gitignored), y reporta variance-a-presupuesto +
// reconciliación de saldos. Reporte LEAK-SAFE por default (estados/conteos + dirección
// de variance); `--montos` muestra pesos (a TU terminal). Los snapshots reales nunca
// se trackean.
//
// Uso:
//   node scripts/reconciliar.mjs [--db <ruta>] [--presupuesto <ruta>] [--fecha YYYY-MM-DD]
//        [--montos] [--dry-run]

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  snapshotDesdeLedger, reconciliarSaldos, ventanaDeMes, serieMensual,
  participacionDeGasto, snapshotDeDeuda, progresoDeMetas, resumirTrayectoriaDeuda,
} from "./lib/reconciliar.mjs";
import {
  openLedger, abrirLedgerLectura, migrate, leerLedgerCategorizado, contarSnapshots, rangoDeFechas,
  exigirEscrituraSegura, leerTarjetas, leerPrestamos, leerMetas, tablaExiste,
  insertSnapshotCompleto, leerTrayectoriaDeuda, leerAserciones, movimientosPorEstado,
} from "./lib/ledger.mjs";
import { evaluarAserciones, resumirSaldos } from "./lib/aserciones.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["db", "desde", "dry-run", "fecha", "hasta", "montos", "periodo", "por-mes", "presupuesto"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--montos") out.montos = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--por-mes") out.porMes = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`reconciliar: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`reconciliar: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const pesos = (c) => `$${(c / 100).toFixed(2)}`;

const args = parseArgs(process.argv.slice(2));
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const presuPath = args.presupuesto || rutaHogar("data/presupuesto.json");
const fecha = args.fecha || hoyLocal();

let presupuesto = {};
if (existsSync(presuPath)) {
  try { presupuesto = JSON.parse(readFileSync(presuPath, "utf8")); }
  catch { console.error(`reconciliar: presupuesto no legible: ${presuPath}`); process.exit(2); }
}

// Vistas (--por-mes, --dry-run) NO migran: un reporte jamás cambia el schema.
// (`readOnly` de sqlite no se puede prometer: en modo WAL el motor escribe el `-shm`
// aun para leer. Se sostiene la garantía verificable, no la que suena mejor.)
const soloLectura = Boolean(args.porMes || args.dryRun);
if (!soloLectura) tomarHogarParaEscribir([dbPath], "reconciliar", "reconciliar");
const db = soloLectura ? abrirLedgerLectura(dbPath) : openLedger(dbPath);
if (!soloLectura) exigirEscrituraSegura(db, "reconciliar"), migrate(db, MIGRATIONS);

// --- VENTANA TEMPORAL (A6) ---
// Sin ventana declarada, el snapshot suma TODA la historia y la compara contra un
// presupuesto MENSUAL: "SOBRE" en todo, siempre. La ventana se declara SIEMPRE.
let ventana;
if (args.periodo) {
  ventana = ventanaDeMes(args.periodo);
  if (!ventana) { console.error("reconciliar: --periodo debe ser YYYY-MM"); process.exit(2); }
} else if (args.desde || args.hasta) {
  ventana = { desde: args.desde || "0000-01-01", hasta: args.hasta || "9999-12-31" };
} else {
  const r = rangoDeFechas(db);
  ventana = r.desde ? { desde: r.desde, hasta: r.hasta } : { desde: "0000-01-01", hasta: "9999-12-31" };
}
const filas = leerLedgerCategorizado(db, ventana);
if (filas.length === 0) {
  console.log("reconciliar: (vacío) — 0 transacciones en el ledger");
  process.exit(0);
}

const snap = snapshotDesdeLedger(filas, presupuesto, { ventana });

// --- Vista mensual: "a dónde se va el dinero" y "cómo se mueve el largo plazo" ---
// Porcentajes y conteos, NUNCA montos (los montos son opt-in con --montos, a TU terminal).
if (args.porMes) {
  const serie = serieMensual(filas);
  console.log(`reconciliar --por-mes: ventana ${ventana.desde} → ${ventana.hasta} · ${serie.length} mes(es) · ${filas.length} transacciones`);
  console.log(`\n${"mes".padEnd(9)}${"movs".padStart(6)}${"gasto".padStart(9)}${"ingreso".padStart(9)}${"neto".padStart(9)}${"cobert".padStart(7)}   participación de la salida (%)`);
  for (const b of serie) {
    const pb = participacionDeGasto(b.porCategoria);
    const part = pb.filas.slice(0, 4)
      .map((x) => `${x.categoria.replace(/^gasto\./, "")}${x.sinCategorizar ? "⚠" : ""} ${x.pct.toFixed(0)}%`).join(" · ");
    const cel = (c) => (args.montos ? pesos(c).padStart(9) : "—".padStart(9));
    console.log(`${b.mes.padEnd(9)}${String(b.n).padStart(6)}${cel(b.gasto_centavos)}${cel(b.ingreso_centavos)}${cel(b.neto_centavos)}${(pb.cobertura_pct.toFixed(0)+"%").padStart(7)}   ${part}`);
  }
  const tp = participacionDeGasto(snap.porCategoria);
  console.log(`\nparticipación de la salida en toda la ventana (cobertura de taxonomía: ${tp.cobertura_pct.toFixed(1)}%):`);
  for (const x of tp.filas)
    console.log(`  ${x.categoria.padEnd(22)} ${x.pct.toFixed(1).padStart(5)}%   ${String(x.n).padStart(4)} movs${x.sinCategorizar ? "   ⚠ SIN CATEGORIZAR" : ""}`);
  if (tp.cobertura_pct < 80)
    console.log(`\n  ⚠ cobertura ${tp.cobertura_pct.toFixed(1)}% — los porcentajes de arriba describen sobre todo lo que la\n     taxonomía NO reconoce. Refina taxonomy.json antes de decidir nada con esta vista.`);
  if (!args.montos) console.log("\n  (porcentajes y conteos; usa --montos para ver pesos en TU terminal)");
  process.exit(0);
}
const tarjetas = tablaExiste(db, "tarjeta") ? leerTarjetas(db) : [];
const prestamos = tablaExiste(db, "prestamo") ? leerPrestamos(db) : [];
const deuda = snapshotDeDeuda(tarjetas, prestamos);
if (!deuda.ok) {
  console.error(`reconciliar: RECHAZADO — payoff [${deuda.motivo}]`);
  process.exit(2);
}
const metas = progresoDeMetas(leerMetas(db), filas);

// El cotejo canónico usa las ASERCIONES que el PDF extrajo del bloque de totales y las
// vuelve a juzgar contra la suma del ledger. Restar saldos entre filas globales mezcla
// cuentas distintas; el lector viejo sólo queda como respaldo para CSV con saldo corrido,
// que por definición no produce aserción de documento.
const aserciones = leerAserciones(db);
let recon;
if (aserciones.length) {
  const evaluadas = evaluarAserciones(aserciones, movimientosPorEstado(db));
  const resumen = resumirSaldos(evaluadas);
  recon = {
    via: "aserciones-del-documento",
    verificable: resumen.evaluables + resumen.tipificados > 0,
    ok: resumen.exit === 0,
    resumen,
  };
} else {
  const legado = reconciliarSaldos(filas);
  recon = { via: "saldo-corrido-csv", ...legado };
}

if (!args.dryRun) {
  insertSnapshotCompleto(db, {
    fecha, generado_en: new Date().toISOString(), core: snap, deuda, metas,
  });
}

// --- Reporte ---
const total = contarSnapshots(db);
const numero = args.dryRun ? total + 1 : total;
console.log(`reconciliar: snapshot @ ${fecha} — ${snap.n_transacciones} transacciones, ${Object.keys(snap.porCategoria).length} categorías (snapshot #${numero}, append-only)${args.dryRun ? " [dry-run, no escrito]" : ""}`);
console.log(`  ventana: ${ventana.desde} → ${ventana.hasta} (${snap.meses_de_ventana ?? "?"} mes(es))`);
if (!snap.presupuesto_aplicable && Object.keys(presupuesto).length) {
  console.log(`  ⚠ presupuesto NO aplicable: la ventana abarca ${snap.meses_de_ventana} meses y los targets son MENSUALES.`);
  console.log("     No se calcula variance (sería un número falso). Usa --periodo YYYY-MM para un mes.");
}

const gastoCats = Object.entries(snap.porCategoria).filter(([, i]) => i.tipo === "gasto");
const variance = gastoCats
  .filter(([, i]) => i.estado !== "sin-presupuesto")
  .map(([c, i]) => `${c}=${i.estado.toUpperCase()}${args.montos ? `(${pesos(i.variance_centavos)})` : ""}`)
  .join(" ");
console.log(`  variance-a-presupuesto: ${variance || "(sin categorías presupuestadas)"}`);
console.log(`  recuperable aparte: ${filas.filter((f) => f.meta === "recuperable").length} transacción(es)${args.montos ? ` = ${pesos(snap.recuperable_centavos)}` : ""}`);
// Tres estados distintos: reconcilió · rotas · NO-VERIFICABLE. Cuando hay aserciones se
// reportan sus ecuaciones agregadas; jamás se comparan saldos de una cuenta contra otra.
let reconLinea;
if (recon.via === "aserciones-del-documento") {
  const r = recon.resumen;
  if (!recon.verificable) reconLinea = `NO-VERIFICABLE — ${r.noEvaluables} ecuación(es) sin operandos`;
  else if (recon.ok) reconLinea = `OK (${r.cuadran} cuadran${r.tipificados ? ` · ${r.tipificados} tipificada(s)` : ""} · ${r.noEvaluables} no-evaluable(s))`;
  else reconLinea = `ROTA (${r.rotas} ecuación(es) · ${r.cuadran} cuadran · ${r.noEvaluables} no-evaluable(s))`;
} else if (!recon.verificable) {
  reconLinea = `NO-VERIFICABLE [${recon.motivo}] — este CSV no trae saldo corrido; no se afirma que "cuadra"`;
} else if (recon.ok) {
  reconLinea = `OK (${recon.verificadas} saldos corridos verificados)`;
} else {
  reconLinea = `${recon.inconsistencias.length} inconsistencia(s) [${recon.inconsistencias.map((x) => `${x.fila}:${x.motivo}`).join(",")}] (${recon.verificadas} verificados)`;
}
console.log(`  reconciliación estado↔ledger (${recon.via}): ${reconLinea}`);

const previa = leerTrayectoriaDeuda(db);
const puntos = args.dryRun
  ? [...previa, { snapshot_id: (previa.at(-1)?.snapshot_id || 0) + 1, deuda_centavos: deuda.deuda_centavos }]
  : previa;
const trayectoria = resumirTrayectoriaDeuda(puntos);
console.log(`  trayectoria de payoff: ${trayectoria.puntos} punto(s) · total ${trayectoria.direccion} · último movimiento ${trayectoria.ultimo_movimiento}`);
if (!deuda.completo) console.log(`    ⚠ INCOMPLETA — ${deuda.n_sin_dato} deuda(s) sin saldo; no se asumen cero.`);
for (const h of deuda.hitos.listos) console.log(`    ✓ hecho · ${h.etiqueta} [${h.motivo}]`);
if (deuda.hitos.siguiente) {
  console.log(`    → AHORA SÍ · ${deuda.hitos.siguiente.etiqueta} (#1)`);
  for (const h of deuda.hitos.pendientes) console.log(`      después · ${h.etiqueta} (#${h.posicion}; tras ${h.precedida_por})`);
}
for (const h of deuda.hitos.sin_dato) console.log(`    ⚠ sin dato · ${h.etiqueta}`);

console.log(`  progreso de metas: ${metas.length} meta(s)`);
for (const m of metas) {
  if (!m.declarado) console.log(`    ⚠ ${m.etiqueta}: NO-DECLARADA [${m.motivo}] — no se calcula progreso`);
  else console.log(`    ${m.estado === "alcanzada" ? "✓" : "·"} ${m.etiqueta}: ${m.estado} · ${m.progreso_pct.toFixed(1)}% · ${m.n_movimientos} movimiento(s)`);
}

if (args.montos) {
  console.log(`  neto=${pesos(snap.neto_centavos)} ingreso=${pesos(snap.ingreso_centavos)} gasto=${pesos(snap.gasto_centavos)}`);
  console.log(`  deuda=${pesos(deuda.deuda_centavos)} a-favor=${pesos(deuda.a_favor_centavos)}`);
  for (const m of metas.filter((x) => x.declarado)) {
    console.log(`  meta ${m.etiqueta}: acumulado=${pesos(m.acumulado_centavos)} brecha=${pesos(m.brecha_centavos)}`);
  }
} else {
  console.log("  (leak-safe: estados/conteos, sin montos; usa --montos para ver pesos)");
}

// Exit: 0 = reconcilió OK · 1 = inconsistencias (problema de datos) · 3 = NO-VERIFICABLE
// (estructural: no había saldo con qué reconciliar — no es un verde, tampoco un error de datos).
process.exit(!recon.verificable ? 3 : recon.ok ? 0 : 1);
