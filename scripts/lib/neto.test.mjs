// Tests de neto — node:test, sin deps, fixtures SINTÉTICAS o PÚBLICAS (ejemplos
// publicados de la tarifa; jamás cifras del titular).
//
// La trampa a cazar acá: una tabla mal transcrita que "funciona" (todo número que
// existe y es falso y no se queja). Antídotos:
//   1. un caso publicado por una fuente externa, calculado a mano ($25,000 → $3,451.65);
//   2. la CONSISTENCIA INTERNA de la tarifa: la cuota fija de cada renglón ES el ISR
//      acumulado del renglón anterior en su límite — si un solo número de la tabla
//      está mal transcrito, los renglones vecinos dejan de cuadrar entre sí.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DATOS_FISCALES_2026, isrMensual, subsidioAplicado, factorIntegracion,
  imssObreroMensual, netoMensual, aguinaldoNeto, proporcionAnual,
} from "./neto.mjs";

const D = DATOS_FISCALES_2026;

test("isrMensual reproduce el ejemplo PUBLICADO de la tarifa 2026: $25,000 → $3,451.65", () => {
  // fiscalapi.com/blog/tablas-isr-2026 (verificado 2026-08-10): excedente 7,466.35
  // × 21.36% = 1,594.81 + cuota fija 1,856.84 = 3,451.65
  assert.equal(isrMensual(2_500_000, D), 345_165);
});

test("CONSISTENCIA INTERNA de la tarifa: cada cuota fija cuadra con el ISR del renglón anterior", () => {
  const t = D.tarifaMensual;
  for (let k = 1; k < t.length; k++) {
    // el ISR en el último centavo del renglón k−1 debe ser ≈ la cuota fija del renglón k
    const isrEnTope = isrMensual(t[k].limInfCentavos - 1, D);
    const dif = Math.abs(isrEnTope - t[k].cuotaFijaCentavos);
    assert.ok(dif <= 2, `renglón ${k}: cuota fija ${t[k].cuotaFijaCentavos} vs ISR acumulado ${isrEnTope} (dif ${dif}¢) — tabla mal transcrita`);
  }
});

test("isrMensual: 0 o negativo no tributa; es monotónico y continuo en las fronteras", () => {
  assert.equal(isrMensual(0, D), 0);
  assert.equal(isrMensual(-100, D), 0);
  let prev = 0;
  for (const g of [1, 84_459, 84_460, 716_852, 2_500_000, 5_573_669, 42_564_200, 50_000_000]) {
    const v = isrMensual(g, D);
    assert.ok(v >= prev, `ISR bajó al subir el gravable (${g})`);
    prev = v;
  }
  // frontera: cruzar de renglón por 1 centavo no puede saltar el impuesto
  for (const fila of D.tarifaMensual.slice(1)) {
    const antes = isrMensual(fila.limInfCentavos - 1, D);
    const despues = isrMensual(fila.limInfCentavos, D);
    assert.ok(Math.abs(despues - antes) <= 2, `salto de ${antes} a ${despues} en ${fila.limInfCentavos}`);
  }
});

test("subsidio: sólo bajo el tope de gravable, y nunca deja el ISR negativo", () => {
  const isrChico = isrMensual(500_000, D); // $5,000 gravable, bajo el tope
  assert.equal(subsidioAplicado(500_000, isrChico, D), Math.min(isrChico, D.subsidioMensualCentavos));
  assert.equal(subsidioAplicado(D.subsidioTopeGravableCentavos + 1, 999_999, D), 0, "arriba del tope no hay subsidio");
  assert.equal(subsidioAplicado(10_000, 50, D), 50, "subsidio acotado al ISR: no lo vuelve negativo");
});

test("factorIntegracion: los términos de la carta del titular dan el factor esperado (30 días, 12 vac, 25%)", () => {
  const f = factorIntegracion({ diasAguinaldo: 30, diasVacaciones: 12, primaVacacionalPct: 25 });
  assert.ok(Math.abs(f - (1 + 30 / 365 + 3 / 365)) < 1e-12);
  assert.throws(() => factorIntegracion({ diasAguinaldo: -1, diasVacaciones: 12, primaVacacionalPct: 25 }));
  assert.throws(() => factorIntegracion({ diasVacaciones: 12, primaVacacionalPct: 25 }), "sin defaults silenciosos");
});

test("imssObrero: arriba del tope de 25 UMA la cuota es FIJA (el tope manda)", () => {
  const f = 1.09;
  const enTope = imssObreroMensual(10_000_000, f, D); // $100k
  const muyArriba = imssObreroMensual(30_000_000, f, D); // $300k
  assert.equal(enTope, muyArriba, "sobre el tope la cuota obrera no crece con el sueldo");
  // el valor topado, calculado a mano: SBC = 25 UMA diaria × 30.4; 2.375% + 0.4% del excedente de 3 UMA
  const sbcMensual = Math.round(25 * D.umaDiariaCentavos * 30.4);
  const excedente = sbcMensual - Math.round(3 * D.umaDiariaCentavos * 30.4);
  assert.equal(enTope, Math.round(sbcMensual * 2.375 / 100) + Math.round(excedente * 0.4 / 100));
});

test("imssObrero: bajo el tope crece con el bruto; guards de entrada", () => {
  const f = 1.09;
  assert.ok(imssObreroMensual(3_000_000, f, D) < imssObreroMensual(6_000_000, f, D));
  assert.throws(() => imssObreroMensual(1.5, f, D), "bruto no entero revienta");
  assert.throws(() => imssObreroMensual(3_000_000, 0.9, D), "factor < 1 revienta");
});

test("netoMensual: el desglose cierra renglón a renglón (neto = bruto − ISR neto − IMSS)", () => {
  const r = netoMensual({ brutoCentavos: 8_000_000, factor: 1.09, datos: D });
  assert.equal(r.ok, true);
  assert.equal(r.netoCentavos, r.brutoCentavos - (r.isrCentavos - r.subsidioCentavos) - r.imssCentavos);
  assert.ok(r.netoCentavos > 0 && r.netoCentavos < r.brutoCentavos);
  assert.equal(r.subsidioCentavos, 0, "a sueldo tech el subsidio es 0");
  assert.equal(netoMensual({ brutoCentavos: 0, factor: 1.09, datos: D }).ok, false);
});

test("aguinaldo: exento hasta 30 UMA; el excedente tributa al marginal del mes (método declarado)", () => {
  const exencion = D.exencionAguinaldoUmasDiarias * D.umaDiariaCentavos; // $3,519.30
  const chico = aguinaldoNeto({ brutoMensualCentavos: 300_000, proporcion: 1, datos: D });
  assert.equal(chico.gravableCentavos, 0, "aguinaldo bajo la exención no tributa");
  assert.equal(chico.netoCentavos, chico.brutoCentavos);
  const grande = aguinaldoNeto({ brutoMensualCentavos: 8_000_000, proporcion: 1, datos: D });
  assert.equal(grande.exentoCentavos, exencion);
  assert.equal(grande.gravableCentavos, grande.brutoCentavos - exencion);
  assert.equal(grande.isrCentavos,
    isrMensual(8_000_000 + grande.gravableCentavos, D) - isrMensual(8_000_000, D),
    "el método ES tarifa-del-mes, no otra cosa en silencio");
  assert.ok(grande.netoCentavos < grande.brutoCentavos);
});

test("aguinaldo prorrateado: proporción del año y guards", () => {
  const p = proporcionAnual("2026-09-07"); // 7-sep → 31-dic = 116 días
  assert.equal(Math.round(p * 365), 116);
  const r = aguinaldoNeto({ brutoMensualCentavos: 8_000_000, proporcion: p, datos: D });
  assert.equal(r.brutoCentavos, Math.round(8_000_000 * p));
  assert.equal(aguinaldoNeto({ brutoMensualCentavos: 8_000_000, proporcion: 0, datos: D }).ok, false);
  assert.equal(aguinaldoNeto({ brutoMensualCentavos: 8_000_000, proporcion: 1.2, datos: D }).ok, false);
  assert.throws(() => proporcionAnual("2026-09"));
});
