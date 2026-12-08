// Tests de «Armar escenario» (recibo 0331): la lib PURA `escenario.mjs`. Insumos SINTÉTICOS (los
// fixtures de `tests/fixtures/pagos/` con un presupuesto inventado acá); ningún test lee `data/`.
//
// Lo que se fija:
//   · IDENTIDAD: con los valores de tu plan, el escenario da EXACTAMENTE lo que dice el `ModeloPagos`
//     (el tablero), en los tres fixtures, con y sin desglose por categoría;
//   · la guarda de identidad CALLA la comparación si la reconstrucción se separa (sabotaje);
//   · cada variable mueve lo que dice mover, y un campo que no se entiende NO se calcula;
//   · el colchón y los extraordinarios se CUENTAN (no mueven la fecha), como en el plan.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { validarModeloPagos } from "./pagos-contrato.mjs";
import { composicionPorMes } from "./presupuesto-modelo.mjs";
import {
  baseDeEscenario, armarEscenario, calcularEscenario, variablesVigentes, leerVariables, identidadConElPlan,
  diferenciaConPlan, variablesMovidas, historialConBajas, MOTIVOS_DE_ESCENARIO, NO_SE_GUARDA, GUARDABLES, CUBETAS_DE_BAJA,
} from "./escenario.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const HOY = "2026-10-06";
const TAX = JSON.parse(readFileSync(join(RAIZ, "taxonomy.json"), "utf8"));

const fixture = (nombre) => JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", `${nombre}.json`), "utf8"));

/** Seis meses completos de gasto INVENTADO, por categoría, compuestos con la MISMA función del plan. */
function gastoSint(mas = {}) {
  const filas = [];
  const porMes = { "gasto.despensa": 900000, "gasto.restaurantes": 300000, "gasto.viajes": 200000, "gasto.entretenimiento": 100000, "gasto.compras": 150000, "sin-categoria": 80000, ...mas };
  for (const mes of ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]) {
    for (const [categoria, c] of Object.entries(porMes)) filas.push({ fecha: `${mes}-10`, categoria, monto_centavos: -c });
  }
  return composicionPorMes({ filas, tax: TAX }).porMes;
}

function presupuestoSint({ prestaciones = [], mas = {} } = {}) {
  return {
    gasto_por_mes: gastoSint(mas), motivo: null,
    ingresos: [{ etiqueta: "Uno", modalidad: "observado", neto_centavos: 6000000 }],
    participantes: [{ nombre: "Uno" }], prestaciones,
  };
}

/** El modelo y la base de un fixture, con (o sin) presupuesto y taxonomía. */
function armar(nombre, { presupuesto = presupuestoSint(), tax = TAX } = {}) {
  const insumos = { ...fixture(nombre), ...(presupuesto ? { presupuesto } : {}) };
  const modelo = construirModeloPagos(insumos, { hoy: HOY });
  assert.equal(validarModeloPagos(modelo).ok, true);
  return { modelo, insumos, base: baseDeEscenario({ modelo, insumos, tax, hoy: HOY }) };
}

// ── LA IDENTIDAD ─────────────────────────────────────────────────────────────────────────────

test("D-R3: el escenario vigente conserva los apartados del plan (sin construir D-R4)", () => {
  const insumos = { ...fixture("insumos-denso"), presupuesto: presupuestoSint(), horizonte: {
    metas: [{ etiqueta: "Meta sintética", target_centavos: 120000, deadline: "2027-03", estado: "activa" }],
    cuentas: [], filas: [],
  } };
  const modelo = construirModeloPagos(insumos, { hoy: HOY });
  const base = baseDeEscenario({ modelo, insumos, tax: TAX, hoy: HOY });
  const esc = calcularEscenario(base, variablesVigentes(base));
  assert.deepEqual(identidadConElPlan(base, esc), { ok: true, campos: [] });
});

for (const nombre of ["insumos-denso", "insumos-diferido-ciego", "insumos-gemelos"]) {
  for (const conTax of [true, false]) {
    test(`IDENTIDAD (${nombre}, ${conTax ? "con" : "sin"} desglose por categoría): con los valores de tu plan, el escenario ES el plan del tablero`, () => {
      const { base } = armar(nombre, { tax: conTax ? TAX : null });
      const a = armarEscenario(base, {});
      assert.deepEqual(a.identidad, { ok: true, campos: [] });
      assert.equal(a.motivo, null);
      assert.equal(a.escenario.libre_en, base.vigente.libre_en);
      assert.equal(a.escenario.interes_centavos, base.vigente.interes_centavos);
      assert.deepEqual(a.escenario.calendario, base.vigente.calendario);
      assert.deepEqual(a.movidas, [], "nada se movió");
      assert.deepEqual(
        { meses: a.diferencia.meses_direccion, interes: a.diferencia.interes_direccion },
        base.vigente.libre_en ? { meses: "igual", interes: "igual" } : { meses: null, interes: null },
      );
    });
  }
}

test("IDENTIDAD también sin gasto medido: los dos dicen el MISMO motivo, ninguno inventa un número", () => {
  const { base } = armar("insumos-denso", { presupuesto: null });
  const a = armarEscenario(base, {});
  assert.equal(a.identidad.ok, true, a.identidad.campos.join(","));
  assert.equal(a.escenario.motivo, base.vigente.motivo);
  assert.equal(a.escenario.libre_en, null);
  assert.equal(a.escenario.tope_centavos, null, "sin gasto, sin tope: un hueco, jamás un cero");
});

test("el plan vigente se LEE del modelo (el nivel elegido, el orden recomendado), no se recalcula", () => {
  const { modelo, base } = armar("insumos-denso");
  const esc = modelo.plan.escenarios.find((e) => e.elegido);
  const rec = esc.ordenes.find((o) => o.clave === "recomendado");
  assert.equal(base.vigente.libre_en, rec.libre_en);
  assert.equal(base.vigente.interes_centavos, rec.interes.centavos);
  assert.equal(base.vigente.nivel.pct, 60, "sin declaración rige el moderado, por defecto");
  assert.equal(base.vigente.nivel.fuente, "por-defecto");
});

test("SABOTAJE: si la reconstrucción se separa del constructor, la guarda lo ve y la página NO compara", () => {
  const { base } = armar("insumos-denso");
  // Una tarjeta que el escenario simula con otro saldo del que simuló el modelo: la deriva que la
  // guarda existe para cazar.
  const [etq, t] = [...base.tramosPor][0];
  const roto = { ...base, tramosPor: new Map(base.tramosPor).set(etq, { ...t, revolvente: t.revolvente + 100000 }) };
  const a = armarEscenario(roto, { nivel: "30" });
  assert.equal(a.identidad.ok, false);
  assert.ok(a.identidad.campos.includes("interes") || a.identidad.campos.includes("calendario"));
  assert.equal(a.diferencia, null, "sin identidad no hay diferencia que decir");
  assert.equal(a.motivo, "escenario-no-reproduce-el-plan");
  assert.ok(MOTIVOS_DE_ESCENARIO[a.motivo].length > 20);
});

// ── LAS VARIABLES ────────────────────────────────────────────────────────────────────────────

test("1 · el nivel: conservar MENOS gasto libre baja el tope, sube lo que va a deuda y no atrasa la fecha", () => {
  const { base } = armar("insumos-denso");
  const vig = armarEscenario(base, {}).escenario;
  const ag = armarEscenario(base, { nivel: "30" });
  assert.ok(ag.escenario.tope_centavos < vig.tope_centavos);
  assert.ok(ag.escenario.a_deuda_centavos > vig.a_deuda_centavos);
  assert.ok(ag.escenario.libre_en <= vig.libre_en);
  assert.ok(ag.escenario.interes_centavos <= vig.interes_centavos);
  assert.ok(ag.escenario.diario.minimo < ag.escenario.diario.maximo, "el diario es un RANGO, jamás una cifra");
  assert.equal(ag.diferencia.interes_direccion, ag.escenario.interes_centavos < vig.interes_centavos ? "menos" : "igual");
  assert.deepEqual(ag.movidas, [{ variable: "nivel", guardable: true }]);
});

test("2 · el recorte de UNA categoría cambia SÓLO su parte libre; escrito igual al nivel, no cambia nada", () => {
  const { base } = armar("insumos-denso");
  assert.ok(base.categorias.some((c) => c.categoria === "gasto.restaurantes"), "restaurantes es recortable");
  assert.ok(!base.categorias.some((c) => c.categoria === "gasto.despensa"), "lo necesario no se recorta");
  const vig = armarEscenario(base, {}).escenario;
  const cero = armarEscenario(base, { "r.gasto.restaurantes": "0" }).escenario;
  const fila = vig.recortes.find((f) => f.categoria === "gasto.restaurantes");
  assert.equal(cero.tope_centavos, vig.tope_centavos - fila.libre_centavos, "el tope baja exactamente su parte libre");
  assert.equal(cero.a_deuda_centavos, vig.a_deuda_centavos + fila.libre_centavos, "y eso va a deuda");
  assert.equal(cero.recortes.find((f) => f.categoria === "gasto.restaurantes").propio, true);
  const igual = armarEscenario(base, { "r.gasto.restaurantes": String(base.vigente.nivel.pct) });
  assert.equal(igual.escenario.tope_centavos, vig.tope_centavos);
  assert.deepEqual(igual.movidas, [], "un recorte igual al nivel es «como el nivel»");
  assert.equal(Object.keys(igual.variables.recortes).length, 0);
});

test("3 · el plazo del abono fijo a la marcada: más corto, más compromiso al mes", () => {
  const { base } = armar("insumos-denso");
  assert.ok(base.marcada, "el fixture denso marca un préstamo «va primero»");
  const vig = armarEscenario(base, {}).escenario;
  const corto = armarEscenario(base, { plazo: String(Math.max(1, Math.floor(base.vigente.plazo / 2))) }).escenario;
  assert.ok(corto.compromiso.centavos > vig.compromiso.centavos);
  assert.equal(corto.compromiso.plazo, Math.max(1, Math.floor(base.vigente.plazo / 2)));
});

test("4 · el abono extra va entero a deuda: nunca atrasa la fecha ni sube el interés", () => {
  const { base } = armar("insumos-denso");
  const vig = armarEscenario(base, {}).escenario;
  const x = armarEscenario(base, { extra: "$5,000" }).escenario;
  assert.equal(x.a_deuda_centavos, vig.a_deuda_centavos + 500000);
  assert.ok(x.libre_en <= vig.libre_en);
  assert.ok(x.interes_centavos <= vig.interes_centavos);
});

test("5 · el colchón se CUENTA (meses antes de acelerar), y no mueve la fecha — como en el plan", () => {
  const { base } = armar("insumos-denso");
  const vig = armarEscenario(base, {}).escenario;
  assert.equal(vig.colchon.meses_previos, base.vigente.colchon_meses_previos, "con la regla del plan, los meses del plan");
  const grande = armarEscenario(base, { colchon: "3", paralelo: "20" }).escenario;
  assert.ok(grande.colchon.previo_centavos > vig.colchon.previo_centavos);
  assert.ok(grande.colchon.meses_previos >= vig.colchon.meses_previos);
  assert.equal(grande.colchon.paralelo_pct, 20);
  assert.equal(grande.libre_en, vig.libre_en, "la fecha no lo cuenta (SPEC-tablero§14-I)");
  assert.equal(armarEscenario(base, { colchon: "0" }).escenario.colchon.meses_previos, 0, "sin colchón previo, cero meses");
});

test("6 · los extraordinarios del registro (un solo mes) se reparten entre deuda y colchón; lo mensual no cuenta", () => {
  const prestaciones = [
    { etiqueta: "Bono sint", tipo: "bono", clase_flujo: "entrada-real", cadencia: "2026-12", monto_centavos: 800000 },
    { etiqueta: "Vales sint", tipo: "vales", clase_flujo: "entrada-real", cadencia: "mensual", monto_centavos: 100000 },
  ];
  const { base } = armar("insumos-denso", { presupuesto: presupuestoSint({ prestaciones }) });
  assert.equal(base.extraordinarios.n, 1);
  assert.deepEqual(base.extraordinarios.meses, ["2026-12"]);
  const x = armarEscenario(base, { extra_deuda: "75" }).escenario.extraordinarios;
  assert.equal(x.total_centavos, 800000);
  assert.equal(x.a_deuda_centavos, 600000);
  assert.equal(x.a_colchon_centavos, 200000);
  const sin = armarEscenario(armar("insumos-denso").base, {}).escenario.extraordinarios;
  assert.equal(sin.motivo, "sin-extraordinarios");
  assert.equal(sin.total_centavos, null, "sin registro, un hueco con su motivo, jamás un cero");
});

test("7 · lo mixto y lo sin categoría: contar más como necesario baja lo libre (y el tope)", () => {
  const { base } = armar("insumos-denso");
  const vig = armarEscenario(base, {}).escenario;
  const x = armarEscenario(base, { mixto: "100", sincat: "100" }).escenario;
  assert.ok(x.gasto_libre_centavos < vig.gasto_libre_centavos);
  assert.ok(x.necesario_centavos > vig.necesario_centavos);
  assert.ok(x.tope_centavos < vig.tope_centavos);
});

test("8 · el orden manual: con los lugares recomendados ES el recomendado; otro orden cambia el resultado; un empate se dice", () => {
  const { base } = armar("insumos-denso");
  const vig = armarEscenario(base, {}).escenario;
  const mismo = armarEscenario(base, { orden: "manual" });
  assert.equal(mismo.escenario.interes_centavos, vig.interes_centavos);
  assert.deepEqual(mismo.movidas, [], "un manual igual al recomendado no movió nada");
  // La marcada (a tasa 0) primero: el abono que rueda la enfrenta antes que a las tarjetas.
  const marcada = base.ordenables.find((d) => d.marcada);
  const cuerpo = { orden: "manual", [`pos.${marcada.etiqueta}`]: "1" };
  for (const d of base.ordenables) if (!d.marcada) cuerpo[`pos.${d.etiqueta}`] = String(d.lugar + 1);
  const otro = armarEscenario(base, cuerpo);
  assert.equal(otro.escenario.orden[0], marcada.etiqueta);
  assert.ok(otro.escenario.interes_centavos >= vig.interes_centavos, "pagar primero lo que no cobra interés no puede costar menos");
  assert.deepEqual(otro.movidas, [{ variable: "orden", guardable: false }]);
  const empate = armarEscenario(base, { orden: "manual", [`pos.${base.ordenables[0].etiqueta}`]: "2" });
  assert.equal(empate.escenario.empates, true);
});

// ── LA BAJA POR CATEGORÍA (D2 = b, recibo 0387) ─────────────────────────────────────────────

/** Una suscripción (mixto) y una comisión (deuda) inventadas, además del gasto de siempre. */
const CON_CARGOS = { "gasto.suscripciones": 200000, "gasto.comisiones": 50000 };

for (const nombre of ["insumos-denso", "insumos-diferido-ciego", "insumos-gemelos"]) {
  test(`9 · baja = 0 ≡ plan vigente (${nombre}): la identidad se sostiene y nada se movió`, () => {
    const { base } = armar(nombre, { presupuesto: presupuestoSint({ mas: CON_CARGOS }) });
    for (const cuerpo of [{}, { "baja.gasto.suscripciones": "0" }, { "baja.gasto.suscripciones": "$0.00", "baja.gasto.comisiones": " " }]) {
      const a = armarEscenario(base, cuerpo);
      assert.deepEqual(a.identidad, { ok: true, campos: [] });
      assert.deepEqual(a.variables.bajas, {}, JSON.stringify(cuerpo));
      assert.deepEqual(a.movidas, []);
      assert.deepEqual(identidadConElPlan(base, a.escenario), { ok: true, campos: [] }, "el escenario de la baja en cero ES el plan");
      assert.deepEqual(a.escenario.bajas, []);
    }
  });
}

test("9 · las categorías que se dan de baja: lo mixto, lo de deuda y lo discrecional con gasto; jamás lo necesario", () => {
  const { base } = armar("insumos-denso", { presupuesto: presupuestoSint({ mas: CON_CARGOS }) });
  const por = Object.fromEntries(base.bajables.map((c) => [c.categoria, c]));
  assert.equal(por["gasto.suscripciones"].cubeta, "mixto");
  assert.equal(por["gasto.comisiones"].cubeta, "deuda");
  assert.equal(por["gasto.restaurantes"].cubeta, "discrecional");
  assert.equal(por["gasto.suscripciones"].promedio_centavos, 200000);
  assert.equal(por["gasto.despensa"], undefined, "lo necesario no es un cargo que se cancela");
  assert.equal(por["sin-categoria"], undefined);
  for (const c of base.bajables) assert.ok(CUBETAS_DE_BAJA.includes(c.cubeta), c.categoria);
  assert.deepEqual(armar("insumos-denso", { tax: null }).base.bajables, [], "sin taxonomía no se sabe la cubeta: no hay baja");
});

// EL FACTOR ES EL DE SU CUBETA (SPEC-app-local§suscripciones), contra el juez de siempre: con nivel N
// y mixto M, una baja de X sube lo que va a deuda en mixto X·(M + (1 − M)·N), deuda X, discrecional X·N.
for (const [nivel, mixto] of [["60", "50"], ["80", "50"], ["40", "70"]]) {
  test(`10 · factores contra el juez (nivel ${nivel} %, mixto ${mixto} %): mixto, deuda y discrecional; jamás el costo entero`, () => {
    const { base } = armar("insumos-denso", { presupuesto: presupuestoSint({ mas: CON_CARGOS }) });
    const N = Number(nivel) / 100, M = Number(mixto) / 100;
    const X = 50000;
    const sin = armarEscenario(base, { nivel, mixto }).escenario;
    for (const [categoria, factor] of [["gasto.suscripciones", M + (1 - M) * N], ["gasto.comisiones", 1], ["gasto.restaurantes", N]]) {
      const a = armarEscenario(base, { nivel, mixto, [`baja.${categoria}`]: "500" });
      assert.deepEqual(a.errores, []);
      assert.deepEqual(a.variables.bajas, { [categoria]: X });
      assert.equal(a.escenario.a_deuda_centavos - sin.a_deuda_centavos, Math.round(X * factor), categoria);
      assert.deepEqual(a.escenario.bajas, [{ categoria, cubeta: base.bajables.find((c) => c.categoria === categoria).cubeta, centavos: X, menos_al_mes_centavos: X }]);
      assert.ok(a.escenario.libre_en <= sin.libre_en && a.escenario.interes_centavos <= sin.interes_centavos, "dejar de pagar no atrasa ni encarece");
      assert.deepEqual(a.movidas.filter((m) => m.variable === "bajas"), [{ variable: "bajas", guardable: false }]);
    }
    // Las tres juntas suman lo de cada una: el juez es lineal en el historial.
    const juntas = armarEscenario(base, { nivel, mixto, "baja.gasto.suscripciones": "500", "baja.gasto.comisiones": "500", "baja.gasto.restaurantes": "500" }).escenario;
    assert.equal(juntas.a_deuda_centavos - sin.a_deuda_centavos, Math.round(X * (M + (1 - M) * N)) + X + Math.round(X * N));
  });
}

test("10 · la baja con los factores por defecto: de cada $1,000 de suscripción, el plan suma $800 con nivel 60 y mixto 50", () => {
  const { base } = armar("insumos-denso", { presupuesto: presupuestoSint({ mas: CON_CARGOS }) });
  const vig = armarEscenario(base, {}).escenario;
  const a = armarEscenario(base, { "baja.gasto.suscripciones": "1,000" });
  assert.equal(a.escenario.a_deuda_centavos - vig.a_deuda_centavos, 80000);
  assert.equal(a.diferencia.interes_direccion === "mas", false);
});

test("11 · una baja mayor que lo que hubo en un mes deja ese mes en cero, nunca negativo, y lo dice", () => {
  const { base } = armar("insumos-denso", { presupuesto: presupuestoSint({ mas: CON_CARGOS }) });
  const r = historialConBajas({ porMes: base.porMes, tax: base.tax, hoy: base.hoy, bajas: { "gasto.comisiones": 80000 } });
  for (const m of ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]) {
    assert.equal(r.porMes[m].porCategoria["gasto.comisiones"], 0);
    assert.equal(r.porMes[m].deuda, base.porMes[m].deuda - 50000, "la cubeta baja lo mismo que la categoría");
  }
  assert.deepEqual(r.bajas, [{ categoria: "gasto.comisiones", cubeta: "deuda", centavos: 80000, menos_al_mes_centavos: 50000 }]);
  assert.equal(base.porMes["2026-09"].porCategoria["gasto.comisiones"], 50000, "no muta el historial de la base");
  assert.equal(historialConBajas({ porMes: base.porMes, tax: base.tax, hoy: base.hoy, bajas: {} }).porMes, base.porMes, "sin bajas, el MISMO objeto");
});

test("11 · una baja que no se entiende, o de una categoría que no se da de baja, es un ERROR en su campo", () => {
  const { base } = armar("insumos-denso", { presupuesto: presupuestoSint({ mas: CON_CARGOS }) });
  for (const [campo, valor, motivo] of [
    ["baja.gasto.suscripciones", "-5", "monto-invalido"], ["baja.gasto.suscripciones", "mil", "monto-invalido"],
    ["baja.gasto.despensa", "100", "categoria-no-bajable"], ["baja.gasto.inventada", "100", "categoria-no-bajable"],
  ]) {
    const a = armarEscenario(base, { [campo]: valor });
    assert.equal(a.escenario, null, `${campo}=${valor}`);
    assert.deepEqual(a.errores, [{ campo, motivo }]);
    assert.equal(a.tecleado[campo], valor);
    assert.ok(MOTIVOS_DE_ESCENARIO[motivo]);
  }
});

test("un campo que no se entiende es un ERROR en su campo y no se calcula nada (jamás se reemplaza callado)", () => {
  const { base } = armar("insumos-denso");
  for (const [campo, valor] of [["nivel", "120"], ["nivel", "6o"], ["extra", "-5"], ["extra", "mil"], ["plazo", "0"], ["colchon", "13"], ["orden", "el-mio"], ["r.gasto.viajes", "x"]]) {
    const a = armarEscenario(base, { [campo]: valor });
    assert.equal(a.escenario, null, `${campo}=${valor}`);
    assert.equal(a.motivo, "variables-invalidas");
    assert.deepEqual(a.errores.map((e) => e.campo), [campo]);
    assert.equal(a.tecleado[campo], valor, "lo tecleado vuelve a la pantalla tal cual");
    for (const e of a.errores) assert.ok(MOTIVOS_DE_ESCENARIO[e.motivo], e.motivo);
  }
  assert.deepEqual(leerVariables(base, { nivel: " " }).errores, [], "vacío es «el de tu plan»");
});

test("la diferencia lleva el número SIN signo y su dirección; sin fecha en alguno, se dice por qué", () => {
  const base = { vigente: { libre_en: "2027-06", interes_centavos: 50000, colchon_meses_previos: 2, motivo: null } };
  const d = diferenciaConPlan(base, { libre_en: "2027-03", interes_centavos: 42000, colchon: { meses_previos: 3 }, motivo: null });
  assert.deepEqual(d, { meses: 3, meses_direccion: "antes", interes_centavos: 8000, interes_direccion: "menos", colchon_meses: 1, colchon_direccion: "despues", motivo: null });
  const tarde = diferenciaConPlan(base, { libre_en: "2027-08", interes_centavos: 61000, colchon: null, motivo: null });
  assert.equal(tarde.meses_direccion, "despues");
  assert.equal(tarde.interes_direccion, "mas");
  const sin = diferenciaConPlan(base, { libre_en: null, interes_centavos: null, colchon: null, motivo: "no-sobra" });
  assert.equal(sin.meses, null);
  assert.equal(sin.motivo, "no-sobra");
});

test("qué se guarda: SÓLO nivel, mixto y sin categoría (declaraciones que existen); lo demás dice por qué no", () => {
  assert.deepEqual(Object.values(GUARDABLES), ["nivel-de-ajuste", "pct-mixto-necesario", "pct-sincat-necesario"]);
  const { base } = armar("insumos-denso");
  const v = leerVariables(base, { nivel: "30", extra: "100", colchon: "1", extra_deuda: "50", "r.gasto.viajes": "0", plazo: "6", "baja.gasto.viajes": "100" }).variables;
  assert.deepEqual(v.bajas, { "gasto.viajes": 10000 });
  const m = variablesMovidas(base, v);
  for (const x of m) if (!x.guardable) assert.ok(NO_SE_GUARDA[x.variable]?.length > 20, x.variable);
  assert.deepEqual(m.filter((x) => x.guardable).map((x) => x.variable), ["nivel"]);
});

test("identidadConElPlan nombra CADA campo que difiere", () => {
  const { base } = armar("insumos-denso");
  const esc = calcularEscenario(base, variablesVigentes(base));
  assert.deepEqual(identidadConElPlan(base, { ...esc, tope_centavos: esc.tope_centavos + 1 }).campos, ["tope"]);
});

test("PURA: escenario.mjs no importa `node:fs`, ni el libro, ni la vista", () => {
  const src = readFileSync(join(HERE, "escenario.mjs"), "utf8");
  const de = [...src.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
  for (const x of de) assert.doesNotMatch(x, /node:fs|ledger|pagina|pantalla|disco/, `escenario.mjs importa ${x}`);
});
