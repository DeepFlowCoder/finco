// Tests de proyeccion — node:test, sin deps, fixtures SINTÉTICAS.
//
// El número falso a cazar: una caja acumulada que se ve razonable pero acumuló
// mal (se probó con suma independiente fila a fila), y un "primer mes rojo" que
// señala el mes equivocado o no señala (se prueba con un caso armado a mano donde
// el rojo cae EXACTAMENTE en el mes 3 y se recupera después: el primer rojo queda).

import { test } from "node:test";
import assert from "node:assert/strict";
import { armarEntradas, proyectar, extrasAguinaldoPareja, ETIQUETA_AGUINALDO_PAREJA, extrasDeAbonosExternos, ETIQUETA_FONDEO_EXTERNO, abonosDeAguinaldo, armarPivot } from "./proyeccion.mjs";
import { escenarioPago } from "./escenarios-prestamo.mjs";

const PERIODOS = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const MESES = PERIODOS.map((p) => ({ periodo: p, centavos: 100_000 }));

// ─── SPEC-DP§P3 — aguinaldo de la pareja: sesgo conservador declarado ──────────

test("§P3: el aguinaldo de la pareja cae en CADA diciembre del horizonte, etiquetado", () => {
  const periodos = ["2026-10", "2026-11", "2026-12", "2027-06", "2027-12", "2028-12"];
  const ex = extrasAguinaldoPareja({ periodos, netoCentavos: 45_000 });
  assert.deepEqual(ex.map((e) => e.mes), ["2026-12", "2027-12", "2028-12"], "sólo los diciembres presentes");
  assert.ok(ex.every((e) => e.centavos === 45_000 && e.etiqueta === ETIQUETA_AGUINALDO_PAREJA));
});

test("§P3: ausente (0) ⇒ SIN extras — el sesgo conservador queda para que el caller lo DECLARE", () => {
  assert.deepEqual(extrasAguinaldoPareja({ periodos: ["2026-12"], netoCentavos: 0 }), []);
  assert.deepEqual(extrasAguinaldoPareja({ periodos: ["2026-12"] }), []);
});

test("§P3: negativo o no-entero ⇒ inválido (no fabrica diciembres con basura)", () => {
  assert.deepEqual(extrasAguinaldoPareja({ periodos: ["2026-12"], netoCentavos: -1 }), []);
  assert.deepEqual(extrasAguinaldoPareja({ periodos: ["2026-12"], netoCentavos: 10.5 }), []);
});

test("§P3 SABOTAJE: con aguinaldo declarado, diciembre DIFIERE de la corrida sin él", () => {
  const periodos = ["2026-11", "2026-12"];
  const base = { periodos, netoTitularCentavos: 0, netoParejaCentavos: 50_000 };
  const sin = armarEntradas({ ...base, extras: extrasAguinaldoPareja({ periodos, netoCentavos: 0 }) });
  const con = armarEntradas({ ...base, extras: extrasAguinaldoPareja({ periodos, netoCentavos: 30_000 }) });
  assert.equal(sin.porMes["2026-12"].centavos, 50_000, "sin aguinaldo pareja: sólo su neto plano");
  assert.equal(con.porMes["2026-12"].centavos, 80_000, "con aguinaldo pareja: neto + aguinaldo — un campo que se acepta CAMBIA el cuadro");
  assert.equal(con.porMes["2026-11"].centavos, 50_000, "noviembre no cambia: el aguinaldo es sólo de diciembre");
});

// ─── SPEC-DP§P7 — fuente del abono: el fondeo externo entra a caja ──────────────

test("§P7 extrasDeAbonosExternos: sólo 'externa' genera entrada de fondeo; 'caja'/sin-fuente = nada", () => {
  const abonos = [
    { mes: "2026-11", centavos: 30_000, fuente: "externa" },
    { mes: "2026-12", centavos: 20_000, fuente: "caja" },
    { mes: "2027-01", centavos: 10_000 }, // sin fuente
  ];
  const ex = extrasDeAbonosExternos(abonos);
  assert.deepEqual(ex, [{ mes: "2026-11", centavos: 30_000, etiqueta: ETIQUETA_FONDEO_EXTERNO }]);
});

test("§P7 IDENTIDAD: un abono 'externa' deja la caja de SU mes idéntica a la corrida sin ese abono", () => {
  const meses = [{ periodo: "2026-10", centavos: 0 }, { periodo: "2026-11", centavos: 0 }, { periodo: "2026-12", centavos: 0 }];
  const periodos = meses.map((m) => m.periodo);
  const abono = { mes: "2026-11", centavos: 25_000, fuente: "externa" };
  // base: 40k de entrada cada mes (vía netoPareja plano). SIN el abono: sin cuota ni fondeo.
  const entSin = armarEntradas({ periodos, netoParejaCentavos: 40_000 });
  const sin = proyectar({ meses, cajaInicialCentavos: 0, entradasPorMes: entSin.porMes, vidaMensualCentavos: 10_000, cuotasPorMes: {} });
  // CON el abono externa: sale como cuota Y su fondeo entra como extra del mismo mes.
  const entCon = armarEntradas({ periodos, netoParejaCentavos: 40_000, extras: extrasDeAbonosExternos([abono]) });
  const con = proyectar({ meses, cajaInicialCentavos: 0, entradasPorMes: entCon.porMes, vidaMensualCentavos: 10_000, cuotasPorMes: { "2026-11": 25_000 } });
  const cajaSin = sin.filas.find((f) => f.periodo === "2026-11").cajaCentavos;
  const cajaCon = con.filas.find((f) => f.periodo === "2026-11").cajaCentavos;
  assert.equal(cajaCon, cajaSin, "el fondeo externo entra y el abono sale: neto caja CERO en su mes (el rojo artefacto muere)");
  // y ningún mes posterior empeora
  assert.ok(con.filas.find((f) => f.periodo === "2026-12").cajaCentavos >= sin.filas.find((f) => f.periodo === "2026-12").cajaCentavos);
});

test("§P7 CONTRASTE: un abono 'caja' SÍ baja la caja de su mes exactamente el monto (no entra fondeo)", () => {
  const meses = [{ periodo: "2026-10", centavos: 0 }, { periodo: "2026-11", centavos: 0 }];
  const entradas = { "2026-10": { centavos: 40_000, notas: [] }, "2026-11": { centavos: 40_000, notas: [] } };
  const sin = proyectar({ meses, cajaInicialCentavos: 0, entradasPorMes: entradas, vidaMensualCentavos: 10_000, cuotasPorMes: {} });
  // 'caja' no genera extras ⇒ entradas iguales, pero sale la cuota
  const ex = extrasDeAbonosExternos([{ mes: "2026-11", centavos: 25_000, fuente: "caja" }]);
  assert.deepEqual(ex, [], "caja no fondea");
  const con = proyectar({ meses, cajaInicialCentavos: 0, entradasPorMes: entradas, vidaMensualCentavos: 10_000, cuotasPorMes: { "2026-11": 25_000 } });
  const cajaSin = sin.filas.find((f) => f.periodo === "2026-11").cajaCentavos;
  const cajaCon = con.filas.find((f) => f.periodo === "2026-11").cajaCentavos;
  assert.equal(cajaSin - cajaCon, 25_000, "caja baja exactamente el abono (sale de la caja proyectada)");
});

test("armarEntradas: pareja desde ya, el titular desde su mes con prorrateo, extras en su mes", () => {
  const r = armarEntradas({
    periodos: PERIODOS, netoTitularCentavos: 200_000, primerMesTitular: "2026-09",
    prorrateoPct: 80, netoParejaCentavos: 50_000,
    extras: [{ mes: "2026-12", centavos: 30_000, etiqueta: "aguinaldo" }],
  });
  assert.equal(r.ok, true);
  assert.equal(r.porMes["2026-08"].centavos, 50_000, "agosto: sólo pareja");
  assert.equal(r.porMes["2026-09"].centavos, 50_000 + 160_000, "sep: pareja + el titular ×80%");
  assert.equal(r.porMes["2026-10"].centavos, 50_000 + 200_000, "oct: completo");
  assert.equal(r.porMes["2026-12"].centavos, 50_000 + 200_000 + 30_000, "dic: + aguinaldo");
  assert.ok(r.porMes["2026-12"].notas.includes("aguinaldo"));
});

test("armarEntradas: guards — sin mes del titular no hay neto del titular; extras malformados revientan", () => {
  assert.equal(armarEntradas({ periodos: PERIODOS, netoTitularCentavos: 200_000 }).ok, false);
  assert.equal(armarEntradas({ periodos: PERIODOS, netoParejaCentavos: -5 }).ok, false);
  assert.equal(armarEntradas({ periodos: PERIODOS, prorrateoPct: 130 }).ok, false);
  assert.equal(armarEntradas({ periodos: PERIODOS, extras: [{ mes: "dic", centavos: 1 }] }).ok, false);
  const fuera = armarEntradas({ periodos: PERIODOS, extras: [{ mes: "2027-06", centavos: 9_999, etiqueta: "x" }] });
  assert.equal(fuera.ok, true, "un extra fuera del horizonte no revienta: simplemente no cae en ningún mes");
});

test("proyectar: la caja acumula EXACTO (verificada con suma independiente) y cierra", () => {
  const ent = armarEntradas({
    periodos: PERIODOS, netoTitularCentavos: 180_000, primerMesTitular: "2026-10",
    prorrateoPct: 100, netoParejaCentavos: 40_000,
  });
  const r = proyectar({
    meses: MESES, cajaInicialCentavos: 300_000, entradasPorMes: ent.porMes,
    vidaMensualCentavos: 60_000, cuotasPorMes: { "2026-11": 20_000, "2026-12": 20_000 },
  });
  assert.equal(r.ok, true);
  assert.equal(r.filas.length, 5);
  // suma independiente, fila a fila, sin reusar la lógica de la lib
  let caja = 300_000;
  for (const f of r.filas) {
    caja = caja + f.entradasCentavos - f.comprometidoCentavos - f.vidaCentavos - f.cuotaCentavos;
    assert.equal(f.cajaCentavos, caja, `caja desalineada en ${f.periodo}`);
    assert.equal(f.flujoCentavos, f.entradasCentavos - f.comprometidoCentavos - f.vidaCentavos - f.cuotaCentavos);
  }
  assert.equal(r.cajaFinalCentavos, caja);
});

test("proyectar: el PRIMER mes rojo queda señalado aunque la caja se recupere después", () => {
  // armado a mano: caja 100, flujo −60 por mes sin entradas, entra sueldo en el mes 4
  const ent = armarEntradas({ periodos: PERIODOS, netoTitularCentavos: 500_000, primerMesTitular: "2026-11", prorrateoPct: 100 });
  const r = proyectar({
    meses: MESES, cajaInicialCentavos: 100_000, entradasPorMes: ent.porMes,
    vidaMensualCentavos: 0, cuotasPorMes: {},
  });
  // ago: 100−100=0 (no rojo); sep: −100 ROJO; nov en adelante se recupera
  assert.equal(r.primerMesNegativo, "2026-09");
  assert.ok(r.filas[4].cajaCentavos > 0, "la caja termina positiva…");
  assert.equal(r.primerMesNegativo, "2026-09", "…pero el primer rojo NO se olvida");
});

test("proyectar: caja que nunca baja de cero → primerMesNegativo null; cero NO es rojo", () => {
  const r = proyectar({
    meses: [{ periodo: "2026-08", centavos: 100_000 }], cajaInicialCentavos: 100_000,
    entradasPorMes: {}, vidaMensualCentavos: 0, cuotasPorMes: {},
  });
  assert.equal(r.filas[0].cajaCentavos, 0);
  assert.equal(r.primerMesNegativo, null, "quedar en 0 exacto es justo, no rojo");
});

test("proyectar: guards — meses vacíos, caja no entera, vida negativa, mes malformado", () => {
  assert.equal(proyectar({ meses: [], cajaInicialCentavos: 0, vidaMensualCentavos: 0 }).ok, false);
  assert.equal(proyectar({ meses: MESES, cajaInicialCentavos: 1.5, vidaMensualCentavos: 0 }).ok, false);
  assert.equal(proyectar({ meses: MESES, cajaInicialCentavos: 0, vidaMensualCentavos: -1 }).ok, false);
  assert.equal(proyectar({ meses: [{ periodo: "agosto", centavos: 1 }], cajaInicialCentavos: 0, vidaMensualCentavos: 0 }).ok, false);
  assert.equal(proyectar({ meses: MESES, cajaInicialCentavos: 0, vidaMensualCentavos: 0, cuotasPorMes: { "2026-09": -5 } }).ok, false);
});

// ─── SPEC-DP§P3 enmienda 2 — % destinado ⇒ abono automático (fuente caja) ──────

test("§P3-e2 abonosDeAguinaldo: % sobre titular y pareja ⇒ abono en su diciembre con composición", () => {
  const extras = [
    { mes: "2026-12", centavos: 30_000, etiqueta: "aguinaldo-titular ×33%" },
    { mes: "2026-12", centavos: 20_000, etiqueta: "aguinaldo-pareja" },
    { mes: "2027-12", centavos: 90_000, etiqueta: "aguinaldo-titular" },
  ];
  const r = abonosDeAguinaldo({ extras, pctTitular: 50, pctPareja: 25 });
  assert.equal(r.ok, true);
  const dic26 = r.abonos.find((a) => a.mes === "2026-12");
  assert.equal(dic26.centavos, 15_000 + 5_000, "50%×30k + 25%×20k");
  assert.equal(dic26.fuente, "caja", "el aguinaldo ya es entrada ⇒ el abono es caja, no externa (§P7)");
  assert.deepEqual(dic26.composicion, { pctTitular: 50, pctPareja: 25, titularCentavos: 15_000, parejaCentavos: 5_000 });
  const dic27 = r.abonos.find((a) => a.mes === "2027-12");
  assert.equal(dic27.centavos, 45_000, "50%×90k (sin pareja ese mes)");
});

test("§P3-e2 GUARDS: pct fuera de 0-100 ⇒ inválido; pct>0 sobre aguinaldo NO declarado ⇒ destino-sin-aguinaldo", () => {
  assert.equal(abonosDeAguinaldo({ extras: [], pctTitular: 120 }).motivo, "pctTitular-invalido");
  assert.equal(abonosDeAguinaldo({ extras: [], pctPareja: -1 }).motivo, "pctPareja-invalido");
  // pct titular > 0 pero no hay aguinaldo-titular en los extras ⇒ rechazo (no un cero silencioso)
  assert.equal(abonosDeAguinaldo({ extras: [{ mes: "2026-12", centavos: 10, etiqueta: "aguinaldo-pareja" }], pctTitular: 50 }).motivo, "destino-sin-aguinaldo");
  // pct 0 sobre aguinaldo ausente NO es error (no se destina nada)
  assert.equal(abonosDeAguinaldo({ extras: [], pctTitular: 0, pctPareja: 0 }).ok, true);
});

test("§P3-e2 SABOTAJE número-que-no-se-queja: pct declarado CAMBIA el calendario de saldo (componible con manuales)", () => {
  const base = { principalCentavos: 200_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10" };
  const extras = [{ mes: "2026-12", centavos: 60_000, etiqueta: "aguinaldo-titular" }];
  const auto = abonosDeAguinaldo({ extras, pctTitular: 50 }); // 30k al préstamo en dic
  const sin = escenarioPago(base);
  const con = escenarioPago({ ...base, abonos: auto.abonos });
  assert.ok(con.meses < sin.meses, "el % destinado ACORTA el préstamo — un pct que no cambia el saldo es rojo");
  // componible con manuales: el auto + un manual se suman
  const conManual = escenarioPago({ ...base, abonos: [...auto.abonos, { mes: "2027-01", centavos: 20_000, fuente: "caja" }] });
  assert.ok(conManual.meses <= con.meses);
});

// ─── SPEC-DP§P8 — pivot: desglose de entradas + armarPivot con identidades ──────

test("§P8 armarEntradas.desglose: Σ del desglose == centavos, por mes (entradas por origen)", () => {
  const r = armarEntradas({
    periodos: ["2026-11", "2026-12"], netoTitularCentavos: 200_000, primerMesTitular: "2026-11",
    prorrateoPct: 80, netoParejaCentavos: 50_000, nombreTitular: "Alma", nombrePareja: "Beto",
    extras: [{ mes: "2026-12", centavos: 30_000, etiqueta: "aguinaldo-titular" }, { mes: "2026-12", centavos: 10_000, etiqueta: "aguinaldo-pareja" }],
  });
  for (const p of ["2026-11", "2026-12"]) {
    const suma = r.porMes[p].desglose.reduce((a, d) => a + d.centavos, 0);
    assert.equal(suma, r.porMes[p].centavos, `desglose de ${p} suma el total`);
  }
  assert.ok(r.porMes["2026-12"].desglose.some((d) => d.etiqueta === "aguinaldo-Alma"), "el aguinaldo del titular es un renglón derivado y se muestra con su nombre");
  assert.ok(r.porMes["2026-11"].desglose.some((d) => d.etiqueta === "neto Alma ×80%"), "el neto del titular lleva su nombre");
  assert.ok(r.porMes["2026-11"].desglose.some((d) => d.etiqueta === "neto Beto"), "el neto de la pareja lleva su nombre");
  assert.ok(r.porMes["2026-12"].desglose.some((d) => d.etiqueta === "aguinaldo-Beto"), "el aguinaldo de la pareja lleva su nombre");
});

test("§P8 armarPivot IDENTIDADES: Σrubros==tabla (entradas y comprometido) · flujo==proyectar", () => {
  const meses = [
    { periodo: "2026-11", centavos: 40_000, desglose: [{ etiqueta: "renta", centavos: 30_000 }, { etiqueta: "gimnasio", centavos: 10_000 }] },
    { periodo: "2026-12", centavos: 40_000, desglose: [{ etiqueta: "renta", centavos: 30_000 }, { etiqueta: "gimnasio", centavos: 10_000 }] },
  ];
  const ent = armarEntradas({ periodos: ["2026-11", "2026-12"], netoParejaCentavos: 50_000, extras: [{ mes: "2026-12", centavos: 30_000, etiqueta: "aguinaldo-pareja" }] });
  const cuotas = { "2026-11": 5_000, "2026-12": 5_000 };
  const proy = proyectar({ meses, cajaInicialCentavos: 10_000, entradasPorMes: ent.porMes, vidaMensualCentavos: 3_000, cuotasPorMes: cuotas });
  const cajaPorMes = {}; proy.filas.forEach((f) => { cajaPorMes[f.periodo] = f.cajaCentavos; });
  const pivot = armarPivot({ meses, entradasPorMes: ent.porMes, vidaMensualCentavos: 3_000, cuotasPorMes: cuotas, cajaPorMes });
  for (const p of ["2026-11", "2026-12"]) {
    const sumEnt = pivot.rubrosEntradas.reduce((a, r) => a + (r.porMes[p] || 0), 0);
    assert.equal(sumEnt, ent.porMes[p].centavos, `identidad (1) entradas en ${p}`);
    const sumComp = pivot.rubrosComprometido.reduce((a, r) => a + (r.porMes[p] || 0), 0);
    assert.equal(sumComp, meses.find((m) => m.periodo === p).centavos, `identidad (2) comprometido en ${p}`);
    const flujoTabla = proy.filas.find((f) => f.periodo === p).flujoCentavos;
    assert.equal(pivot.flujoPorMes[p], flujoTabla, `identidad (3) flujo en ${p}`);
  }
});

test("§P8 SABOTAJE (a) etiqueta hardcodeada: un permanente sintético nuevo APARECE como rubro (derivado)", () => {
  // el desglose viene del modelo; un rubro nuevo aparece solo. Si se hardcodeara, no aparecería.
  const meses = [{ periodo: "2026-11", centavos: 3_000, desglose: [{ etiqueta: "colegiatura-nueva", centavos: 3_000 }] }];
  const pivot = armarPivot({ meses, entradasPorMes: {}, vidaMensualCentavos: 0, cuotasPorMes: {} });
  assert.ok(pivot.rubrosComprometido.some((r) => r.etiqueta === "colegiatura-nueva"), "un rubro jamás visto aparece — se DERIVA");
});
