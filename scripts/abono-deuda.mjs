#!/usr/bin/env node
// abono-deuda — para salir de TODA la deuda (tarjetas + préstamo) en el mes M, ¿cuánto hay
// que abonar por mes? y ¿la caja del hogar lo aguanta?
//
// Implements: SPEC-DP§P9 — la generalización del instrumento `--saldar-en`/`--pagable-en`
// (SPEC-DP§P1/§P2), que hoy existe SÓLO para el préstamo familiar hipotético de
// `escenarios-prestamo.mjs`. Acá la deuda es la REAL del ledger y el reparto sigue el orden
// de payoff declarado (SPEC-finanzas§estrategia-deuda, enmienda 2026-09-20 + enmienda de
// marca concreta: avalancha sobre TODAS las deudas; la deuda MARCADA va PRIMERA por excepción
// declarada).
//
// SÓLO LECTURA: no migra, no escribe. Es una calculadora de decisión, no un registro.
//
// Uso:
//   node scripts/abono-deuda.mjs --saldar-en AAAA-MM [--metodo avalancha|bola-de-nieve|utilizacion] [--montos]
//   node scripts/abono-deuda.mjs --pagable-en AAAA-MM --vida <pesos/mes> --efectivo <pesos> [--montos]
//
// `--vida` y `--efectivo` son OBLIGATORIOS sólo con `--pagable-en` (son tus datos: el modelo
// no tiene lado del activo ni sabe tu gasto de vida — sin defaults silenciosos). El veredicto
// cruza el plan con la proyección de caja (entradas del REGISTRO − comprometido − vida −
// abono), con la MISMA regla de §P2: pagable ⟺ ningún mes rojo en el horizonte.
//
// SALIDA LEAK-SAFE POR DEFAULT: meses, posiciones, etiquetas y conteos. Pesos con --montos.
//
// Exit: 0 ok · 1 error de datos · 2 uso

import { existsSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { abrirLedgerLectura, tablaExiste, leerTarjetas, leerPrestamos, leerVerificaciones, leerGastosFijos, leerEventos, leerBodaPagos, leerIngresos, leerPrestaciones } from "./lib/ledger.mjs";
import { totalDeuda, ordenPayoff } from "./lib/tarjetas.mjs";
import { normalizarCompromisos, totalDelMes, sumarMeses, mesesEntrePeriodos } from "./lib/compromisos.mjs";
import { abonoParaSaldarTodoEn, ajusteComprometidoPorSaldado, tablaDeRepartos, gateDeRepartos, deudasDeOrdenPayoff } from "./lib/abono-deuda.mjs";
import { veredictoPagableEn } from "./lib/escenarios-prestamo.mjs";
import { planDeRegistro, leyendaDeVida } from "./lib/proyeccion-registro.mjs";
import { armarEntradas, proyectar } from "./lib/proyeccion.mjs";
import { indexar, estadoDeEntidad, confianzaDeSalida } from "./lib/verificacion.mjs";
import { extraerPaginas } from "./lib/extraer-paginas.mjs";
import { periodoDesdeNombre } from "./lib/cobertura.mjs";
import { leerPromos } from "./lib/msi.mjs";
import { DATOS_FISCALES_2026 } from "./lib/neto.mjs";
import { parseAmountToCentavos } from "./lib/ingesta.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

// LISTA BLANCA de banderas (recibo 0099): lo que no está acá se RECHAZA nombrado (exit 2) —
// una bandera mal tecleada que cae al default sale con exit 0 y una respuesta que NO era la
// pedida, el instrumento mintiendo en la dirección que tranquiliza.
const BANDERAS = new Set(["abono", "db", "efectivo", "metodo", "montos", "msi-dir", "pagable-en", "repartos", "saldar-en", "vida"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--montos") out.montos = true;
    else if (a === "--repartos") out.repartos = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`abono-deuda: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`abono-deuda: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const pesos = (c) => `$${(c / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monto = (c) => (args.montos ? pesos(c) : "·····");
const aCentavos = (raw, nombre) => {
  const c = parseAmountToCentavos(String(raw ?? "").replace(/[$\s]/g, ""));
  if (c === null || c < 0) { console.error(`abono-deuda: ${nombre} inválido (esperaba pesos, ej. 1234.56)`); process.exit(2); }
  return c;
};

const esRepartos = args.repartos === true;
const saldarMes = args["saldar-en"] || args["pagable-en"] || null;
const pagableMes = args["pagable-en"] || null;
if (!esRepartos) {
  if (!saldarMes) {
    console.error("abono-deuda: falta --saldar-en AAAA-MM (o --pagable-en AAAA-MM, que lo implica).");
    console.error("  uso: node scripts/abono-deuda.mjs --saldar-en 2027-06 [--metodo avalancha] [--montos]");
    console.error("       node scripts/abono-deuda.mjs --pagable-en 2027-06 --vida <pesos/mes> --efectivo <pesos>");
    process.exit(2);
  }
  if (!/^\d{4}-\d{2}$/.test(saldarMes)) { console.error("abono-deuda: --saldar-en/--pagable-en debe ser AAAA-MM"); process.exit(2); }
  if (pagableMes && (args.vida === undefined || args.efectivo === undefined)) {
    console.error("abono-deuda: --pagable-en exige --vida y --efectivo (son tus datos, el modelo no los tiene).");
    process.exit(2);
  }
}
if (esRepartos) {
  const tieneAbono = args.abono !== undefined;
  const tieneSaldar = args["saldar-en"] !== undefined;
  if (args["pagable-en"] !== undefined) {
    console.error("abono-deuda: --repartos no admite --pagable-en (la tabla no cruza la caja por fila); usa --abono o --saldar-en.");
    process.exit(2);
  }
  if (tieneAbono && tieneSaldar) {
    console.error("abono-deuda: --repartos admite EXACTAMENTE una fuente de X: --abono o --saldar-en (no las dos).");
    process.exit(2);
  }
  if (!tieneAbono && !tieneSaldar) {
    console.error("abono-deuda: --repartos exige --abono <pesos> o --saldar-en AAAA-MM.");
    console.error("  uso: node scripts/abono-deuda.mjs --repartos --abono 5000 [--metodo avalancha] [--montos]");
    console.error("       node scripts/abono-deuda.mjs --repartos --saldar-en 2027-06 [--metodo avalancha] [--montos]");
    process.exit(2);
  }
  if (tieneSaldar && !/^\d{4}-\d{2}$/.test(args["saldar-en"])) { console.error("abono-deuda: --saldar-en debe ser AAAA-MM"); process.exit(2); }
}
const metodo = args.metodo ?? "avalancha";

// ── el modelo: TODA la deuda del ledger ─────────────────────────────────────
const hoy = hoyLocal();
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
if (!existsSync(dbPath)) { console.error(`abono-deuda: no hay ledger en ${dbPath} — nada que leer.`); process.exit(2); }
const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "tarjeta")) {
  console.error("abono-deuda: el ledger no tiene el modelo del hogar todavía (corre onboarding-modelo primero).");
  process.exit(2);
}
const tarjetas = leerTarjetas(db);
const prestamos = leerPrestamos(db);
if (tarjetas.length === 0 && prestamos.length === 0) {
  console.log("abono-deuda: (vacío) — no hay deuda en el modelo.");
  process.exit(0);
}

// Un saldo NO numérico frena TODO el plan (doctrina totalDeuda: jamás se asume cero — un plan
// que salda sin mirar una deuda no salda nada).
const tot = totalDeuda(tarjetas, prestamos);
if (!tot.completo) {
  console.error(`abono-deuda: INCOMPLETO — ${tot.sin_dato.length} deuda(s) sin saldo numérico: ${tot.sin_dato.map((x) => x.etiqueta).join(", ")}.`);
  console.error("  No se simula con lo que falta: un plan que no mira una deuda no la salda. Completa el saldo y re-corre.");
  process.exit(1);
}
if (tot.n_deudas === 0) {
  console.log("abono-deuda: no hay deuda viva que saldar (saldos en cero o a favor). Nada que calcular — DECLARADO, no un plan con X=0.");
  process.exit(0);
}

// El pago PROGRAMADO del préstamo sale de la MISMA fuente que el comprometido
// (normalizarCompromisos), o el simulacro y la proyección cuentan dos préstamos distintos.
let msi = [];
let periodoMsi = null;
const dir = args["msi-dir"] ?? rutaHogar("data/estados_cuenta/amex");
if (existsSync(dir)) {
  const pdfs = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
  const ultimo = pdfs[pdfs.length - 1];
  if (ultimo) {
    const periodo = periodoDesdeNombre(basename(ultimo));
    if (periodo) {
      try {
        const r = leerPromos(extraerPaginas(join(dir, ultimo)));
        if (r.ok) { msi = r.promos; periodoMsi = periodo; }
      } catch { /* sin MSI: el comprometido queda corto y se avisa en el pagable */ }
    }
  }
}
const periodo = periodoMsi ?? hoy.slice(0, 7);
const verificadoEn = new Map(
  leerVerificaciones(db).map((v) => [`${v.entidad}|${v.etiqueta}|${v.campo}`, { fecha: v.verificado_en, fuente: v.fuente }]),
);
const rComp = normalizarCompromisos({
  msi, prestamos, gastosFijos: leerGastosFijos(db), eventos: leerEventos(db),
  bodaPagos: leerBodaPagos(db), verificadoEn, periodo, hoy,
});
const programadoPorPrestamo = new Map(
  rComp.compromisos.filter((c) => c.origen === "prestamo").map((c) => [c.etiqueta, { centavos: c.mensual_centavos, restantes: c.restantes }]),
);
const prestamosSinHorizonte = rComp.sinHorizonte.filter((c) => c.origen === "prestamo");

// El orden de payoff es el de `estrategia-deuda` — una sola política, un solo orden.
const o = ordenPayoff(tarjetas, prestamos, metodo);
if (!o.ok) {
  if (o.motivo === "excepcion-ambigua") {
    console.error(`abono-deuda: ⚠ CONTRADICCIÓN — ${o.etiquetas.length} deuda(s) marcadas como prioritarias: ${o.etiquetas.join(", ")}.`);
    console.error("  La excepción es para UNA deuda concreta: marca exactamente una (set-prestamo --prioritaria si).");
  } else {
    console.error(`abono-deuda: ${o.motivo} (válidos: avalancha, bola-de-nieve, utilizacion)`);
  }
  process.exit(2);
}
// UNA traducción filas → deudas, compartida con el plan de `pagos --json` (`plan.saldar_en`).
const deudas = deudasDeOrdenPayoff(o.filas, programadoPorPrestamo);

// ── el abono X que salda TODO en el mes pedido ──────────────────────────────
const inicioMes = sumarMeses(periodo, 1); // el primer pago cae el mes que viene, como el escalonado

// ── --repartos: el dial entre la deuda marcada y el resto (SPEC-DP§P10) ─────────────────
if (esRepartos) {
  const ex = o.excepcion;
  if (ex.motivo === "ninguna-marcada") {
    console.error("abono-deuda: --repartos no tiene destino: NINGUNA deuda marcada como prioritaria.");
    console.error("  El dial reparte el abono entre la deuda MARCADA y el resto; sin marca no hay dial.");
    console.error("  Puerta: node scripts/onboarding-mantenimiento.mjs set-prestamo --prioritaria si");
    process.exit(1);
  }
  if (ex.motivo === "marcada-excluida") {
    console.error(`abono-deuda: la deuda marcada (★${ex.etiqueta}) no vive (saldada o a favor) — no hay reparto que dibujar hacia una deuda que no vive.`);
    process.exit(1);
  }
  const etiquetaMarcada = ex.etiqueta;

  // X: exactamente una fuente. Fijo en TODAS las filas (sólo varía el dial).
  let xCentavos;
  let origenX;
  if (args.abono !== undefined) {
    xCentavos = aCentavos(args.abono, "--abono");
    origenX = "tecleado con --abono";
  } else {
    const resX = abonoParaSaldarTodoEn({ deudas, inicioMes, saldarMes: args["saldar-en"] });
    if (!resX.ok) { console.error(`abono-deuda: no se pudo derivar X [${resX.motivo}]${resX.etiqueta ? ` (${resX.etiqueta})` : ""}`); process.exit(1); }
    if (resX.yaCubierto) {
      console.log(`abono-deuda: --repartos con --saldar-en ${args["saldar-en"]}: yaCubierto — los pagos ya programados saldan TODO en ${resX.mesRealSaldado}; X=0, no hay abono que repartir (DECLARADO, no hay tabla).`);
      process.exit(0);
    }
    xCentavos = resX.abonoCentavos;
    origenX = `derivado de --saldar-en ${args["saldar-en"]}`;
  }

  // La compuerta: sin saldos y tasas verificados y vigentes, la tabla se NIEGA.
  const idxV = indexar(leerVerificaciones(db));
  const estadosV = { tarjeta: estadoDeEntidad("tarjeta", tarjetas, idxV, hoy), prestamo: estadoDeEntidad("prestamo", prestamos, idxV, hoy) };
  const gate = gateDeRepartos({ deudas, etiquetaMarcada, estados: estadosV });
  if (!gate.ok) {
    console.error("abono-deuda: --repartos se NIEGA — datos sin confirmar. Faltan (etiqueta·campo·motivo):");
    for (const f of gate.faltantes) console.error(`  ${f.etiqueta}·${f.campo}·${f.motivo}`);
    console.error("  Puerta: node scripts/verificar.mjs listar --plan");
    process.exit(1);
  }

  const tabla = tablaDeRepartos({ deudas, abonoMensualCentavos: xCentavos, etiquetaMarcada, inicioMes });
  if (!tabla.ok) { console.error(`abono-deuda: no se pudo calcular la tabla [${tabla.motivo}]`); process.exit(1); }

  const E = etiquetaMarcada;
  console.log(`abono-deuda — REPARTOS del abono mensual X entre la deuda marcada (★${E}) y el resto`);
  console.log(`X: ${monto(xCentavos)}${args.montos ? "" : " (--montos para verlo)"} · fijo en TODAS las filas · ${origenX}`);
  console.log("política declarada hoy: la marcada va PRIMERA (≡ fila 100%). Esta tabla NO cambia la política:");
  console.log("la enseña junto a sus alternativas. El sistema señala; la ejecución es tuya.");
  if (gate.marcadaSinTasa) console.log("★ sin tasa: simulada a 0% — DECLARADO (la premisa del instrumento: la deuda marcada no genera interés).");
  console.log("");

  const fmtMes = (mes, n) => (mes === null ? "(no salda en el horizonte)" : `${mes} (${n} meses)`);
  const montoConSigno = (c) => (c < 0 ? "-" : "+") + pesos(Math.abs(c));
  const W_PCT = 16, W_MAR = 28, W_TODO = 28, W_INT = 14;
  console.log(`  ${"% al " + E}`.padEnd(W_PCT) + `${"salda ★" + E}`.padEnd(W_MAR) + `${'salda TODO'}`.padEnd(W_TODO) + `${'interés total'}`.padEnd(W_INT) + "Δ interés vs fila 0%");
  for (const f of tabla.filas) {
    const colPct = `${String(f.fraccionPct).padStart(4)}%`;
    const colMar = fmtMes(f.saldadoMesMarcada, f.mesesMarcada);
    const colTodo = f.saldadoTodoMes ?? "(no salda en el horizonte)";
    const colInt = f.interesTotalCentavos == null ? "—" : monto(f.interesTotalCentavos);
    const colDelta = f.fraccionPct === 0
      ? "—"
      : f.deltaInteresCentavos == null
        ? "—"
        : (args.montos ? montoConSigno(f.deltaInteresCentavos) : "·····");
    const marca = f.fraccionPct === 100 ? "   ← orden declarado hoy" : "";
    console.log(`  ${colPct}`.padEnd(W_PCT) + `${colMar}`.padEnd(W_MAR) + `${colTodo}`.padEnd(W_TODO) + `${colInt}`.padEnd(W_INT) + colDelta + marca);
  }
  console.log("");
  console.log("  (porcentajes, meses y fechas; los pesos salen con --montos — sólo en tu terminal)");
  console.log("  Esto es aritmética de decisión, no asesoría: las filas se ordenan por el dial, no por mérito.");
  process.exit(0);
}

const res = abonoParaSaldarTodoEn({ deudas, inicioMes, saldarMes });
if (!res.ok) { console.error(`abono-deuda: no se pudo calcular [${res.motivo}]${res.etiqueta ? ` (${res.etiqueta})` : ""}`); process.exit(1); }

console.log(`abono-deuda — saldar TODA la deuda (${tot.n_deudas} deuda(s): ${tot.por_tipo.tarjeta > 0 ? "tarjetas" : ""}${tot.por_tipo.tarjeta > 0 && tot.por_tipo.prestamo > 0 ? " + " : ""}${tot.por_tipo.prestamo > 0 ? "préstamo" : ""}) en ${saldarMes}`);
console.log(`orden de payoff: ${metodo} · política declarada: avalancha sobre TODAS las deudas; la deuda MARCADA como prioritaria va PRIMERA (excepción declarada)`);
if (o.excepcion?.aplicada) console.log(`excepción prioritaria: ★ ${o.excepcion.etiqueta} — va PRIMERA, por encima del método.`);
console.log(`pagos desde ${inicioMes} (el mes que viene, como el escalonado de compromisos)`);

if (res.yaCubierto) {
  console.log(`\n  saldar-todo-en ${saldarMes}: X existe = no — los pagos ya programados saldan TODO en ${res.mesRealSaldado} (DECLARADO, no se inventa un abono).`);
} else {
  console.log(`\n  saldar-todo-en ${saldarMes}: X existe = sí`);
  console.log(`  abono mensual constante${args.montos ? "" : " (--montos para verlo)"}: ${monto(res.abonoCentavos)}`);
  console.log(`  total abonado: ${monto(res.plan.abonadoCentavos)} · interés total: ${monto(res.plan.interesTotalCentavos)} · pagado en total: ${monto(res.plan.pagadoTotalCentavos)}`);
  console.log(`  mes real de saldado: ${res.mesRealSaldado}${res.mesRealSaldado < saldarMes ? ` (ANTES del pedido: con abonos mensuales enteros no siempre hay un X que salde EXACTAMENTE en el mes pedido; se reporta el real, no se redondea)` : ""}`);
  if (res.plan.abonadoCentavos > 0 && res.plan.calendario.at(-1).abonoCentavos < res.abonoCentavos) {
    console.log(`  (el último mes paga sólo lo que falta: ${monto(res.plan.calendario.at(-1).abonoCentavos)})`);
  }
}
console.log(`\n  CALENDARIO DE SALDADO (quién queda en cero cuándo):`);
o.filas.forEach((f, i) => {
  const fin = res.plan.porDeuda.find((d) => d.etiqueta === f.etiqueta);
  console.log(`  ${String(i + 1).padStart(3)}. ${f.etiqueta.slice(0, 20).padEnd(20)} ${f.tipo.padEnd(9)} salda ${fin?.saldadoMes ?? "(no salda en el horizonte)"}${f.tipo === "prestamo" && programadoPorPrestamo.has(f.etiqueta) ? " · tiene pago programado en el comprometido" : ""}`);
});
for (const p of prestamosSinHorizonte) {
  console.log(`  ⚠ préstamo ${p.etiqueta}: SIN horizonte programado [${p.motivo}] — el abono lo enfrenta entero (declarado, no inventado). Verifica su plazo: node scripts/verificar.mjs`);
}
if (res.sinTasa.length) {
  console.log(`  ⚠ ${res.sinTasa.length} deuda(s) sin tasa declarada (${res.sinTasa.join(", ")}): se simularon a 0% — DECLARADO, no medido. Con interés real el X sería MAYOR.`);
}

// CONFIANZA: el plan se calcula sobre los saldos del modelo; si no están verificados, el X
// hereda la duda y la salida lo DICE (mismo patrón que estrategia-deuda).
const idxV = indexar(leerVerificaciones(db));
const estadosV = { tarjeta: estadoDeEntidad("tarjeta", tarjetas, idxV, hoy), prestamo: estadoDeEntidad("prestamo", prestamos, idxV, hoy) };
const confTot = confianzaDeSalida("deuda-total", estadosV, {});
console.log(`  ${confTot.confiable ? "·" : "⚠"} total (saldos): ${confTot.confiable ? "verificado" : `NO VERIFICADO (${confTot.n_faltan} campo(s))`}`);
if (!confTot.confiable) console.log("  ⚠ el plan se calcula sobre saldos SIN CONFIRMAR o VENCIDOS — no actúes sobre él. Corre: node scripts/verificar.mjs");

// ── --pagable-en: ¿la caja del hogar aguanta el plan? (SPEC-DP§P2, mismo veredicto) ──
if (pagableMes && !res.yaCubierto) {
  if (!periodoMsi) console.log("  ⚠ no se leyó ningún estado de Amex: el comprometido va SIN los MSI");
  const vida = aCentavos(args.vida, "--vida");
  const efectivo = aCentavos(args.efectivo, "--efectivo");

  // Horizonte: 24 meses o lo que haga falta para VER el mes pedido (un veredicto sobre un
  // mes fuera de la tabla no es veredicto).
  const nMeses = Math.max(24, mesesEntrePeriodos(periodo, pagableMes));
  const mesesModelo = [];
  for (let k = 1; k <= nMeses; k++) { const mes = sumarMeses(periodo, k); mesesModelo.push({ periodo: mes, centavos: totalDelMes(rComp, mes).centavos }); }
  const periodos = mesesModelo.map((m) => m.periodo);

  // Las entradas salen del REGISTRO (ingreso/prestacion), como en escenarios-prestamo. Lo que
  // el registro no declara se DECLARA ausente por nombre, jamás se rellena con cero. OJO: los
  // % destinados de aguinaldo (SPEC-DP§P3 enmienda 2) NO aplican acá — ese abono automático es
  // del instrumento del préstamo familiar; en ESTE plan el abono X ya ES la salida a deuda.
  const plan = planDeRegistro({ ingresos: leerIngresos(db), prestaciones: leerPrestaciones(db), periodos, datos: DATOS_FISCALES_2026 });
  console.log("");
  for (const linea of plan.notas) console.log(`  · ${linea}`);
  if (plan.contados.ingresos === 0) console.log("  ⚠ NINGÚN ingreso contado: la caja proyectada NO tiene entradas de nómina — el hogar queda subestimado (declarado, no cero silencioso).");
  console.log(`  · ${leyendaDeVida({ vidaMensualCentavos: vida, reduccionVidaPorMes: plan.reduccionVidaPorMes, montos: !!args.montos })}`);

  const ent = armarEntradas({ periodos, extras: plan.extras });
  if (!ent.ok) { console.error(`abono-deuda: pagable-en no computable — entradas inválidas [${ent.motivo}]`); process.exit(1); }

  // La mensualidad del préstamo sale del comprometido el mes DESPUÉS de saldarlo: sin este
  // ajuste la proyección castiga DOBLE (lo cobra el comprometido Y lo liquidó el abono).
  const mesesConAbono = mesesModelo.map((m) => ({ ...m, centavos: m.centavos - ajusteComprometidoPorSaldado(rComp, m.periodo, res.plan.porDeuda) }));
  const cuotasAbono = {};
  for (const c of res.plan.calendario) cuotasAbono[c.mes] = c.abonoCentavos;
  // La caja inicial es el efectivo declarado, SIN sumar principal alguno: la deuda ya existe,
  // nadie recibe dinero (a diferencia del escenario del préstamo familiar).
  const comun = { cajaInicialCentavos: efectivo, entradasPorMes: ent.porMes, vidaMensualCentavos: vida, reduccionVidaPorMes: plan.reduccionVidaPorMes };
  const proyAbono = proyectar({ ...comun, meses: mesesConAbono, cuotasPorMes: cuotasAbono });
  const proySola = proyectar({ ...comun, meses: mesesModelo, cuotasPorMes: {} });
  if (!proyAbono.ok || !proySola.ok) {
    console.error(`abono-deuda: pagable-en no computable — proyección inválida [${(proyAbono.ok ? proySola : proyAbono).motivo}]`);
    process.exit(1);
  }
  const ver = veredictoPagableEn({ proyConAbono: proyAbono, proyConCuotaSola: proySola, saldarMes: pagableMes });
  if (!ver.ok) { console.error(`abono-deuda: pagable-en ${pagableMes}: ${ver.motivo}`); process.exit(1); }
  if (ver.pagable) console.log(`  pagable-en ${pagableMes}: SÍ`);
  else console.log(`  pagable-en ${pagableMes}: NO [primer-rojo: ${ver.primerRojo}] [restriccion: ${ver.restriccion}]`);
} else if (pagableMes && res.yaCubierto) {
  console.log(`  pagable-en ${pagableMes}: SÍ por construcción — no hay abono que fondear; la caja ya está pagando ese préstamo en el comprometido.`);
}

if (!args.montos) console.log("\n  (meses, posiciones y estructura; los pesos salen con --montos — sólo en tu terminal)");
console.log("\n  Esto es aritmética de decisión, no asesoría: el sistema señala; la ejecución es tuya.");
process.exit(0);
