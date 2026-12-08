// Tests del MODO AHORRO (`plan-ahorro.mjs`, PR-2 del plan de salida de deudas; SPEC-tablero§14-I).
// Fixtures 100% SINTÉTICOS: montos, tasas, etiquetas y fechas inventados acá.
//
// Lo que defienden, en orden de cuánto duele si se rompe:
//   1. Que los DOS órdenes gasten lo MISMO por mes (si no, «lo que cuesta la alternativa» compararía
//      dos presupuestos distintos y la recomendación ganaría por construcción).
//   2. Que una tarjeta sin diferido medido deje su escenario «por lo que se sabe» (acept. PR-2).
//   3. Que el orden recomendado sea el de D-B: tarjetas por tasa, luego los demás préstamos, al final
//      el marcado con su abono FIJO = saldo ÷ plazo.
//   4. Que nada se rellene: sin ingreso completo no hay escenario, y el nivel por defecto se DICE.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  construirModoAhorro, parametrosDelPlan, nivelesVisibles, tramosDeTarjeta, deudasDeLosOrdenes,
  ORDENES_DE_PLAN, MOTIVOS_DE_AHORRO, MSI_PLAZO_SUPUESTO,
  colchonDelPlan, REGLAS_DEL_PLAN, REGLA_COLCHON_CON_META, ETIQUETA_META_COLCHON, FUENTES_DEL_COLCHON,
  COLCHON_PREVIO_FRACCION, COLCHON_MESES_OBJETIVO,
} from "./plan-ahorro.mjs";
import { progresoDeHorizonte } from "./progreso-horizonte.mjs";
import { FUENTES_DEL_COLCHON as FUENTES_DEL_COLCHON_CONTRATO } from "./pagos-contrato.mjs";
import { ORDENES_DEL_PLAN } from "./pagos-contrato.mjs";
import { ordenPayoff } from "./tarjetas.mjs";

const HOY = "2026-10-06";
const TARJETAS = [
  { etiqueta: "Alfa", saldo_centavos: 900000, tasa: "48", institucion: "bbva" },
  { etiqueta: "Beta", saldo_centavos: 400000, tasa: "36", institucion: "santander/Beta" },
];
const PRESTAMOS = [
  { etiqueta: "Familiar", monto_centavos: 1200000, plazo: "24", tasa: "0", prioritaria: 1 },
  { etiqueta: "Nomina", monto_centavos: 2400000, plazo: "30", tasa: "14", prioritaria: 0 },
];
const MES = (necesario, discrecional, mixto, sincat) => ({ n: 80, necesario, discrecional, mixto, deuda: 0, "sin-categoria": sincat, unico: 0, mecanica: 0, vivienda: 0, ingreso_visto: 0, porDia: {} });
const GASTO = { "2026-07": MES(1500000, 500000, 200000, 200000), "2026-08": MES(1500000, 500000, 200000, 200000), "2026-09": MES(1500000, 0, 0, 0) };
const INGRESO = [{ etiqueta: "Uno", modalidad: "observado", neto_centavos: 4000000 }];

/** Todas las tarjetas con su diferido MEDIDO en cero (sin MSI): ningún escenario ciego. */
const tramosMedidos = (tarjetas = TARJETAS) => new Map(tarjetas.map((t) => [t.etiqueta, tramosDeTarjeta({ etiqueta: t.etiqueta, totalCentavos: t.saldo_centavos, diferidoCentavos: 0 })]));

function armar({ tramosPor = tramosMedidos(), decl = {}, ingresos = INGRESO, gastoPorMes = GASTO, prestamos = PRESTAMOS, tarjetas = TARJETAS, horizonte = null } = {}) {
  return construirModoAhorro({
    hoy: HOY, ordenAv: ordenPayoff(tarjetas, prestamos, "avalancha"), tramosPor, prestamos, decl,
    gastoPorMes, ingresos, participantes: [{ nombre: "Uno" }], horizonte,
  });
}

test("los dos órdenes del modo ahorro son EXACTAMENTE los del contrato (una lista, cruzada)", () => {
  assert.deepEqual([...ORDENES_DE_PLAN], ORDENES_DEL_PLAN);
  for (const [k, glosa] of Object.entries(MOTIVOS_DE_AHORRO)) assert.ok(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(k) && glosa.length > 10, k);
});

test("D-A: sin declaración el nivel es MODERADO y se dice `por-defecto`; declarado, gana y lleva su fecha", () => {
  const p = parametrosDelPlan({});
  assert.deepEqual([p.nivel.nombre, p.nivel.pct, p.nivel.fuente], ["moderado", 60, "por-defecto"]);
  assert.deepEqual([p.pct_mixto_necesario.pct, p.pct_sincat_necesario.pct], [50, 50], "D-D: 50/50 por defecto");
  const d = parametrosDelPlan({ nivel_de_ajuste: { pct: 30, desde: "2026-10", declarado_en: "2026-10-01" } });
  assert.deepEqual([d.nivel.nombre, d.nivel.fuente, d.nivel.desde], ["agresivo", "declarado", "2026-10"]);
  assert.equal(parametrosDelPlan({ nivel_de_ajuste: { pct: 45, desde: "2026-10" } }).nivel.nombre, "otro");
});

test("D-A: el CONSERVADOR se ve siempre, y un nivel «otro» se SUMA a los tres (no reemplaza ninguno)", () => {
  const n = nivelesVisibles(parametrosDelPlan({ nivel_de_ajuste: { pct: 45, desde: "2026-10" } }));
  assert.deepEqual(n.map((x) => x.nombre), ["conservador", "moderado", "agresivo", "otro"]);
  assert.deepEqual(n.map((x) => x.elegido), [false, false, false, true]);
  assert.equal(nivelesVisibles(parametrosDelPlan({})).filter((x) => x.elegido).map((x) => x.nombre)[0], "moderado");
});

test("tramos de una tarjeta: sin diferido NO se inventa (ciego, todo revolvente); la parcialidad sale de promos · declarada · supuesto dicho", () => {
  const ciego = tramosDeTarjeta({ etiqueta: "T", totalCentavos: 500000 });
  assert.deepEqual([ciego.ciego, ciego.revolvente, ciego.msi], [true, 500000, null]);
  const promos = tramosDeTarjeta({ etiqueta: "T", totalCentavos: 500000, promos: [{ saldo_centavos: 120000, mensualidad_centavos: 20000, restantes: 6 }, { saldo_centavos: 0, mensualidad_centavos: 1, restantes: 0 }] });
  assert.deepEqual([promos.ciego, promos.revolvente, promos.msi.programado, promos.msi.restantes, promos.msi.supuesto], [false, 380000, 20000, 6, false]);
  const declarada = tramosDeTarjeta({ etiqueta: "T", totalCentavos: 500000, diferidoCentavos: 100000, parcialidadDeclarada: 25000 });
  assert.deepEqual([declarada.msi.programado, declarada.msi.restantes, declarada.msi.origen], [25000, 4, "parcialidad-declarada"]);
  const supuesto = tramosDeTarjeta({ etiqueta: "T", totalCentavos: 500000, diferidoCentavos: 120000 });
  assert.deepEqual([supuesto.msi.programado, supuesto.msi.restantes, supuesto.msi.supuesto], [120000 / MSI_PLAZO_SUPUESTO, MSI_PLAZO_SUPUESTO, true]);
  assert.equal(tramosDeTarjeta({ etiqueta: "T", totalCentavos: 100, diferidoCentavos: 200 }).ciego, true, "un diferido mayor que la deuda no se acota: se declara ciego");
});

test("D-B: el orden RECOMENDADO es tarjetas por tasa → los demás préstamos → el marcado con abono FIJO = saldo ÷ plazo; el DECLARADO es `ordenPayoff`", () => {
  const ordenAv = ordenPayoff(TARJETAS, PRESTAMOS, "avalancha");
  const prestamosV = [{ etiqueta: "Familiar", mensual: 50000, restantes: 24 }, { etiqueta: "Nomina", mensual: 99999, restantes: 30 }];
  const tramosPor = new Map([
    ["Alfa", tramosDeTarjeta({ etiqueta: "Alfa", totalCentavos: 900000, diferidoCentavos: 120000 })],
    ["Beta", tramosDeTarjeta({ etiqueta: "Beta", totalCentavos: 400000, diferidoCentavos: 0 })],
  ]);
  const o = deudasDeLosOrdenes({ filas: ordenAv.filas, tramosPor, prestamosV });
  assert.deepEqual(o.recomendado.map((d) => d.etiqueta), ["Alfa", "Beta", "Nomina", "Familiar", "Alfa · MSI 0%"]);
  assert.deepEqual(o["prioritario-primero"].map((d) => d.etiqueta), ["Familiar", "Alfa", "Beta", "Nomina", "Alfa · MSI 0%"]);
  assert.deepEqual(o.compromiso, { etiqueta: "Familiar", centavos: 1200000 / 24, plazo: 24, motivo: null });
  const fam = o.recomendado.find((d) => d.etiqueta === "Familiar");
  assert.deepEqual([fam.programadoCentavos, fam.programadoRestantes], [50000, null], "el compromiso corre hasta saldarlo");
  assert.equal(o["prioritario-primero"].find((d) => d.etiqueta === "Familiar").programadoCentavos, 0,
    "primero en el orden, el marcado va SIN programado: su cuota viaja en el abono que rueda (si no, al saldarlo se evaporaría)");
  assert.equal(o.recomendado.find((d) => d.etiqueta === "Nomina").programadoCentavos, 99999, "los demás préstamos conservan su mensualidad de los compromisos");
  const sinPlazo = deudasDeLosOrdenes({ filas: ordenPayoff(TARJETAS, [{ ...PRESTAMOS[0], plazo: null }], "avalancha").filas, tramosPor, prestamosV: [] });
  assert.equal(sinPlazo.compromiso.motivo, "marcada-sin-plazo");
});

test("LOS DOS ÓRDENES GASTAN LO MISMO POR MES: abono que rueda + mensualidades programadas = lo que va a deuda", () => {
  const a = armar();
  for (const e of a.escenarios) {
    assert.equal(e.motivo, null, e.nombre);
    const [rec, alt] = ORDENES_DE_PLAN.map((k) => e.ordenes.find((o) => o.clave === k));
    // El recomendado aparta el compromiso del marcado; el declarado lo deja dentro del abono.
    assert.equal(alt.abono_centavos - rec.abono_centavos, a.recomendacion.compromiso.centavos, e.nombre);
    assert.ok(rec.libre_en && alt.libre_en, e.nombre);
  }
});

test("la recomendación dice lo que cuesta la alternativa: con el marcado a 0 % al final, ponerlo primero cuesta MÁS interés", () => {
  const a = armar();
  const ca = a.recomendacion.costo_alternativa;
  assert.equal(a.recomendacion.nivel, "moderado");
  assert.equal(ca.motivo, null);
  assert.ok(ca.interes_centavos > 0, "el préstamo sin interés primero retrasa las tarjetas caras");
  // Y la cifra es la RESTA de dos simulaciones del motor, no un cálculo propio.
  const e = a.escenarios.find((x) => x.elegido);
  const [rec, alt] = ORDENES_DE_PLAN.map((k) => e.ordenes.find((o) => o.clave === k));
  assert.equal(ca.interes_centavos, alt.interes_centavos - rec.interes_centavos);
  assert.equal(a.recomendacion.dial.length, 11, "el dial de §P10 se enseña entero");
  assert.equal(a.recomendacion.dial.find((d) => d.pct === 100).interes_centavos, alt.interes_centavos,
    "la fila 100 % del dial ES el orden declarado (oráculo de §P10)");
});

test("ACEPTACIÓN PR-2: una tarjeta SIN diferido medido deja su escenario «por lo que se sabe», y no lo rellena", () => {
  const tramosPor = tramosMedidos();
  tramosPor.set("Beta", tramosDeTarjeta({ etiqueta: "Beta", totalCentavos: 400000 }));
  const a = armar({ tramosPor });
  assert.ok(a.escenarios.every((e) => e.por_lo_que_se_sabe === true));
  assert.ok(armar().escenarios.every((e) => e.por_lo_que_se_sabe === false), "control: con todo medido, no");
});

test("sin ingreso completo NO hay escenario ni costo (ingreso-incompleto), pero el tope SÍ: no depende del ingreso", () => {
  const a = armar({ ingresos: [] });
  for (const e of a.escenarios) {
    assert.equal(e.motivo, "ingreso-incompleto");
    assert.equal(e.ordenes.length, 0);
    assert.ok(Number.isInteger(e.tope_centavos));
  }
  assert.equal(a.recomendacion.costo_alternativa.interes_centavos, null);
  assert.equal(a.recomendacion.costo_alternativa.motivo, "ingreso-incompleto");
});

test("sin gasto medido el presupuesto dice POR QUÉ, y ningún escenario se simula con un cero", () => {
  const a = armar({ gastoPorMes: null });
  assert.equal(a.presupuesto.motivo, "gasto-no-medido");
  assert.ok(a.escenarios.every((e) => e.motivo === "gasto-no-medido" && e.tope_centavos === null));
  assert.equal(armar({ gastoPorMes: { "2026-10": GASTO["2026-09"] } }).presupuesto.motivo, "sin-meses-completos", "el mes en curso no cuenta");
});

test("D-A: el agresivo se PROPONE sólo si el primer mes del nivel elegido cerró dentro del tope", () => {
  const decl = (desde) => ({ nivel_de_ajuste: { pct: 60, desde, declarado_en: `${desde}-01` } });
  // tope moderado = 60 % del libre promedio; 2026-09 tuvo menos gasto libre que el promedio.
  assert.equal(armar({ decl: decl("2026-09") }).presupuesto.propuesta.estado, "propuesto");
  assert.equal(armar({ decl: decl("2026-07") }).presupuesto.propuesta.estado, "no-propuesto");
  assert.equal(armar({ decl: decl("2026-10") }).presupuesto.propuesta.estado, "pendiente", "el mes en curso todavía no cierra");
  assert.equal(armar().presupuesto.propuesta.motivo, "nivel-no-declarado");
  assert.equal(armar({ decl: { nivel_de_ajuste: { pct: 30, desde: "2026-09" } } }).presupuesto.propuesta.estado, "no-aplica");
});

test("el diario es un RANGO ±15 % alrededor de tope ÷ días (D-F): jamás una cifra exacta", () => {
  const a = armar();
  for (const n of a.presupuesto.niveles) {
    assert.ok(n.minimo < n.diario && n.diario < n.maximo, n.nombre);
    assert.equal(n.topeQuincena, Math.round(n.topeMensual / 2));
  }
});

// ── D6 = (a): EL COLCHÓN LEE LA META `colchon` (M4 de metas, GO 2026-10-08) ──────────────────
// Su objetivo declarado GANA a la regla fija (el patrón de FC-037 §9); lo ya apartado —medido por
// `progresoDeHorizonte`, no por un número nuevo— descuenta los meses previos. Sin meta, la regla de
// siempre, DICHA.

const metaC = (extra = {}) => ({ etiqueta: "colchon", target_centavos: null, deadline: null, orden: null, depende_de: null, estado: "activa", cuenta: null, ...extra });
const cuentaC = (saldo) => ({ etiqueta: "ahorro-sint", institucion: "banco-sint", saldo_centavos: saldo });
const hz = (metas, { cuentas = [], filas = [] } = {}) => ({ metas, cuentas, verificaciones: [], filas });
/** Lo que el plan contaba ANTES de D6, escrito a mano desde la regla: el oráculo de la identidad. */
const reglaDeSiempre = (a) => {
  const nec = a.presupuesto.gasto.necesario_centavos;
  const previo = Math.round(nec * COLCHON_PREVIO_FRACCION);
  return {
    previo, objetivo: Math.round(nec * COLCHON_MESES_OBJETIVO),
    por_nivel: a.escenarios.map((e) => {
      const x = e.ordenes.find((o) => o.clave === "recomendado")?.abono_centavos;
      return { nombre: e.nombre, meses_previos: Number.isInteger(x) && x > 0 ? Math.ceil(previo / x) : null };
    }),
  };
};
const numeros = (c) => ({ previo: c.previo_centavos, objetivo: c.objetivo_centavos, por_nivel: c.por_nivel });

test("D6: el vocabulario de la fuente es UNO (plan ↔ contrato) y todo motivo nuevo trae glosa", () => {
  assert.deepEqual([...FUENTES_DEL_COLCHON], FUENTES_DEL_COLCHON_CONTRATO);
  for (const k of ["sin-meta-colchon", "meta-colchon-sin-objetivo", "meta-colchon-cerrada", "metas-sin-leer", "flujos-de-meta-ilegibles"]) {
    assert.ok(MOTIVOS_DE_AHORRO[k]?.length > 10, k);
  }
  assert.equal(ETIQUETA_META_COLCHON, "colchon");
});

test("D6 IDENTIDAD SIN META: sin metas el colchón es la regla de siempre al centavo, y lo DICE", () => {
  const a = armar();
  assert.ok(a.colchon.por_nivel.some((x) => Number.isInteger(x.meses_previos) && x.meses_previos > 0), "el fixture tiene que dejar abono: si no, la identidad es vacía");
  assert.deepEqual(numeros(a.colchon), reglaDeSiempre(a));
  assert.deepEqual([a.colchon.fuente, a.colchon.meta, a.colchon.motivo], ["regla", null, "sin-meta-colchon"]);
  assert.deepEqual([a.colchon.apartado, a.colchon.motivo_apartado, a.colchon.falta_previo_centavos], [null, "sin-meta-colchon", a.colchon.previo_centavos]);
  assert.equal(a.reglas, REGLAS_DEL_PLAN, "sin meta la regla escrita no cambia de texto");
  // Una lista vacía de metas y la ausencia del insumo dicen lo mismo; otras metas no tocan el colchón.
  assert.deepEqual(armar({ horizonte: hz([]) }).colchon, a.colchon);
  assert.deepEqual(armar({ horizonte: hz([metaC({ etiqueta: "viaje-sint", target_centavos: 99 })]) }).colchon, a.colchon);
});

test("D6 IDENTIDAD CON META: una meta `colchon` con el objetivo de la regla y nada apartado da los MISMOS números", () => {
  const base = armar();
  const objetivoRegla = base.colchon.objetivo_centavos;
  const a = armar({ horizonte: hz([metaC({ target_centavos: objetivoRegla, cuenta: "ahorro-sint" })], { cuentas: [cuentaC(0)] }) });
  assert.deepEqual(numeros(a.colchon), numeros(base.colchon));
  assert.deepEqual([a.colchon.fuente, a.colchon.meta, a.colchon.motivo], ["meta", "colchon", null]);
  assert.equal(a.colchon.apartado.centavos, 0);
  assert.equal(a.reglas.colchon, REGLA_COLCHON_CON_META, "con meta la regla escrita dice que manda la meta");
  assert.equal(a.reglas.extraordinarios, REGLAS_DEL_PLAN.extraordinarios);
});

test("D6 «LA DECLARACIÓN GANA»: el objetivo es el de la meta, no el de la regla, aunque cambie lo necesario", () => {
  const T = 777700; // inventado, distinto de la regla
  const metas = [metaC({ target_centavos: T, cuenta: "ahorro-sint" })];
  const a = armar({ horizonte: hz(metas, { cuentas: [cuentaC(0)] }) });
  assert.notEqual(reglaDeSiempre(a).objetivo, T, "si la regla diera lo mismo, la prueba no distingue");
  assert.equal(a.colchon.objetivo_centavos, T);
  // Otro gasto mueve la regla, jamás la declaración.
  const otroGasto = { ...GASTO, "2026-09": MES(1900000, 0, 0, 0) };
  const b = armar({ gastoPorMes: otroGasto, horizonte: hz(metas, { cuentas: [cuentaC(0)] }) });
  assert.notEqual(reglaDeSiempre(b).objetivo, reglaDeSiempre(a).objetivo);
  assert.equal(b.colchon.objetivo_centavos, T);
  // Sabotaje del juez: si la regla ganara, el objetivo sería el de la regla ⇒ esta igualdad caería.
  assert.notDeepEqual(numeros(a.colchon).objetivo, reglaDeSiempre(a).objetivo);
});

/** Un gasto que deja poco abono: el previo pide varios meses (sin esto «descontar» no se ve). */
const APRETADO = { "2026-07": MES(2800000, 500000, 200000, 200000), "2026-08": MES(2800000, 500000, 200000, 200000), "2026-09": MES(2800000, 0, 0, 0) };

test("D6: lo APARTADO descuenta los meses previos, y se mide con `progresoDeHorizonte` (no un número nuevo)", () => {
  const base = armar({ gastoPorMes: APRETADO });
  const previo = base.colchon.previo_centavos;
  const abonoMod = base.escenarios.find((e) => e.nombre === "moderado").ordenes.find((o) => o.clave === "recomendado").abono_centavos;
  assert.ok(previo > abonoMod, "el fixture tiene que pedir más de un mes previo");
  const T = previo * 3;
  const saldo = previo - abonoMod; // queda UN mes de abono por juntar
  const metas = [metaC({ target_centavos: T, cuenta: "ahorro-sint" })];
  const h = hz(metas, { cuentas: [cuentaC(saldo)] });
  const a = armar({ gastoPorMes: APRETADO, horizonte: h });
  const m2 = progresoDeHorizonte({ ...h, hoy: HOY }).find((x) => x.etiqueta === "colchon");
  assert.deepEqual(a.colchon.apartado, m2.avance, "lo apartado ES el avance de M2, intacto");
  assert.equal(a.colchon.falta_previo_centavos, previo - saldo);
  assert.equal(a.colchon.por_nivel.find((x) => x.nombre === "moderado").meses_previos, 1);
  assert.ok(a.colchon.por_nivel.find((x) => x.nombre === "moderado").meses_previos < base.colchon.por_nivel.find((x) => x.nombre === "moderado").meses_previos);
  // Apartado ≥ previo: no hay meses previos (se acelera ya), en todos los niveles con abono.
  const lleno = armar({ gastoPorMes: APRETADO, horizonte: hz(metas, { cuentas: [cuentaC(previo)] }) });
  assert.equal(lleno.colchon.falta_previo_centavos, 0);
  assert.ok(lleno.colchon.por_nivel.every((x) => x.meses_previos === 0 || x.meses_previos === null));
});

test("D6: con la cuenta COMPARTIDA, lo apartado del colchón es su parte de la CASCADA de M2", () => {
  const base = armar();
  const previo = base.colchon.previo_centavos;
  const metas = [
    metaC({ etiqueta: "viaje-sint", orden: 1, target_centavos: 100000, cuenta: "ahorro-sint", deadline: "2027-06" }),
    metaC({ orden: 2, target_centavos: previo * 4, cuenta: "ahorro-sint" }),
  ];
  const a = armar({ horizonte: hz(metas, { cuentas: [cuentaC(300000)] }) });
  assert.equal(a.colchon.apartado.centavos, 200000, "la primera toma su objetivo; el colchón, lo que sobra");
  assert.equal(a.colchon.falta_previo_centavos, Math.max(0, previo - 200000));
});

test("D6: el previo nunca pide más que el objetivo declarado (acotado), y sin meta sigue la fracción de D-C", () => {
  const base = armar();
  const chico = Math.floor(base.colchon.previo_centavos / 2);
  const a = armar({ horizonte: hz([metaC({ target_centavos: chico, cuenta: "ahorro-sint" })], { cuentas: [cuentaC(0)] }) });
  assert.equal(a.colchon.previo_centavos, chico);
  assert.equal(a.colchon.objetivo_centavos, chico);
});

test("D6: SIN declaración que gane (sin objetivo, cerrada, «colchón» con acento, metas sin leer) rige la regla, con su motivo", () => {
  const base = armar();
  const casos = [
    [hz([metaC()]), "meta-colchon-sin-objetivo"],
    [hz([metaC({ target_centavos: 123400, estado: "cerrada" })]), "meta-colchon-cerrada"],
    [hz([metaC({ etiqueta: "colchón", target_centavos: 123400 })]), "sin-meta-colchon"],
    [{ metas: null, cuentas: [], verificaciones: [], filas: null }, "metas-sin-leer"],
  ];
  for (const [h, motivo] of casos) {
    const a = armar({ horizonte: h });
    // D-R3: sin leer metas no se inventa cuánto queda de abono para juntar el previo.
    if (motivo === "metas-sin-leer") {
      assert.equal(a.colchon.objetivo_centavos, base.colchon.objetivo_centavos);
      assert.equal(a.colchon.previo_centavos, base.colchon.previo_centavos);
      assert.ok(a.colchon.por_nivel.every((n) => n.meses_previos === null));
      assert.equal(a.capacidad_calculada.motivo, "apartados-sin-medir");
    } else assert.deepEqual(numeros(a.colchon), numeros(base.colchon), motivo);
    assert.deepEqual([a.colchon.fuente, a.colchon.motivo], ["regla", motivo]);
    assert.equal(a.reglas, REGLAS_DEL_PLAN, motivo);
  }
  // Mayúsculas y espacios no cuentan (la identidad de una etiqueta es `normalizarEtiqueta`).
  assert.equal(armar({ horizonte: hz([metaC({ etiqueta: " Colchon ", target_centavos: 123400 })]) }).colchon.fuente, "meta");
  // Pausada sigue declarando el tamaño: pausar el aporte no cambia cuánto colchón se quiere.
  assert.equal(armar({ horizonte: hz([metaC({ target_centavos: 123400, estado: "pausada", cuenta: "ahorro-sint" })], { cuentas: [cuentaC(0)] }) }).colchon.objetivo_centavos, 123400);
});

test("D6: sin avance medible, el objetivo de la meta gana igual y los meses previos se cuentan como si no hubiera nada apartado — DICHO", () => {
  const base = armar();
  // Sin cuenta y sin poder leer los movimientos: la celda no existe y el motivo lo nombra.
  const a = armar({ horizonte: { metas: [metaC({ target_centavos: 555500 })], cuentas: [], verificaciones: [], filas: null } });
  assert.deepEqual([a.colchon.fuente, a.colchon.apartado, a.colchon.motivo_apartado], ["meta", null, "flujos-de-meta-ilegibles"]);
  assert.deepEqual(a.colchon.por_nivel, base.colchon.por_nivel);
  // Con cuenta pero sin saldo: la celda de M2 es un hueco con SU motivo, jamás un cero.
  const b = armar({ horizonte: hz([metaC({ target_centavos: 555500, cuenta: "ahorro-sint" })], { cuentas: [cuentaC(null)] }) });
  assert.deepEqual([b.colchon.apartado.estado, b.colchon.apartado.motivo], ["sin-dato", "cuenta-sin-saldo"]);
  assert.deepEqual(b.colchon.por_nivel, base.colchon.por_nivel);
  // Sin cuenta y CON movimientos ligados: lo apartado son sus flujos (progresoDeMetas, vía M2).
  const c = armar({ horizonte: hz([metaC({ target_centavos: 555500 })], { filas: [{ meta: "colchon", monto_centavos: -40000 }, { meta: "otra", monto_centavos: -1 }] }) });
  assert.equal(c.colchon.apartado.centavos, 40000);
});

test("D6: `colchonDelPlan` es la función que usa el plan (sin gasto no hay colchón que contar)", () => {
  assert.equal(armar({ gastoPorMes: null }).colchon, null);
  const a = armar();
  assert.deepEqual(colchonDelPlan({ necesarioCentavos: a.presupuesto.gasto.necesario_centavos, escenarios: a.escenarios, horizonte: null, hoy: HOY }), a.colchon);
});
