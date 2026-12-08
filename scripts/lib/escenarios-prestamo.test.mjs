// Tests de escenarios-prestamo — node:test, sin deps, fixtures SINTÉTICAS.
// Correr: node --test scripts/lib/escenarios-prestamo.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { montoSugerido, escenarioPago, carenciaEntre, abonoParaSaldarEn, veredictoPagableEn } from "./escenarios-prestamo.mjs";
import { totalDelMes, normalizarCompromisos, mesesEntrePeriodos } from "./compromisos.mjs";
import { proyectar } from "./proyeccion.mjs";

// ---------- montoSugerido ----------

const PUENTE = [
  { periodo: "2026-08", centavos: 100_000 },
  { periodo: "2026-09", centavos: 40_000 },
];

test("montoSugerido: compromisos + vida×meses + colchón − efectivo, con desglose", () => {
  const r = montoSugerido({ puente: PUENTE, vidaMensualCentavos: 30_000, efectivoCentavos: 50_000, colchonCentavos: 0 });
  assert.equal(r.ok, true);
  assert.equal(r.compromisosCentavos, 140_000);
  assert.equal(r.vidaCentavos, 60_000);
  assert.equal(r.brutoCentavos, 200_000);
  assert.equal(r.netoCentavos, 150_000);
  assert.deepEqual(r.meses, ["2026-08", "2026-09"]);
});

test("montoSugerido: si el efectivo alcanza, neto=0 y se DECLARA — no un negativo confuso", () => {
  const r = montoSugerido({ puente: PUENTE, vidaMensualCentavos: 0, efectivoCentavos: 999_000 });
  assert.equal(r.netoCentavos, 0);
  assert.equal(r.sobraEfectivo, true);
});

test("GUARD montoSugerido: parámetros negativos o no enteros se RECHAZAN", () => {
  assert.equal(montoSugerido({ puente: PUENTE, vidaMensualCentavos: -1 }).ok, false);
  assert.equal(montoSugerido({ puente: PUENTE, efectivoCentavos: 10.5 }).ok, false);
});

// ---------- escenarioPago ----------

test("escenario sin interés: meses = techo(principal/pago), interés EXACTAMENTE 0", () => {
  const r = escenarioPago({ principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 30_000, inicioRepago: "2026-10", mesesCarencia: 2 });
  assert.equal(r.ok, true);
  assert.equal(r.meses, 4, "30+30+30+10");
  assert.equal(r.fechaFin, "2027-01");
  assert.equal(r.interesTotalCentavos, 0, "sin tasa NO puede aparecer interés de ningún lado");
  assert.equal(r.saldoAlPrimerPago, 100_000, "sin tasa la carencia no capitaliza");
  assert.equal(r.pagadoTotalCentavos, 100_000, "se paga exactamente el principal, ni un centavo más");
});

test("escenario con interés: la CARENCIA capitaliza y el interés total es pagado − principal", () => {
  const r = escenarioPago({ principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 30_000, inicioRepago: "2026-10", mesesCarencia: 2 });
  assert.equal(r.ok, true);
  // 12% anual = 1% mensual: dos meses de carencia ≈ 102_010
  assert.equal(r.saldoAlPrimerPago, 102_010);
  assert.ok(r.interesTotalCentavos > 2_000, "el interés de la carencia no desaparece");
  assert.equal(r.pagadoTotalCentavos, 100_000 + r.interesTotalCentavos);
  const sinCarencia = escenarioPago({ principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 30_000, inicioRepago: "2026-10", mesesCarencia: 0 });
  assert.ok(r.interesTotalCentavos > sinCarencia.interesTotalCentavos, "más carencia = más interés, siempre");
});

test("GUARD pago-no-cubre-interes: un pago menor al interés mensual se RECHAZA, no da 'muchos meses'", () => {
  // 120% anual = 10% mensual sobre 100_000 → interés mes 1 = 10_000. Pago de 9_000: imposible.
  const r = escenarioPago({ principalCentavos: 100_000, tasaAnualPct: 120, pagoCentavos: 9_000, inicioRepago: "2026-10" });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "pago-no-cubre-interes");
  assert.equal(r.interesMensualCentavos, 10_000, "y te dice cuánto tendría que superar");
});

test("GUARD no-cubre-en-10-anos: pago apenas sobre el interés no se reporta como si fuera plan", () => {
  // 12% anual = 1% mensual sobre 100_000 → interés 1_000. Pagando 1_001 el saldo baja
  // UN peso el primer mes: matemáticamente se cubre… en ~58 años. Eso no es un plan.
  const r = escenarioPago({ principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 1_001, inicioRepago: "2026-10" });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "no-cubre-en-10-anos");
  // Contraste: el mismo margen fino a tasa ALTA sí escapa (el saldo baja exponencialmente):
  const alta = escenarioPago({ principalCentavos: 100_000, tasaAnualPct: 120, pagoCentavos: 10_050, inicioRepago: "2026-10" });
  assert.equal(alta.ok, true);
  assert.equal(alta.meses, 56);
});

test("escenarioPago: entradas inválidas se rechazan con motivo", () => {
  assert.equal(escenarioPago({ principalCentavos: 0, pagoCentavos: 100, inicioRepago: "2026-10" }).motivo, "principal-invalido");
  assert.equal(escenarioPago({ principalCentavos: 100, pagoCentavos: 0, inicioRepago: "2026-10" }).motivo, "pago-invalido");
  assert.equal(escenarioPago({ principalCentavos: 100, pagoCentavos: 10, inicioRepago: "2026-10", tasaAnualPct: -1 }).motivo, "tasa-invalida");
});

test("carenciaEntre: agosto→octubre = 2 meses; nunca negativa", () => {
  assert.equal(carenciaEntre("2026-08", "2026-10"), 2);
  assert.equal(carenciaEntre("2026-10", "2026-08"), 0);
});

// ---------- totalDelMes: la misma cuenta que el escalonado, exportada ----------

test("totalDelMes coincide con lo que el escalonado pondría en ese mes (mensual + piso + único)", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "g", monto_centavos: 500 }, { etiqueta: "renta", monto_centavos: 700 }],
    eventos: [{ etiqueta: "g", deadline: "2026-09" }, { etiqueta: "renta", deadline: "indefinido" }],
    bodaPagos: [{ proveedor: "X", restante_centavos: 9_000, fecha_estimada: "2026-08-15", regla_fecha: "dias-antes", importado_en: "2026-08-10" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  const ago = totalDelMes(r, "2026-08");
  assert.equal(ago.centavos, 500 + 700 + 9_000, "mensual vigente + piso permanente + pico de boda");
  assert.equal(ago.unico.n, 1);
  const sep = totalDelMes(r, "2026-09");
  assert.equal(sep.centavos, 500 + 700, "septiembre ya sin boda");
  assert.equal(totalDelMes(r, "2026-07"), null, "el mes ancla no es parte del escalonado");
});

// ─── ABONOS puntuales (equity al vestear) ────────────────────────────────────

test("abono sin interés: baja el saldo en su mes y CORTA meses — la aritmética cierra exacta", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10" };
  const sin = escenarioPago(base);
  assert.equal(sin.meses, 10);
  const con = escenarioPago({ ...base, abonos: [{ mes: "2026-12", centavos: 20_000 }] });
  assert.equal(con.ok, true);
  assert.equal(con.meses, 8, "20k de abono a 10k/mes = 2 meses menos");
  assert.equal(con.fechaFin, "2027-05");
  assert.equal(con.abonadoCentavos, 20_000);
  assert.equal(con.pagadoTotalCentavos, 100_000, "con tasa 0 se paga el principal exacto, abono incluido");
  assert.equal(con.interesTotalCentavos, 0);
});

test("abono con interés: paga MENOS interés total que el mismo escenario sin abono", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 10_000, inicioRepago: "2026-10", mesesCarencia: 2 };
  const sin = escenarioPago(base);
  const con = escenarioPago({ ...base, abonos: [{ mes: "2027-01", centavos: 30_000 }] });
  assert.equal(con.ok, true);
  assert.ok(con.meses < sin.meses);
  assert.ok(con.interesTotalCentavos < sin.interesTotalCentavos, "el abono también ahorra interés, no sólo meses");
});

test("GUARD abono: antes del inicio del repago se RECHAZA; malformado se RECHAZA", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10" };
  assert.equal(escenarioPago({ ...base, abonos: [{ mes: "2026-09", centavos: 5_000 }] }).motivo, "abono-antes-del-inicio");
  assert.equal(escenarioPago({ ...base, abonos: [{ mes: "2026/12", centavos: 5_000 }] }).motivo, "abono-invalido");
  assert.equal(escenarioPago({ ...base, abonos: [{ mes: "2026-12", centavos: 0 }] }).motivo, "abono-invalido");
});

test("GUARD abono no usado: si cae después de cubrir el préstamo, se DICE — no desaparece", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 50_000, inicioRepago: "2026-10" };
  const r = escenarioPago({ ...base, abonos: [{ mes: "2028-01", centavos: 20_000 }] });
  assert.equal(r.ok, true);
  assert.equal(r.meses, 2, "a 50k/mes se cubre en 2 meses, mucho antes del abono");
  assert.equal(r.abonadoCentavos, 0);
  assert.equal(r.abonosNoUsados, 1, "el abono que no hizo falta queda declarado");
});

test("abono que EXCEDE el saldo: se aplica sólo lo necesario — nunca se paga de más", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10" };
  const r = escenarioPago({ ...base, abonos: [{ mes: "2026-11", centavos: 500_000 }] });
  assert.equal(r.ok, true);
  assert.equal(r.meses, 2);
  assert.equal(r.pagadoTotalCentavos, 100_000, "el sobrante del abono no se traga");
  assert.equal(r.abonadoCentavos, 80_000, "sólo lo que faltaba tras las dos cuotas");
});

// ─── SPEC-DP§P6 — columna saldo: la deuda que baja se VE ───────────────────────

test("§P6 identidad por fila: saldo_fin == round(saldo_prev×(1+i)) − (cuota+abono); con tasa", () => {
  const r = escenarioPago({ principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 30_000, inicioRepago: "2026-10", mesesCarencia: 2 });
  assert.equal(r.ok, true);
  const i = 0.12 / 12;
  let saldoPrev = r.saldoAlPrimerPago;
  for (const fila of r.calendario) {
    const esperado = Math.round(saldoPrev * (1 + i)) - fila.centavos;
    assert.equal(fila.saldo_fin_centavos, esperado, `identidad de saldo en ${fila.mes}`);
    saldoPrev = fila.saldo_fin_centavos;
  }
});

test("§P6 consistencia: el saldo del mes de saldado es 0 EXACTO y coincide con fechaFin y meses", () => {
  const r = escenarioPago({ principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 30_000, inicioRepago: "2026-10", mesesCarencia: 2 });
  assert.equal(r.calendario.length, r.meses, "una fila por mes");
  const ultima = r.calendario[r.calendario.length - 1];
  assert.equal(ultima.saldo_fin_centavos, 0, "el mes de saldado deja saldo 0 exacto");
  assert.equal(ultima.mes, r.fechaFin, "la primera fila con saldo 0 == fechaFin del escenario");
  // ninguna fila ANTES del final tiene saldo 0 (el saldado ocurre una sola vez)
  assert.ok(r.calendario.slice(0, -1).every((f) => f.saldo_fin_centavos > 0), "el saldo llega a 0 exactamente una vez, al final");
});

test("§P6 con abono: el saldo baja MÁS en el mes del abono (la deuda que baja se ve)", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10" };
  const sin = escenarioPago(base);
  const con = escenarioPago({ ...base, abonos: [{ mes: "2026-12", centavos: 30_000 }] });
  const mesAbono = con.calendario.find((f) => f.mes === "2026-12");
  const mismoSin = sin.calendario.find((f) => f.mes === "2026-12");
  assert.ok(mesAbono.saldo_fin_centavos < mismoSin.saldo_fin_centavos, "con abono la deuda queda más baja ese mes");
  assert.equal(mesAbono.saldo_fin_centavos, mismoSin.saldo_fin_centavos - 30_000, "exactamente el abono de más");
});

// ─── SPEC-DP§P1 — abonoParaSaldarEn: el abono X lo calcula el sistema ──────────

test("§P1: X calculado + escenarioPago salda EXACTO en el mes pedido (tie-back al motor real)", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10" };
  // sin interés, a 10k/mes: sin abono se cubre en 10 meses (2027-07). Pedimos saldar en dic-2026.
  const r = abonoParaSaldarEn({ ...base, saldarMes: "2026-12" });
  assert.equal(r.ok, true);
  assert.equal(r.existe, true);
  assert.equal(r.mesRealSaldado, "2026-12");
  // dic es el 3er mes (oct,nov,dic) → tras 3 cuotas de 10k quedan 70k: ese es X.
  assert.equal(r.abonoCentavos, 70_000);
  const conX = escenarioPago({ ...base, abonos: [{ mes: "2026-12", centavos: r.abonoCentavos }] });
  assert.equal(conX.fechaFin, "2026-12", "el X calculado salda EXACTAMENTE en el mes pedido");
});

test("§P1 SABOTAJE X−1: un peso menos y el mes SIGUIENTE aún tiene saldo (el test lo AFIRMA)", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10" };
  const X = abonoParaSaldarEn({ ...base, saldarMes: "2026-12" }).abonoCentavos;
  const menos = escenarioPago({ ...base, abonos: [{ mes: "2026-12", centavos: X - 1 }] });
  assert.equal(menos.ok, true);
  assert.ok(mesesEntrePeriodos("2026-12", menos.fechaFin) >= 1, "con X−1 el saldo sobrevive a diciembre: salda después");
});

test("§P1 SABOTAJE carencia sin capitalizar: con tasa>0, ignorar la carencia deja X CORTO y salda tarde", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 10_000, inicioRepago: "2026-10", mesesCarencia: 2 };
  const conCarencia = abonoParaSaldarEn({ ...base, saldarMes: "2027-03" });
  const sinCarencia = abonoParaSaldarEn({ ...base, mesesCarencia: 0, saldarMes: "2027-03" });
  assert.equal(conCarencia.ok, true);
  assert.notEqual(conCarencia.abonoCentavos, sinCarencia.abonoCentavos, "capitalizar la carencia cambia X (tasa>0)");
  // el X correcto salda exacto en el escenario CON carencia:
  assert.equal(escenarioPago({ ...base, abonos: [{ mes: "2027-03", centavos: conCarencia.abonoCentavos }] }).fechaFin, "2027-03");
  // el X que ignora la carencia queda corto → NO salda en marzo dentro del escenario real (con carencia):
  const malo = escenarioPago({ ...base, abonos: [{ mes: "2027-03", centavos: sinCarencia.abonoCentavos }] });
  assert.ok(mesesEntrePeriodos("2027-03", malo.fechaFin) >= 1, "sin capitalizar, el abono no alcanza y salda después");
});

test("§P1 ya-cubierto-antes: la cuota sola ya salda antes del mes ⇒ X=0 DECLARADO, no inventado", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 50_000, inicioRepago: "2026-10" };
  // a 50k/mes se cubre en 2 meses (2026-11). Pedir saldar en 2027-06 no requiere abono.
  const r = abonoParaSaldarEn({ ...base, saldarMes: "2027-06" });
  assert.equal(r.ok, true);
  assert.equal(r.yaCubierto, true);
  assert.equal(r.existe, false);
  assert.equal(r.abonoCentavos, 0, "X=0 se DECLARA");
  assert.equal(r.mesRealSaldado, "2026-11", "y dice el mes real, más temprano que el pedido");
});

test("§P1 convive con --abono declarado: los abonos previos se aplican ANTES de calcular X", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10" };
  const sinDeclarado = abonoParaSaldarEn({ ...base, saldarMes: "2026-12" }).abonoCentavos;
  const conDeclarado = abonoParaSaldarEn({ ...base, abonos: [{ mes: "2026-11", centavos: 20_000 }], saldarMes: "2026-12" }).abonoCentavos;
  assert.equal(conDeclarado, sinDeclarado - 20_000, "el abono declarado de nov baja el X que falta en dic");
});

test("§P1 guards: saldar antes del inicio, mes malformado, principal inválido", () => {
  const base = { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10" };
  assert.equal(abonoParaSaldarEn({ ...base, saldarMes: "2026-09" }).motivo, "saldar-antes-del-inicio");
  assert.equal(abonoParaSaldarEn({ ...base, saldarMes: "2026/12" }).motivo, "saldar-mes-malformado");
  assert.equal(abonoParaSaldarEn({ ...base, principalCentavos: 0, saldarMes: "2026-12" }).motivo, "principal-invalido");
});

// ─── SPEC-DP§P2 — veredictoPagableEn: la decisión es salida falsable ───────────
// Fixture de proyección: 6 meses, caja que aguanta salvo cuando la torcemos. La cuota vive en
// cuotasPorMes; el abono X entra sumado a la cuota de M (como haría el CLI/HTML).
const MESES_PROY = [
  { periodo: "2026-10", centavos: 20_000 },
  { periodo: "2026-11", centavos: 20_000 },
  { periodo: "2026-12", centavos: 20_000 },
  { periodo: "2027-01", centavos: 20_000 },
];
const ENTRADAS_SANAS = {
  "2026-10": { centavos: 30_000, notas: [] },
  "2026-11": { centavos: 30_000, notas: [] },
  "2026-12": { centavos: 90_000, notas: ["aguinaldo"] }, // diciembre trae aguinaldo
  "2027-01": { centavos: 30_000, notas: [] },
};

test("§P2 SÍ: proyección sin ningún mes rojo ⇒ pagable-en SÍ", () => {
  const cuotas = { "2026-10": 5_000, "2026-11": 5_000, "2026-12": 5_000 + 40_000 /* X */ };
  const proy = proyectar({ meses: MESES_PROY, cajaInicialCentavos: 50_000, entradasPorMes: ENTRADAS_SANAS, vidaMensualCentavos: 3_000, cuotasPorMes: cuotas });
  const v = veredictoPagableEn({ proyConAbono: proy, saldarMes: "2026-12" });
  assert.equal(v.pagable, true);
  assert.equal(v.saldarMes, "2026-12");
});

test("§P2 SABOTAJE torcer la caja de M hacia abajo ⇒ NO con abono-excede-caja", () => {
  const cuotaSola = { "2026-10": 5_000, "2026-11": 5_000, "2026-12": 5_000 };
  const X = 40_000;
  const conAbono = { ...cuotaSola, "2026-12": 5_000 + X };
  // aguinaldo de dic hundido: 90k → 20k, de modo que el abono X ya no cabe en M.
  const entradasTorcidas = { ...ENTRADAS_SANAS, "2026-12": { centavos: 20_000, notas: ["aguinaldo"] } };
  // caja inicial fina: el buffer acumulado no debe absorber el abono, o el rojo no aparecería.
  const proyConAbono = proyectar({ meses: MESES_PROY, cajaInicialCentavos: 10_000, entradasPorMes: entradasTorcidas, vidaMensualCentavos: 3_000, cuotasPorMes: conAbono });
  const proyConCuotaSola = proyectar({ meses: MESES_PROY, cajaInicialCentavos: 10_000, entradasPorMes: entradasTorcidas, vidaMensualCentavos: 3_000, cuotasPorMes: cuotaSola });
  const v = veredictoPagableEn({ proyConAbono, proyConCuotaSola, saldarMes: "2026-12" });
  assert.equal(v.pagable, false);
  assert.equal(v.primerRojo, "2026-12", "el rojo cae EN el mes del abono");
  assert.equal(v.restriccion, "abono-excede-caja", "sin el abono dic estaba en verde: la causa es el abono");
});

test("§P2 SABOTAJE forzar un rojo PREVIO ⇒ NO con primer-rojo correcto y restriccion caja-del-mes", () => {
  const cuotaSola = { "2026-10": 5_000, "2026-11": 5_000, "2026-12": 5_000 };
  const conAbono = { ...cuotaSola, "2026-12": 5_000 + 40_000 };
  // noviembre con un compromiso monstruoso: el puente no aguanta ANTES de llegar a dic.
  const mesesRojoPrevio = MESES_PROY.map((m) => (m.periodo === "2026-11" ? { ...m, centavos: 200_000 } : m));
  const proyConAbono = proyectar({ meses: mesesRojoPrevio, cajaInicialCentavos: 50_000, entradasPorMes: ENTRADAS_SANAS, vidaMensualCentavos: 3_000, cuotasPorMes: conAbono });
  const proyConCuotaSola = proyectar({ meses: mesesRojoPrevio, cajaInicialCentavos: 50_000, entradasPorMes: ENTRADAS_SANAS, vidaMensualCentavos: 3_000, cuotasPorMes: cuotaSola });
  const v = veredictoPagableEn({ proyConAbono, proyConCuotaSola, saldarMes: "2026-12" });
  assert.equal(v.pagable, false);
  assert.equal(v.primerRojo, "2026-11", "el primer rojo es el mes previo, no diciembre");
  assert.equal(v.restriccion, "caja-del-mes", "un rojo antes del abono no es culpa del abono");
});

test("§P2 guards: proyección inválida o mes malformado se rechazan", () => {
  assert.equal(veredictoPagableEn({ proyConAbono: null, saldarMes: "2026-12" }).motivo, "proyeccion-invalida");
  assert.equal(veredictoPagableEn({ proyConAbono: { ok: true, filas: [], primerMesNegativo: null }, saldarMes: "x" }).motivo, "saldar-mes-malformado");
});
