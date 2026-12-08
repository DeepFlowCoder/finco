// Tests del PR 5 de SPEC-finanzas§documentos-PR — el CALENDARIO y el PLAN leen las pólizas y el
// contrato. La promesa que se falsea:
//   · cada prima entra con su FECHA (`vencimientosDePrima`, el único dueño) y NO suma a lo exigido:
//     la prima es NECESARIO, no deuda (GO 2026-10-08, «prima-en-lo-exigido» = (b)); una póliza sin
//     vigencia sale nombrada (`seguro-sin-vigencia`) sin volver parcial el alcance;
//   · su monto se calla sin `compromisos:seguros` confiable (prima + periodicidad contra la póliza);
//   · el cruce de la mensualidad del CONTRATO se DICE y jamás reemplaza a la derivada;
//   · D-G (a): el deducible del GMM es piso del previo del colchón de la REGLA, y bajo una meta
//     `colchon` su objetivo declarado lo acota (D6: la declaración gana), dicho en las reglas.
//
// TODOS LOS VALORES SON FICTICIOS: etiquetas de fantasía y montos redondos. Ningún test lee data/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { vencimientosDePrima, deducibleDeGmm } from "./seguros.mjs";
import { primasDeSeguros, planDeCortes, MOTIVOS_SIN_FECHA, MOTIVOS_DE_MONTO, horizonteDeCortes } from "./cortes-de-pago.mjs";
import { cruceConContrato, TOLERANCIA_CRUCE_CONTRATO_CENTAVOS } from "./compromisos.mjs";
import { estadoDeEntidad, indexar } from "./verificacion.mjs";
import { construirModeloPagos, glosaDeMotivo } from "./pagos-modelo.mjs";
import { validarModeloPagos, ESTADOS_DE_CRUCE, proyectarSinMontos } from "./pagos-contrato.mjs";
import { colchonDelPlan, construirModoAhorro, tramosDeTarjeta, REGLAS_DEL_PLAN, REGLA_DEDUCIBLE_GMM, REGLA_DEDUCIBLE_GMM_ACOTADA, COLCHON_PREVIO_FRACCION } from "./plan-ahorro.mjs";
import { ordenPayoff } from "./tarjetas.mjs";
import { renderTablero, primasDelHogar } from "./tablero.mjs";
import { capaAgenda } from "./pagos-pantalla.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "pagos");
const insumos = (nombre) => JSON.parse(readFileSync(join(FIX, `insumos-${nombre}.json`), "utf8"));

const HOY = "2026-10-06";
const S = (etiqueta, o = {}) => ({
  etiqueta, tipo: "vida", estado: "contratado", prima_centavos: 120000, periodicidad_pago: "mensual",
  vigencia_desde: "2026-01-20", vigencia_hasta: "2027-01-20", deducible_centavos: null, ...o,
});
/** Las marcas que abren `compromisos:seguros` de una póliza: prima y periodicidad, de la póliza. */
const marcasPoliza = (etiqueta) => ["prima", "periodicidad_pago"].map((campo) => ({ entidad: "seguro", etiqueta, campo, fuente: "poliza", verificado_en: "2026-01-20" }));
const estadosDe = (seguros, verifs = []) => estadoDeEntidad("seguro", seguros, indexar(verifs), HOY);

// ── las fechas: un dueño, anclado, sin el recibo de la renovación ───────────────────────────

test("vencimientosDePrima: cada fecha se cuenta desde `vigencia_desde` (un 31 no se corre) y el día de `vigencia_hasta` es la RENOVACIÓN", () => {
  const v = vencimientosDePrima(S("sint", { vigencia_desde: "2026-01-31", vigencia_hasta: "2027-01-31" }));
  assert.equal(v.vencimientos.length, 12, "una mensual da DOCE recibos en un año, no trece");
  assert.deepEqual(v.vencimientos.slice(0, 3).map((x) => x.fecha), ["2026-01-31", "2026-02-28", "2026-03-31"]);
  assert.equal(v.vencimientos.at(-1).fecha, "2026-12-31");
  const anual = vencimientosDePrima(S("sint", { periodicidad_pago: "anual", vigencia_desde: "2026-03-15", vigencia_hasta: "2027-03-15" }));
  assert.deepEqual(anual.vencimientos.map((x) => x.fecha), ["2026-03-15"]);
  const unDia = vencimientosDePrima(S("sint", { periodicidad_pago: "anual", vigencia_desde: "2026-03-15", vigencia_hasta: "2026-03-15" }));
  assert.deepEqual(unDia.vencimientos.map((x) => x.fecha), ["2026-03-15"], "una vigencia de un día tiene su recibo");
});

// ── las primas en el calendario: con fecha, gateadas, y FUERA de lo exigido ─────────────────

test("primasDeSeguros: dentro de [hoy, hasta], sólo las CONTRATADAS, y sin compuerta el monto se calla", () => {
  const seguros = [
    S("vida-sint"),
    S("auto-sint", { tipo: "auto", estado: "no-contratado", prima_centavos: null, periodicidad_pago: null, vigencia_desde: null, vigencia_hasta: null }),
  ];
  const r = primasDeSeguros({ seguros, hoy: HOY, hasta: "2026-12-31", estados: estadosDe(seguros) });
  assert.deepEqual(r.primas.map((x) => x.fecha), ["2026-10-20", "2026-11-20", "2026-12-20"]);
  assert.ok(r.primas.every((x) => x.entidad === "seguro" && x.etiqueta === "vida-sint"), "una ausencia declarada no tiene recibo");
  assert.ok(r.primas.every((x) => x.prima_centavos === null && x.motivo === "prima-sin-verificar" && x.compuerta === "no-confiable"));
  assert.deepEqual(r.sin_fecha, [], "un no-contratado no está «sin fecha»: no tiene recibo");
  const ok = primasDeSeguros({ seguros, hoy: HOY, hasta: "2026-12-31", estados: estadosDe(seguros, marcasPoliza("vida-sint")) });
  assert.ok(ok.primas.every((x) => x.prima_centavos === 120000 && x.motivo === "prima-de-poliza" && x.compuerta === "confiable"));
  // un declarado registra y NO verifica: la compuerta sigue cerrada
  const decl = marcasPoliza("vida-sint").map((m) => ({ ...m, fuente: "declarado" }));
  assert.ok(primasDeSeguros({ seguros, hoy: HOY, hasta: "2026-12-31", estados: estadosDe(seguros, decl) }).primas.every((x) => x.prima_centavos === null));
});

test("primasDeSeguros: lo que no se puede fechar sale NOMBRADO, con glosa, en el vocabulario cerrado", () => {
  const seguros = [
    S("sin-vig", { vigencia_desde: null }),
    S("sin-per", { periodicidad_pago: null }),
    S("sin-prima", { prima_centavos: null }),
  ];
  const r = primasDeSeguros({ seguros, hoy: HOY, hasta: "2026-12-31", estados: estadosDe(seguros) });
  assert.deepEqual(r.primas, []);
  assert.deepEqual(r.sin_fecha.map((d) => [d.etiqueta, d.motivo]), [
    ["sin-vig", "seguro-sin-vigencia"], ["sin-per", "seguro-sin-periodicidad"], ["sin-prima", "seguro-sin-prima"],
  ]);
  for (const d of r.sin_fecha) assert.ok(MOTIVOS_SIN_FECHA[d.motivo] && glosaDeMotivo(d.motivo), d.motivo);
  for (const k of ["prima-de-poliza", "prima-sin-verificar"]) assert.ok(MOTIVOS_DE_MONTO[k] && glosaDeMotivo(k), k);
});

test("la prima NO entra a `planDeCortes`: lo exigido, el `cabe` y el ALCANCE son los mismos con y sin pólizas", () => {
  const i = insumos("denso");
  const sin = construirModeloPagos(i, { hoy: i._hoy });
  const seguros = [S("vida-sint"), S("sin-vig", { vigencia_desde: null })];
  const verificaciones = [...i.verificaciones, ...marcasPoliza("vida-sint")];
  const con = construirModeloPagos({ ...i, seguros, verificaciones }, { hoy: i._hoy });
  assert.equal(validarModeloPagos(con).ok, true, JSON.stringify(validarModeloPagos(con).errores));
  const cara = (m) => m.veredicto.meses.map((x) => ({ mes: x.mes, cabe: x.cabe, motivo: x.motivo, n: x.n_cortes, cortes: x.cortes.map((c) => `${c.fecha}|${c.etiqueta}`) }));
  assert.deepEqual(cara(con), cara(sin), "las primas no tocan ni una ventana");
  assert.deepEqual([con.veredicto.exigido, con.veredicto.cabe, con.veredicto.alcance_completo], [sin.veredicto.exigido, sin.veredicto.cabe, sin.veredicto.alcance_completo]);
  assert.equal(con.veredicto.sin_fecha.some((d) => d.entidad === "seguro"), false, "una póliza sin fecha NO vuelve parcial el alcance");
  // …pero SÍ se ven: en los meses del horizonte, con fecha y monto (la compuerta abrió)
  const primas = con.veredicto.meses.flatMap((x) => x.primas);
  assert.deepEqual(primas.map((x) => x.fecha), ["2026-10-20", "2026-11-20", "2026-12-20"]);
  assert.ok(primas.every((x) => x.monto.centavos === 120000 && x.monto.estado === "medido" && x.monto.motivo === "prima-de-poliza"));
  // y en la agenda, como NECESARIO, con la sin-fecha en SU lista
  const ag = construirModeloPagos({ ...i, seguros, verificaciones }, { hoy: "2026-10-15", ventanaDias: 7 });
  const ev = ag.agenda.eventos.filter((e) => e.entidad === "seguro");
  assert.deepEqual(ev.map((e) => [e.clase, e.fecha, e.dias, e.monto.centavos]), [["necesario", "2026-10-20", 5, 120000]]);
  assert.deepEqual(ag.agenda.sin_fecha.filter((d) => d.entidad === "seguro").map((d) => [d.etiqueta, d.motivo]), [["sin-vig", "seguro-sin-vigencia"]]);
  assert.ok(ag.agenda.sin_fecha.every((d) => d.glosa), "todo «sin fecha» lleva su glosa");
  // la pantalla la rotula «Prima» y dice que no suma; sin montos, la cifra no sale
  const html = capaAgenda(proyectarSinMontos(ag));
  assert.match(html, /Prima/);
  assert.match(html, /no suma a lo exigido/);
});

// ── el cruce contra el contrato: se dice, no reemplaza ──────────────────────────────────────

test("cruceConContrato: vocabulario cerrado (el del contrato del modelo), tolerancia de un peso, diferencia firmada", () => {
  const vistos = new Set();
  const ver = (r) => { vistos.add(r.estado); return r; };
  assert.deepEqual(ver(cruceConContrato(500000, null)), { estado: "sin-contrato", diferencia_centavos: null });
  assert.deepEqual(ver(cruceConContrato(null, 500000)), { estado: "sin-derivada", diferencia_centavos: null });
  assert.deepEqual(ver(cruceConContrato(500000 + TOLERANCIA_CRUCE_CONTRATO_CENTAVOS, 500000)), { estado: "coincide", diferencia_centavos: TOLERANCIA_CRUCE_CONTRATO_CENTAVOS });
  assert.deepEqual(ver(cruceConContrato(480000, 500000)), { estado: "distinta", diferencia_centavos: -20000 });
  assert.deepEqual([...vistos].sort(), [...ESTADOS_DE_CRUCE].sort());
});

test("la ficha del préstamo DICE la mensualidad del contrato y su cruce; la derivada y las ventanas no cambian", () => {
  const i = insumos("denso");
  const sin = construirModeloPagos(i, { hoy: i._hoy });
  const prestamos = i.prestamos.map((p, k) => (k === 0 ? { ...p, pago_mensual_centavos: 99900 } : p));
  const con = construirModeloPagos({ ...i, prestamos }, { hoy: i._hoy });
  assert.equal(validarModeloPagos(con).ok, true);
  const [a, b] = con.prestamos;
  assert.deepEqual([a.cruce_contrato, a.mensualidad_contrato.centavos, a.mensualidad_contrato.estado], ["distinta", 99900, "declarado"]);
  assert.deepEqual(a.mensualidad, sin.prestamos[0].mensualidad, "la derivada se queda: el contrato no la reemplaza");
  assert.deepEqual([b.cruce_contrato, b.mensualidad_contrato.motivo], ["sin-contrato", "sin-mensualidad-de-contrato"]);
  assert.deepEqual(con.veredicto, sin.veredicto);
});

// ── D-G: el deducible del GMM, piso del previo de la REGLA; una meta lo acota ──────────────

test("deducibleDeGmm: el MAYOR de los GMM contratados; sin GMM o sin deducible, null con su motivo (jamás un cero)", () => {
  const g = (etiqueta, o = {}) => S(etiqueta, { tipo: "gmm", ...o });
  assert.deepEqual(deducibleDeGmm([]), { centavos: null, etiqueta: null, motivo: "sin-gmm", n: 0 });
  assert.equal(deducibleDeGmm([g("a", { estado: "no-contratado", prima_centavos: null, deducible_centavos: 900000 })]).motivo, "sin-gmm");
  assert.deepEqual(deducibleDeGmm([g("a")]).motivo, "gmm-sin-deducible");
  assert.deepEqual(deducibleDeGmm([g("a", { deducible_centavos: 1500000 }), g("b", { deducible_centavos: 2500000 }), S("vida", { deducible_centavos: 9900000 })]),
    { centavos: 2500000, etiqueta: "b", motivo: null, n: 2 });
});

test("D-G: sin deducible el colchón es el de siempre; con uno mayor que la fracción, el previo SUBE a él (y el objetivo, al menos al previo)", () => {
  const nec = 1000000;
  const base = colchonDelPlan({ necesarioCentavos: nec, hoy: HOY });
  assert.deepEqual([base.previo_centavos, base.objetivo_centavos, base.deducible_gmm_centavos, base.motivo_deducible], [nec * COLCHON_PREVIO_FRACCION, nec, null, "sin-gmm"]);
  const chico = colchonDelPlan({ necesarioCentavos: nec, hoy: HOY, deducibleGmm: { centavos: 100000 } });
  assert.deepEqual([chico.previo_centavos, chico.deducible_sube_previo], [base.previo_centavos, false], "un deducible menor que la fracción no mueve nada");
  const grande = colchonDelPlan({ necesarioCentavos: nec, hoy: HOY, deducibleGmm: { centavos: 1800000 } });
  assert.deepEqual([grande.previo_centavos, grande.objetivo_centavos, grande.deducible_sube_previo, grande.deducible_acotado_por_meta], [1800000, 1800000, true, false]);
});

test("D-G bajo D6: con meta `colchon` su objetivo GANA — acota el previo aunque el deducible sea mayor, y se DICE", () => {
  const nec = 1000000;
  const hz = (target) => ({ metas: [{ etiqueta: "colchon", target_centavos: target, estado: "activa", cuenta: null }], cuentas: [], verificaciones: [], filas: [] });
  const amplia = colchonDelPlan({ necesarioCentavos: nec, hoy: HOY, horizonte: hz(5000000), deducibleGmm: { centavos: 1800000 } });
  assert.deepEqual([amplia.fuente, amplia.previo_centavos, amplia.objetivo_centavos, amplia.deducible_acotado_por_meta], ["meta", 1800000, 5000000, false], "el piso también rige bajo la meta");
  const corta = colchonDelPlan({ necesarioCentavos: nec, hoy: HOY, horizonte: hz(700000), deducibleGmm: { centavos: 1800000 } });
  assert.deepEqual([corta.fuente, corta.previo_centavos, corta.objetivo_centavos, corta.deducible_acotado_por_meta], ["meta", 700000, 700000, true]);
});

test("D-G: el plan imprime la regla CON su glosa, y el `ModeloPagos` lleva el deducible como celda", () => {
  const TARJ = [{ etiqueta: "Alfa", saldo_centavos: 900000, tasa: "48" }];
  const MES = (n) => ({ n: 80, necesario: n, discrecional: 500000, mixto: 0, deuda: 0, "sin-categoria": 0, unico: 0, mecanica: 0, vivienda: 0, ingreso_visto: 0, porDia: {} });
  const armar = (seguros, horizonte = null) => construirModoAhorro({
    hoy: HOY, ordenAv: ordenPayoff(TARJ, [], "avalancha"),
    tramosPor: new Map(TARJ.map((t) => [t.etiqueta, tramosDeTarjeta({ etiqueta: t.etiqueta, totalCentavos: t.saldo_centavos, diferidoCentavos: 0 })])),
    prestamos: [], decl: {}, gastoPorMes: { "2026-07": MES(1000000), "2026-08": MES(1000000), "2026-09": MES(1000000) },
    ingresos: [{ etiqueta: "Uno", modalidad: "observado", neto_centavos: 4000000 }], participantes: [{ nombre: "Uno" }], horizonte, seguros,
  });
  assert.equal(armar([]).reglas, REGLAS_DEL_PLAN, "sin GMM, las reglas de siempre");
  const gmm = [S("gmm-sint", { tipo: "gmm", deducible_centavos: 1800000 })];
  const a = armar(gmm);
  assert.equal(a.colchon.previo_centavos, 1800000);
  assert.ok(a.reglas.colchon.startsWith(REGLAS_DEL_PLAN.colchon) && a.reglas.colchon.endsWith(REGLA_DEDUCIBLE_GMM), a.reglas.colchon);
  const hz = { metas: [{ etiqueta: "colchon", target_centavos: 700000, estado: "activa", cuenta: null }], cuentas: [], verificaciones: [], filas: [] };
  assert.ok(armar(gmm, hz).reglas.colchon.endsWith(REGLA_DEDUCIBLE_GMM_ACOTADA));
  // en el ModeloPagos: celda derivada con su supuesto; sin GMM, el hueco nombrado
  const i = { ...insumos("denso"), presupuesto: {
    gasto_por_mes: { "2026-07": MES(1000000), "2026-08": MES(1000000), "2026-09": MES(1000000) },
    ingresos: [{ etiqueta: "Uno", modalidad: "observado", neto_centavos: 4000000 }], participantes: [{ nombre: "Uno" }], prestaciones: [],
  } };
  const conGmm = construirModeloPagos({ ...i, seguros: gmm }, { hoy: i._hoy });
  assert.equal(validarModeloPagos(conGmm).ok, true, JSON.stringify(validarModeloPagos(conGmm).errores));
  const c = conGmm.plan.presupuesto.colchon;
  assert.deepEqual([c.deducible_gmm.centavos, c.deducible_gmm.estado, c.deducible_sube_previo, c.previo.centavos], [1800000, "derivado", true, 1800000]);
  const sinGmm = construirModeloPagos(i, { hoy: i._hoy }).plan.presupuesto.colchon;
  assert.deepEqual([sinGmm.deducible_gmm.estado, sinGmm.deducible_gmm.motivo, sinGmm.previo.centavos], ["sin-dato", "sin-gmm", 1000000 * COLCHON_PREVIO_FRACCION]);
});

test("riesgo declarado: un vida o GMM `no-contratado`/`cancelado` sale en el plan como nota SIN cifra; otro tipo, no", () => {
  const i = insumos("denso");
  const aus = (etiqueta, tipo, estado) => ({ etiqueta, tipo, estado, prima_centavos: null, periodicidad_pago: null, vigencia_desde: null, vigencia_hasta: null });
  const m = construirModeloPagos({ ...i, seguros: [aus("v", "vida", "no-contratado"), aus("g", "gmm", "cancelado"), aus("a", "auto", "no-contratado"), S("vida-sint")] }, { hoy: i._hoy });
  assert.equal(validarModeloPagos(m).ok, true);
  const r = m.plan.presupuesto.riesgos_declarados;
  assert.deepEqual(r.map((x) => [x.tipo, x.estado]), [["vida", "no-contratado"], ["gmm", "cancelado"]]);
  assert.ok(r.every((x) => /un siniestro vuelve a la tarjeta/.test(x.glosa) && !/\d{3}/.test(x.glosa)), "sin cifra");
  assert.deepEqual(construirModeloPagos(i, { hoy: i._hoy }).plan.presupuesto.riesgos_declarados, []);
});

// ── la hoja: «Vida» nombra la prima al mes, gateada ─────────────────────────────────────────

test("tablero «Vida»: la prima al mes de las pólizas contratadas, gateada por `compromisos:seguros`; sin pólizas, nada", () => {
  const seguros = [S("vida-sint"), S("anual-sint", { periodicidad_pago: "anual", prima_centavos: 2400000 }), S("sin-per", { periodicidad_pago: null })];
  assert.deepEqual(primasDelHogar({ seguros }), { n: 3, mensual_centavos: 120000 + 200000, sin_dato: 1 });
  assert.deepEqual(primasDelHogar({}), { n: 0, mensual_centavos: null, sin_dato: 0 });
  const seccion = (html) => html.slice(html.indexOf('id="vida"'), html.indexOf("</section>", html.indexOf('id="vida"')));
  assert.doesNotMatch(seccion(renderTablero({ seguros: [] }, { hoy: HOY })), /Seguros:/);
  const cerrado = seccion(renderTablero({ seguros }, { hoy: HOY }));
  assert.match(cerrado, /Seguros: 3 póliza\(s\)/);
  assert.doesNotMatch(cerrado, /vida-primas/, "sin compuerta no se rinde el monto");
  const verificaciones = seguros.flatMap((s) => marcasPoliza(s.etiqueta));
  const abierto = seccion(renderTablero({ seguros, verificaciones }, { hoy: HOY, montos: true }));
  assert.match(abierto, /id="vida-primas"[^>]*>Seguros: prima al mes <b>\$3,200<\/b>/);
  assert.match(seccion(renderTablero({ seguros, verificaciones }, { hoy: HOY })), /prima al mes <b>·····<\/b>/, "los pesos, sólo con montos");
  assert.match(abierto, /se nombra, no se suma otra vez/);
});

test("el horizonte de las primas del `ModeloPagos` es el MISMO del plan de cortes", () => {
  const seguros = [S("vida-sint")];
  const hasta = horizonteDeCortes(HOY);
  const r = primasDeSeguros({ seguros, hoy: HOY, hasta, estados: estadosDe(seguros) });
  assert.equal(r.primas.at(-1).fecha <= hasta, true);
  assert.equal(planDeCortes({ tarjetas: [], hoy: HOY, hasta }).cortes.length, 0, "planDeCortes no conoce pólizas");
});
