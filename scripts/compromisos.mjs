#!/usr/bin/env node
// compromisos — cuánto de cada mes ya está comprometido antes de gastar un peso,
// y en qué mes se libera. Las tres fuentes en una sola vista.
//
// Uso:
//   node scripts/compromisos.mjs [--msi-dir data/estados_cuenta/amex] [--montos] [--db <ruta>]
//        [--reclasificaciones <ruta>]
//
// SÓLO LEE. No escribe en el ledger ni toca el modelo.
//
// SALIDA LEAK-SAFE POR DEFAULT: meses, conteos y etiquetas. Los pesos salen con `--montos`.
//
// Exit: 0 = ok · 1 = nada que mostrar · 2 = uso.

import { existsSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { extraerPaginas } from "./lib/extraer-paginas.mjs";
import { periodoDesdeNombre } from "./lib/cobertura.mjs";
import { leerPromos } from "./lib/msi.mjs";
import { abrirLedgerLectura, leerPrestamos, leerGastosFijos, leerEventos, leerVerificaciones, leerBodaPagos, leerSeguros } from "./lib/ledger.mjs";
import { normalizarCompromisos, escalones, acumulanEnCuenta } from "./lib/compromisos.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { estadoDeLaFoto, lineasDeLaFoto } from "./lib/boda-ledger.mjs";
import { pagosDeBodaDesdeDisco, STORE_DEFAULT } from "./lib/boda-ledger-disco.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["db", "montos", "msi-dir", "reclasificaciones"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--montos") out.montos = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`compromisos: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`compromisos: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const pesos = (c) => `$${(c / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monto = (c) => (args.montos ? pesos(c) : "·····");
const hoy = hoyLocal();

// ── MSI: del estado más reciente de la carpeta ──────────────────────────────
let msi = [];
let periodoMsi = null;
const avisosMsi = [];
const dir = args["msi-dir"] ?? rutaHogar("data/estados_cuenta/amex");
if (existsSync(dir)) {
  const pdfs = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
  const ultimo = pdfs[pdfs.length - 1];
  if (ultimo) {
    const periodo = periodoDesdeNombre(basename(ultimo));
    if (!periodo) avisosMsi.push(`el archivo ${ultimo} no declara periodo en su nombre: se ignora`);
    else {
      try {
        const r = leerPromos(extraerPaginas(join(dir, ultimo)));
        if (r.ok) { msi = r.promos; periodoMsi = periodo; }
        else avisosMsi.push(`${ultimo}: lectura RECHAZADA [${r.errores.map((e) => e.motivo).join(",")}]`);
      } catch (e) { avisosMsi.push(`${ultimo}: ${e.codigo || "extraccion"}`); }
    }
  }
} else {
  avisosMsi.push(`no existe la carpeta ${dir}: el calendario va SIN promociones a meses`);
}

// ── modelo del hogar ────────────────────────────────────────────────────────
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
if (!existsSync(dbPath)) { console.error(`compromisos: no hay ledger en ${dbPath} — nada que leer.`); process.exit(2); }
const db = abrirLedgerLectura(dbPath);
const prestamos = leerPrestamos(db);
const gastosFijos = leerGastosFijos(db);
const eventos = leerEventos(db);
const seguros = leerSeguros(db);
const bodaPagos = leerBodaPagos(db); // [] si la foto no se cargó aún (migración 0010)
const verificadoEn = new Map(
  leerVerificaciones(db).map((v) => [`${v.entidad}|${v.etiqueta}|${v.campo}`, { fecha: v.verificado_en, fuente: v.fuente }]),
);

// El periodo del que se parte: el corte del último estado leído. Sin MSI, el mes en curso.
// NUNCA se adivina un mes distinto: todo el calendario cuelga de este ancla.
const periodo = periodoMsi ?? hoy.slice(0, 7);

const r = normalizarCompromisos({ msi, prestamos, gastosFijos, eventos, seguros, bodaPagos, verificadoEn, periodo, hoy });
const e = escalones(r);

// ── salida ──────────────────────────────────────────────────────────────────
console.log(`compromisos — a partir de ${periodo}${periodoMsi ? " (corte del último estado de Amex)" : " (mes en curso; no se leyó ningún estado)"}`);
for (const a of avisosMsi) console.log(`  ⚠ ${a}`);

console.log(`\n  origen       etiqueta                    mensual       quedan   se libera   horizonte`);
for (const c of r.compromisos.sort((a, b) => a.restantes - b.restantes)) {
  console.log(`  ${c.origen.padEnd(11)} ${String(c.etiqueta).slice(0, 24).padEnd(24)} ${monto(c.mensual_centavos).padStart(12)}` +
    ` ${String(c.restantes).padStart(8)}   ${String(sumarSeguro(periodo, c.restantes)).padEnd(9)}  ${c.horizonte}${c.modelo ? `/${c.modelo}` : ""}`);
}
if (!r.compromisos.length) console.log("  (ninguno con horizonte conocido)");

if (r.permanentes.length) {
  console.log(`\n  PERMANENTES — declarados sin fecha de fin (eso ES el dato, no un faltante):`);
  for (const p of r.permanentes) {
    console.log(`  ${p.origen.padEnd(11)} ${String(p.etiqueta).slice(0, 24).padEnd(24)} ${monto(p.mensual_centavos).padStart(12)}`);
  }
}

// NO TODO LO QUE SALE SE GASTA. Un gasto fijo declarado `transferencia-interna` (un plan
// personal de retiro, un ahorro programado) sale de la cuenta de diario todos los meses —por
// eso está en las tablas de arriba, que es lo que la caja siente— pero NO se consume: acumula
// en una cuenta propia. Sin esta línea se lee idéntico a la renta, y el ahorro de alguien
// desaparece de su patrimonio sin que nada lo diga. SPEC-FINANZAS§2, enmienda 2026-09-06.
const acumulan = acumulanEnCuenta(r);
if (acumulan.length) {
  console.log(`\n  SALE PERO NO SE GASTA — cambia de bolsillo, no desaparece:`);
  for (const a of acumulan) {
    console.log(`  ${a.origen.padEnd(11)} ${String(a.etiqueta).slice(0, 24).padEnd(24)} ${monto(a.mensual_centavos).padStart(12)}   → acumula en ${a.cuenta_destino}`);
  }
  console.log("  Ya está contado arriba como salida del mes (la cuenta de diario lo siente).");
  console.log("  Lo que NO hay que hacer es restarlo del patrimonio: sigue siendo suyo.");
}

if (r.unicos.length) {
  const foto = bodaPagos[0]?.importado_en ?? "?";
  console.log(`\n  BODA — pagos ÚNICOS por mes (foto del ${foto}; re-exporta el CSV y boda.mjs --cargar para actualizarla):`);
  for (const u of r.unicos) {
    const notas = [];
    if (u.atrasados) notas.push(`${u.atrasados} con fecha ya pasada, arrastrados a este mes`);
    if (u.sinParsear) notas.push(`${u.sinParsear} con fecha por default, no por dato`);
    console.log(`  ${u.periodo}   ${String(u.n).padStart(2)} pago(s) ${monto(u.centavos).padStart(12)}${notas.length ? `   (${notas.join(" · ")})` : ""}`);
  }
  console.log("  Se suman SÓLO en su mes — son un pico, no una renta. El ledger cuenta gasto.boda");
  console.log("  aparte: sumar los dos duplicaría (mismo patrón que mecanica.*).");
  // La doble cuenta REAL: un pago ya marcado gasto.boda en el ledger que la foto todavía cuenta
  // como pendiente (y que arriba se arrastró como atrasado). Se mide; la cura es re-exportar.
  const led = pagosDeBodaDesdeDisco(db, { storePath: args.reclasificaciones || STORE_DEFAULT });
  const est = estadoDeLaFoto({ importadoEn: bodaPagos[0]?.importado_en ?? null, pagos: led.pagos });
  for (const l of lineasDeLaFoto(est, { motivo: led.ok ? null : led.motivo })) console.log(`  ${l}`);
}

if (r.sinHorizonte.length) {
  console.log(`\n  SIN HORIZONTE — se pagan igual, pero no sabemos hasta cuándo:`);
  for (const s of r.sinHorizonte) {
    console.log(`  ${s.origen.padEnd(11)} ${String(s.etiqueta).slice(0, 24).padEnd(24)} ` +
      `${(Number.isInteger(s.mensual_centavos) ? monto(s.mensual_centavos) : "—").padStart(12)}   [${s.motivo}]`);
  }
  console.log("  Entran al PISO de todos los meses. No se descartan: sacarlos del total haría");
  console.log("  parecer que sobra mes, que es el error caro.");
}

if (e.tramos.length) {
  console.log(`\n  tramo                    meses   por mes        se libera al final del tramo`);
  for (const t of e.tramos) {
    const rango = t.desde === t.hasta ? t.desde : `${t.desde} → ${t.hasta}`;
    const lib = t.libera_al_final?.length
      ? `${t.libera_al_final.length}× ${[...new Set(t.libera_al_final.map((p) => p.origen))].join("/")} · ${monto(t.libera_al_final.reduce((a, p) => a + p.mensual_centavos, 0))}`
      : "—";
    const pico = t.unico ? `  ← pico: ${t.unico.n} pago(s) de boda` : "";
    console.log(`  ${rango.padEnd(24)} ${String(t.meses).padStart(5)}   ${monto(t.centavos).padStart(12)}   ${lib}${pico}`);
  }
}
if (e.piso_centavos) {
  console.log(`\n  piso mensual sin fecha de fin : ${monto(e.piso_centavos)}`);
  if (e.piso_permanente_centavos) console.log(`    de los cuales, permanentes por declaración : ${monto(e.piso_permanente_centavos)}`);
  if (e.piso_desconocido_centavos) console.log(`    de los cuales, horizonte DESCONOCIDO       : ${monto(e.piso_desconocido_centavos)}`);
}

if (e.incompleto) {
  console.log(`\n  ⚠ INCOMPLETO — ${r.sinHorizonte.length} compromiso(s) sin horizonte.`);
  console.log(`    ${e.ultimo_mes ? `${e.ultimo_mes} es cuándo se apaga lo ÚLTIMO que sabemos fechar` : "no hay ni un compromiso que sepamos fechar"},`);
  console.log("    NO cuándo dejas de deber. Para cerrarlo:");
  for (const s of r.sinHorizonte) {
    if (s.motivo === "sin-evento-con-deadline") {
      console.log(`      node scripts/onboarding-mantenimiento.mjs set-evento --etiqueta "${s.etiqueta}" --deadline YYYY-MM`);
      console.log(`        …o --deadline indefinido si no se termina de pagar nunca (renta, servicios).`);
    } else if (s.motivo === "sin-ancla") {
      console.log(`      node scripts/verificar.mjs marcar --entidad prestamo --etiqueta "${s.etiqueta}" --campo plazo --fuente contrato`);
    } else if (s.motivo === "agotado") {
      console.log(`      ${s.etiqueta}: el plazo restante se agotó según su última verificación. Re-decláralo:`);
      console.log(`      node scripts/onboarding-mantenimiento.mjs set-prestamo --etiqueta "${s.etiqueta}" --plazo <meses> --fuente contrato`);
    }
  }
} else if (e.ultimo_mes) {
  console.log(`\n  ✓ COMPLETO — todo lo comprometido tiene fecha. El último mes es ${e.ultimo_mes}.`);
}

const deMemoria = r.compromisos.filter((c) => c.horizonte === "derivado-de-declarado");
if (deMemoria.length) {
  console.log(`\n  ⚠ ${deMemoria.length} horizonte(s) apoyados en un dato DECLARADO de memoria:` +
    ` ${deMemoria.map((c) => c.etiqueta).join(", ")}`);
  console.log("    El calendario los usa, pero no valen lo mismo que uno sacado del contrato.");
  console.log("    Cuando tengas el papel: repite el set con --fuente contrato|portal.");
}

if (!args.montos) console.log("\n  (los montos salen con --montos)");
console.log("\n  la mensualidad de un préstamo NO está en el modelo: se calcula desde saldo, tasa y");
console.log("  plazo. Si tu recibo dice otra cosa, el que está mal es alguno de esos tres.");
process.exit(r.compromisos.length || r.sinHorizonte.length ? 0 : 1);

function sumarSeguro(p, n) {
  let x = String(p).slice(0, 7);
  for (let i = 0; i < n; i++) {
    const [a, m] = x.split("-").map(Number);
    x = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
  }
  return x;
}
