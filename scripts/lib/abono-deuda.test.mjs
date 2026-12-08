// Tests de abono-deuda — node:test, sin deps, fixtures SINTÉTICAS.
// Correr: node --test scripts/lib/abono-deuda.test.mjs
//
// Implements: SPEC-DP§P9. Cada claim nuevo tiene un test que lo AFIRMA, con el sabotaje
// del enunciado (X−1 ya no salda a tiempo; sin capitalizar el interés el plan queda corto).

import { test } from "node:test";
import assert from "node:assert/strict";
import { simularPlanDeuda, abonoParaSaldarTodoEn, ajusteComprometidoPorSaldado, simularPlanDeudaConReparto, tablaDeRepartos, gateDeRepartos } from "./abono-deuda.mjs";
import { normalizarCompromisos } from "./compromisos.mjs";
import { ordenPayoff } from "./tarjetas.mjs";

// Dos tarjetas + un préstamo, montos centinela evidentes. Tasa 0 salvo que se diga.
const DEUDAS = [
  { etiqueta: "cara", tipo: "tarjeta", saldoCentavos: 100_000, tasaAnualPct: 0 },
  { etiqueta: "chica", tipo: "tarjeta", saldoCentavos: 40_000, tasaAnualPct: 0 },
  { etiqueta: "prestamo", tipo: "prestamo", saldoCentavos: 60_000, tasaAnualPct: 0, programadoCentavos: 10_000, programadoRestantes: 6 },
];

// ---------- simularPlanDeuda ----------

test("simula: el abono paga EN ORDEN y la cuota liberada RUEDA a la siguiente deuda", () => {
  const r = simularPlanDeuda({ deudas: DEUDAS, abonoMensualCentavos: 50_000, inicioMes: "2026-10" });
  assert.equal(r.ok, true);
  const por = Object.fromEntries(r.porDeuda.map((d) => [d.etiqueta, d.saldadoMes]));
  // DEUDAS viene en orden de payoff: cara primero. m1: 50k a cara (queda 50k) · m2: 50k la salda.
  assert.equal(por.cara, "2026-11", "la primera del orden recibe TODO el abono hasta saldar");
  // m3: chica recibe 50k, salda con 40k y RUEDAN 10k al préstamo (la cuota liberada no se evapora)
  assert.equal(por.chica, "2026-12");
  // el préstamo se paga con su programado mientras el abono va a las tarjetas (política):
  // 60k −10k −10k −10k −10k(rueda m3) = 20k · m4: −10k programado y el abono salda los 10k
  assert.equal(por.prestamo, "2027-01");
  assert.equal(r.saldadoMes, "2027-01", "TODO salda cuando salda la última");
  assert.equal(r.programadoPagadoCentavos, 40_000, "4 mensualidades programadas");
  assert.equal(r.abonadoCentavos, 160_000, "tarjetas enteras + lo que rodó al préstamo");
  assert.equal(r.pagadoTotalCentavos, 200_000, "se paga exactamente lo que se debía, ni un centavo más");
  assert.equal(r.interesTotalCentavos, 0, "sin tasas NO puede aparecer interés de ningún lado");
});

test("simula: el préstamo recibe abono SOLO cuando ya no queda tarjeta viva", () => {
  const deudas = [
    { etiqueta: "cara", tipo: "tarjeta", saldoCentavos: 30_000, tasaAnualPct: 0 },
    { etiqueta: "prestamo", tipo: "prestamo", saldoCentavos: 60_000, tasaAnualPct: 0, programadoCentavos: 10_000, programadoRestantes: 6 },
  ];
  const r = simularPlanDeuda({ deudas, abonoMensualCentavos: 50_000, inicioMes: "2026-10" });
  // m1: tarjeta 30k salda con el abono; ruedan 20k al préstamo (que ya pagó 10k programado: queda 30k)
  // m2: programado 10k → 20k; abono 20k lo salda. Sobrante del abono NO se paga de más.
  assert.equal(r.saldadoMes, "2026-11");
  const por = Object.fromEntries(r.porDeuda.map((d) => [d.etiqueta, d.saldadoMes]));
  assert.equal(por.cara, "2026-10");
  assert.equal(por.prestamo, "2026-11");
  assert.equal(r.abonadoCentavos, 30_000 + 20_000 + 20_000, "30k tarjeta + 20k rueda m1 + 20k m2; el sobrante no se traga");
  assert.equal(r.pagadoTotalCentavos, 90_000, "se paga exactamente lo que se debía");
});

test("simula: el pago programado SE APAGA al cumplir sus meses, aunque quede saldo", () => {
  const deudas = [{ etiqueta: "prestamo", tipo: "prestamo", saldoCentavos: 100_000, tasaAnualPct: 0, programadoCentavos: 10_000, programadoRestantes: 2 }];
  const r = simularPlanDeuda({ deudas, abonoMensualCentavos: 0, inicioMes: "2026-10" });
  assert.equal(r.programadoPagadoCentavos, 20_000, "2 meses de 10k y se apaga");
  assert.equal(r.saldadoMes, null, "sin abono y sin programado el saldo queda vivo: JAMÁS se declara saldado");
  assert.equal(r.porDeuda[0].saldadoMes, null);
});

test("simula: con tasa, la identidad del saldo corre mes a mes (capitaliza → programado → abono)", () => {
  const deudas = [{ etiqueta: "cara", tipo: "tarjeta", saldoCentavos: 100_000, tasaAnualPct: 12 }];
  const r = simularPlanDeuda({ deudas, abonoMensualCentavos: 30_000, inicioMes: "2026-10" });
  assert.equal(r.ok, true);
  const i = 0.12 / 12;
  let saldoPrev = 100_000;
  let ultimo = null;
  for (const fila of r.calendario) {
    const esperado = Math.max(0, Math.round(saldoPrev * (1 + i)) - fila.abonoCentavos);
    assert.equal(fila.saldoTotalCentavos, esperado, `identidad de saldo en ${fila.mes}`);
    saldoPrev = fila.saldoTotalCentavos;
    ultimo = fila;
  }
  assert.equal(ultimo.saldoTotalCentavos, 0, "el mes de saldado deja saldo 0 EXACTO");
  assert.ok(r.interesTotalCentavos > 0, "con tasa el interés existe y es pagado − principal");
  assert.equal(r.pagadoTotalCentavos, 100_000 + r.interesTotalCentavos);
});

test("simula: un abono que no gana al interés NO se reporta como plan (saldadoMes null)", () => {
  const deudas = [{ etiqueta: "cara", tipo: "tarjeta", saldoCentavos: 100_000, tasaAnualPct: 120 }];
  const r = simularPlanDeuda({ deudas, abonoMensualCentavos: 500, inicioMes: "2026-10", mesesMax: 12 });
  assert.equal(r.saldadoMes, null);
  assert.equal(r.calendario.length, 12, "se simuló el horizonte entero y se declaró no-saldado");
});

test("simula: tasa AUSENTE se simula a 0% y se DECLARA por nombre — nunca inventada", () => {
  const deudas = [{ etiqueta: "sin-tasa", tipo: "tarjeta", saldoCentavos: 10_000, tasaAnualPct: null }];
  const r = simularPlanDeuda({ deudas, abonoMensualCentavos: 5_000, inicioMes: "2026-10" });
  assert.deepEqual(r.sinTasa, ["sin-tasa"]);
  assert.equal(r.saldadoMes, "2026-11", "a 0% declarado: 10k a 5k/mes salda en 2 meses");
});

test("GUARDS simula: entradas inválidas se RECHAZAN con motivo", () => {
  assert.equal(simularPlanDeuda({ deudas: [], abonoMensualCentavos: 1, inicioMes: "2026-10" }).motivo, "sin-deuda");
  assert.equal(simularPlanDeuda({ deudas: [{ etiqueta: "x", saldoCentavos: null }], abonoMensualCentavos: 1, inicioMes: "2026-10" }).motivo, "deuda-sin-saldo");
  assert.equal(simularPlanDeuda({ deudas: DEUDAS, abonoMensualCentavos: -1, inicioMes: "2026-10" }).motivo, "abono-invalido");
  assert.equal(simularPlanDeuda({ deudas: DEUDAS, abonoMensualCentavos: 1, inicioMes: "2026/10" }).motivo, "inicio-invalido");
  const tasaMala = [{ etiqueta: "x", saldoCentavos: 100, tasaAnualPct: -5 }];
  assert.equal(simularPlanDeuda({ deudas: tasaMala, abonoMensualCentavos: 1, inicioMes: "2026-10" }).motivo, "tasa-invalida");
});

// ---------- abonoParaSaldarTodoEn ----------

test("§P9: el X calculado salda TODO en o antes del mes pedido (tie-back al simulador)", () => {
  const r = abonoParaSaldarTodoEn({ deudas: DEUDAS, inicioMes: "2026-10", saldarMes: "2027-03" });
  assert.equal(r.ok, true);
  assert.equal(r.existe, true);
  assert.equal(r.yaCubierto, false);
  assert.equal(r.mesRealSaldado, "2027-03");
  // tie-back: el plan que devuelve ES la simulación con ese X, y salda cuando dice
  assert.equal(r.plan.saldadoMes, r.mesRealSaldado);
  assert.equal(r.plan.calendario.at(-1).saldoTotalCentavos, 0, "saldo cero EXACTO al saldar");
});

test("§P9 SABOTAJE X−1: un centavo menos y la deuda SOBREVIVE al mes pedido (AFIRMADO)", () => {
  const r = abonoParaSaldarTodoEn({ deudas: DEUDAS, inicioMes: "2026-10", saldarMes: "2027-03" });
  const menos = simularPlanDeuda({ deudas: DEUDAS, abonoMensualCentavos: r.abonoCentavos - 1, inicioMes: "2026-10" });
  assert.ok(
    menos.saldadoMes === null || menos.saldadoMes > "2027-03",
    `con X−1 (${r.abonoCentavos - 1}) salda en ${menos.saldadoMes}: NO alcanza para el mes pedido`,
  );
});

test("§P9 SABOTAJE interés no capitalizado: con tasa>0, ignorarla deja X CORTO y salda tarde", () => {
  const conTasa = [{ etiqueta: "cara", tipo: "tarjeta", saldoCentavos: 100_000, tasaAnualPct: 60 }];
  const sinTasa = [{ ...conTasa[0], tasaAnualPct: 0 }];
  const a = abonoParaSaldarTodoEn({ deudas: conTasa, inicioMes: "2026-10", saldarMes: "2027-06" });
  const b = abonoParaSaldarTodoEn({ deudas: sinTasa, inicioMes: "2026-10", saldarMes: "2027-06" });
  assert.ok(a.abonoCentavos > b.abonoCentavos, "el interés se capitaliza: con tasa el X es MAYOR");
  const malo = simularPlanDeuda({ deudas: conTasa, abonoMensualCentavos: b.abonoCentavos, inicioMes: "2026-10" });
  assert.ok(malo.saldadoMes === null || malo.saldadoMes > "2027-06", "el X que ignora el interés NO alcanza");
});

test("§P9 ya-cubierto: si los pagos programados solos saldan a tiempo, X=0 se DECLARA", () => {
  const deudas = [{ etiqueta: "prestamo", tipo: "prestamo", saldoCentavos: 60_000, tasaAnualPct: 0, programadoCentavos: 10_000, programadoRestantes: 6 }];
  const r = abonoParaSaldarTodoEn({ deudas, inicioMes: "2026-10", saldarMes: "2027-06" });
  assert.equal(r.ok, true);
  assert.equal(r.yaCubierto, true);
  assert.equal(r.existe, false);
  assert.equal(r.abonoCentavos, 0, "X=0 DECLARADO, no inventado");
  assert.equal(r.mesRealSaldado, "2027-03", "y dice el mes real, más temprano que el pedido");
});

test("§P9 mesRealSaldado puede ser ANTERIOR al pedido y se REPORTA, no se redondea", () => {
  // deuda chica contra un mes lejano: el X mínimo (1 centavo) no aplica — el X que minimiza
  // puede saldar antes. Acá: 3 meses a X constante; con X que salda en 2026-12 no hay X que
  // salde exactamente en 2027-02 si el salto es de más de un mes… se afirma la propiedad real:
  // mesRealSaldado <= saldarMes SIEMPRE, y X es el mínimo con esa propiedad.
  const deudas = [{ etiqueta: "chica", tipo: "tarjeta", saldoCentavos: 3_000, tasaAnualPct: 0 }];
  const r = abonoParaSaldarTodoEn({ deudas, inicioMes: "2026-10", saldarMes: "2027-06" });
  assert.equal(r.ok, true);
  assert.ok(r.mesRealSaldado <= "2027-06");
  const menos = simularPlanDeuda({ deudas, abonoMensualCentavos: r.abonoCentavos - 1, inicioMes: "2026-10" });
  assert.ok(menos.saldadoMes === null || menos.saldadoMes > "2027-06", "X es el MÍNIMO que cumple");
});

test("§P9 guards: saldar antes del inicio, mes malformado, sin deuda, saldo no numérico", () => {
  assert.equal(abonoParaSaldarTodoEn({ deudas: DEUDAS, inicioMes: "2026-10", saldarMes: "2026-09" }).motivo, "saldar-antes-del-inicio");
  assert.equal(abonoParaSaldarTodoEn({ deudas: DEUDAS, inicioMes: "2026-10", saldarMes: "2027/03" }).motivo, "saldar-mes-malformado");
  assert.equal(abonoParaSaldarTodoEn({ deudas: [], inicioMes: "2026-10", saldarMes: "2027-03" }).motivo, "sin-deuda");
  const sinSaldo = [{ etiqueta: "x", tipo: "tarjeta", saldoCentavos: Number.NaN, tasaAnualPct: 0 }];
  const r = abonoParaSaldarTodoEn({ deudas: sinSaldo, inicioMes: "2026-10", saldarMes: "2027-03" });
  assert.equal(r.motivo, "deuda-sin-saldo");
  assert.equal(r.etiqueta, "x", "y NOMBRA la deuda que frena todo el cálculo");
});

test("§P9 composición con el orden REAL: ordenPayoff(avalancha) manda la de mayor tasa primero", () => {
  // La lib recibe las deudas EN ORDEN; este test fija que el orden que produce
  // ordenPayoff (la fuente que usa el CLI) hace que el abono salde primero la cara en tasa.
  const tarjetas = [
    { etiqueta: "tibia", saldo_centavos: 50_000, tasa: "24", limite_centavos: 100_000, corte: 1, pago: 10 },
    { etiqueta: "cara", saldo_centavos: 50_000, tasa: "72", limite_centavos: 100_000, corte: 1, pago: 10 },
  ];
  const o = ordenPayoff(tarjetas, [], "avalancha");
  assert.deepEqual(o.filas.map((f) => f.etiqueta), ["cara", "tibia"]);
  const deudas = o.filas.map((f) => ({ etiqueta: f.etiqueta, tipo: f.tipo, saldoCentavos: f.saldo_centavos, tasaAnualPct: f.tasa }));
  const r = simularPlanDeuda({ deudas, abonoMensualCentavos: 10_000, inicioMes: "2026-10" });
  const por = Object.fromEntries(r.porDeuda.map((d) => [d.etiqueta, d.saldadoMes]));
  assert.ok(por.cara < por.tibia, "la avalancha salda la de mayor tasa PRIMERO");
  // y saldar la cara primero cuesta MENOS interés que saldar la tibia primero
  const alReves = simularPlanDeuda({ deudas: [...deudas].reverse(), abonoMensualCentavos: 10_000, inicioMes: "2026-10" });
  assert.ok(r.interesTotalCentavos < alReves.interesTotalCentavos, "el orden de payoff existe para algo: menos interés");
});

// ---------- ajusteComprometidoPorSaldado ----------

test("§P9 ajuste: el comprometido deja de cobrar el préstamo el mes DESPUÉS de saldarlo", () => {
  const r = normalizarCompromisos({
    prestamos: [{ etiqueta: "prestamo", monto_centavos: 60_000, plazo: 12, tasa: 0 }],
    gastosFijos: [{ etiqueta: "piso", monto_centavos: 5_000 }],
    eventos: [{ etiqueta: "piso", deadline: "indefinido" }],
    // el contador del préstamo exige ancla (verificado_en); sin ella cae a sinHorizonte
    verificadoEn: new Map([["prestamo|prestamo|plazo", "2026-09-13"]]), periodo: "2026-09", hoy: "2026-09-13",
  });
  const porDeuda = [{ etiqueta: "prestamo", saldadoMes: "2026-12" }];
  assert.equal(ajusteComprometidoPorSaldado(r, "2026-12", porDeuda), 0, "el mes de saldado SÍ pagó su mensualidad");
  const ajuste = ajusteComprometidoPorSaldado(r, "2027-01", porDeuda);
  assert.ok(ajuste > 0, "después de saldado, su mensualidad sale del comprometido");
  // el ajuste es EXACTAMENTE la mensualidad del préstamo (fuente: el desglose, no una cuenta nueva)
  const comp = r.compromisos.find((c) => c.origen === "prestamo" && c.etiqueta === "prestamo");
  assert.equal(ajuste, comp.mensual_centavos);
  // y nunca toca lo que no es préstamo
  const piso = r.permanentes.find((p) => p.etiqueta === "piso");
  assert.ok(piso, "el piso existe y no participa del ajuste");
});

test("§P9 ajuste: sin préstamo saldado o sin desglose, el ajuste es CERO", () => {
  const r = normalizarCompromisos({
    prestamos: [{ etiqueta: "prestamo", monto_centavos: 60_000, plazo: 12, tasa: 0 }],
    verificadoEn: new Map([["prestamo|prestamo|plazo", "2026-09-13"]]), periodo: "2026-09", hoy: "2026-09-13",
  });
  assert.equal(ajusteComprometidoPorSaldado(r, "2027-01", []), 0, "nada saldado ⇒ nada que ajustar");
  const sinSaldar = [{ etiqueta: "prestamo", saldadoMes: null }];
  assert.equal(ajusteComprometidoPorSaldado(r, "2027-01", sinSaldar), 0, "una deuda viva no ajusta");
});

// ---------- SPEC-DP§P10: repartos (el dial entre la marcada y el resto) ----------

// La marcada va PRIMERA (como la deja ordenPayoff); el resto en orden de payoff.
const DEUDAS_REPARTO = [
  { etiqueta: "familiar", tipo: "prestamo", saldoCentavos: 100_000, tasaAnualPct: 0, programadoCentavos: 5_000, programadoRestantes: 12 },
  { etiqueta: "cara", tipo: "tarjeta", saldoCentavos: 100_000, tasaAnualPct: 24 },
  { etiqueta: "chica", tipo: "tarjeta", saldoCentavos: 50_000, tasaAnualPct: 12 },
];
const RESTO_PRIMERO = [DEUDAS_REPARTO[1], DEUDAS_REPARTO[2], DEUDAS_REPARTO[0]];

// Compara dos planes "campo por campo": `porDeuda` y `sinTasa` se normalizan porque su ORDEN
// depende de la lista de deudas de entrada, que difiere entre el dial y su oráculo.
function normalizarPlan(r) {
  return {
    saldadoMes: r.saldadoMes,
    meses: r.meses,
    sinTasa: [...(r.sinTasa ?? [])].sort(),
    calendario: r.calendario,
    porDeuda: Object.fromEntries(r.porDeuda.map((d) => [d.etiqueta, { tipo: d.tipo, saldadoMes: d.saldadoMes }])),
    abonadoCentavos: r.abonadoCentavos,
    programadoPagadoCentavos: r.programadoPagadoCentavos,
    pagadoTotalCentavos: r.pagadoTotalCentavos,
    interesTotalCentavos: r.interesTotalCentavos,
  };
}

test("§P10 oráculo de identidad: pct=100 ≡ motor viejo [marcada, …resto]; pct=0 ≡ […resto, marcada]", () => {
  const cien = simularPlanDeudaConReparto({ deudas: DEUDAS_REPARTO, abonoMensualCentavos: 20_000, etiquetaMarcada: "familiar", fraccionPct: 100, inicioMes: "2026-10" });
  const oracle100 = simularPlanDeuda({ deudas: DEUDAS_REPARTO, abonoMensualCentavos: 20_000, inicioMes: "2026-10" });
  assert.deepEqual(normalizarPlan(cien), normalizarPlan(oracle100), "pct=100 es la marcada PRIMERO");

  const cero = simularPlanDeudaConReparto({ deudas: DEUDAS_REPARTO, abonoMensualCentavos: 20_000, etiquetaMarcada: "familiar", fraccionPct: 0, inicioMes: "2026-10" });
  const oracle0 = simularPlanDeuda({ deudas: RESTO_PRIMERO, abonoMensualCentavos: 20_000, inicioMes: "2026-10" });
  assert.deepEqual(normalizarPlan(cero), normalizarPlan(oracle0), "pct=0 es la marcada ÚLTIMA");
});

test("§P10 guard: fraccionPct fuera de 0..100 y marcada ausente se niegan NOMBRADAS", () => {
  const base = { deudas: DEUDAS_REPARTO, abonoMensualCentavos: 1, etiquetaMarcada: "familiar", inicioMes: "2026-10" };
  assert.equal(simularPlanDeudaConReparto({ ...base, fraccionPct: -1 }).motivo, "fraccion-invalida");
  assert.equal(simularPlanDeudaConReparto({ ...base, fraccionPct: 101 }).motivo, "fraccion-invalida");
  assert.equal(simularPlanDeudaConReparto({ ...base, fraccionPct: 10.5 }).motivo, "fraccion-invalida");
  assert.equal(simularPlanDeudaConReparto({ ...base, fraccionPct: 50, etiquetaMarcada: "inexistente" }).motivo, "marcada-ausente");
});

test("§P10 conservación: en todo mes con deuda viva el abono aplicado es X exacto (derrame)", () => {
  const r = simularPlanDeudaConReparto({ deudas: DEUDAS_REPARTO, abonoMensualCentavos: 20_000, etiquetaMarcada: "familiar", fraccionPct: 40, inicioMes: "2026-10" });
  assert.equal(r.ok, true);
  assert.ok(r.saldadoMes !== null, "la deuda se salda dentro del horizonte");
  const ultimo = r.calendario.length - 1;
  r.calendario.forEach((fila, i) => {
    if (i < ultimo) assert.equal(fila.abonoCentavos, 20_000, `mes ${fila.mes}: el derrame mantiene X exacto`);
    else assert.ok(fila.abonoCentavos <= 20_000, "el último mes paga sólo lo que falta");
  });
});

test("§P10 monotonía BAJO SU PRECONDICIÓN (marcada con la tasa mínima): saldadoMes no crece, interés no decrece", () => {
  // PRECONDICIÓN escrita, no asumida: la marcada lleva la tasa MÍNIMA (0%) y el resto tasas
  // POSITIVAS. Sin ella la propiedad NO es universal y afirmarla sería codificar una suposición
  // como ley.
  const MONO = [
    { etiqueta: "familiar", tipo: "prestamo", saldoCentavos: 100_000, tasaAnualPct: 0 },
    { etiqueta: "cara", tipo: "tarjeta", saldoCentavos: 100_000, tasaAnualPct: 24 },
  ];
  let prevMarcada = "9999-99";
  let prevInteres = -Infinity;
  for (let pct = 0; pct <= 100; pct += 10) {
    const r = simularPlanDeudaConReparto({ deudas: MONO, abonoMensualCentavos: 20_000, etiquetaMarcada: "familiar", fraccionPct: pct, inicioMes: "2026-10" });
    assert.equal(r.ok, true);
    assert.ok(r.saldadoMes !== null, `pct ${pct}: salda dentro del horizonte`);
    const marcadaMes = r.porDeuda.find((d) => d.etiqueta === "familiar").saldadoMes;
    assert.ok(marcadaMes <= prevMarcada, `pct ${pct}: la marcada no salda más tarde`);
    assert.ok(r.interesTotalCentavos >= prevInteres, `pct ${pct}: el interés total no decrece`);
    prevMarcada = marcadaMes;
    prevInteres = r.interesTotalCentavos;
  }
});

test("§P10 compuerta: niega tasa-ausente en no marcada, declara en la marcada, ignora deudas fuera de la tabla", () => {
  const deudas = [
    { etiqueta: "familiar", tipo: "prestamo", saldoCentavos: 100_000, tasaAnualPct: null },
    { etiqueta: "cara", tipo: "tarjeta", saldoCentavos: 50_000, tasaAnualPct: null },
  ];
  const estados = {
    prestamo: [{ etiqueta: "familiar", campos: [{ campo: "monto", verificado: true }] }],
    tarjeta: [
      { etiqueta: "cara", campos: [{ campo: "saldo", verificado: true }] },
      { etiqueta: "saldada", campos: [{ campo: "saldo", verificado: false }] }, // fuera de la tabla (no vive)
    ],
  };
  const gate = gateDeRepartos({ deudas, etiquetaMarcada: "familiar", estados });
  assert.equal(gate.ok, false, "la no marcada sin tasa se NIEGA");
  assert.equal(gate.marcadaSinTasa, true, "la tasa ausente de la marcada se DECLARA");
  assert.ok(gate.faltantes.some((f) => f.etiqueta === "cara" && f.campo === "tasa" && f.motivo === "tasa-ausente"));
  assert.equal(gate.faltantes.some((f) => f.etiqueta === "saldada"), false, "una deuda fuera de la tabla no grita");
  assert.equal(gate.faltantes.some((f) => f.etiqueta === "familiar"), false, "el monto verificado de la marcada no grita");
});

test("§P10 compuerta: niega por saldo/tasa NO verificado con el motivo de estadoDeCampo", () => {
  const deudas = [{ etiqueta: "cara", tipo: "tarjeta", saldoCentavos: 50_000, tasaAnualPct: 24 }];
  const gate = gateDeRepartos({ deudas, etiquetaMarcada: "cara", estados: {} });
  assert.equal(gate.ok, false);
  const motivos = Object.fromEntries(gate.faltantes.map((f) => [f.campo, f.motivo]));
  assert.equal(motivos.saldo, "nunca-verificado");
  assert.equal(motivos.tasa, "nunca-verificado");
});

test("§P10 tablaDeRepartos: 11 filas en orden del dial, Δ referencia = fila 0%", () => {
  const t = tablaDeRepartos({ deudas: DEUDAS_REPARTO, abonoMensualCentavos: 20_000, etiquetaMarcada: "familiar", inicioMes: "2026-10" });
  assert.equal(t.ok, true);
  assert.deepEqual(t.filas.map((f) => f.fraccionPct), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  assert.equal(t.filas[0].deltaInteresCentavos, null, "la fila 0% es la referencia, sin Δ");
  assert.ok(t.filas[10].saldadoMesMarcada <= t.filas[0].saldadoMesMarcada, "la marcada salda antes al 100% que al 0%");
});
