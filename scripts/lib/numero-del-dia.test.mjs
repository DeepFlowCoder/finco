// Etapa 3: datos completamente sintéticos. D-R2 enmienda D-F (GO 2026-11-05).
import { test } from "node:test";
import assert from "node:assert/strict";
import { seguimientoDelMes } from "./presupuesto-modelo.mjs";
import { construirModoAhorro } from "./plan-ahorro.mjs";
import { capacidadDeAbono, topeYDiario } from "./presupuesto-modelo.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { validarModeloPagos, proyectarSinMontos } from "./pagos-contrato.mjs";
import { construirTableroHogar } from "./tablero-hogar-modelo.mjs";
import { seccionHoy } from "./tablero-hogar-pantalla.mjs";

const mes = (libre = 62000, porDiaCubeta = {}) => ({
  n: 8, necesario: 0, discrecional: libre, mixto: 0, deuda: 0,
  "sin-categoria": 0, vivienda: 0, unico: 0, mecanica: 0, porDiaCubeta,
});
const ingresos = [{ etiqueta: "Sueldo sintético", periodicidad_pago: "quincenal", dia_pago: 10, dia_pago_2: 25 }];
const seguir = (extra = {}) => seguimientoDelMes({
  hoy: "2030-01-03", ingresos,
  porMes: {
    "2029-11": mes(),
    "2029-12": mes(62000, { 24: { discrecional: 999 }, 25: { discrecional: 3000 }, 31: { discrecional: 1000 } }),
    "2030-01": mes(0, { 2: { discrecional: 2000 } }),
  }, ...extra,
});

test("D-R2: la ventana cruza mes y año; suma desde el pago anterior y excluye el siguiente", () => {
  const s = seguir();
  assert.deepEqual(s.ventana, {
    origen: "pagos", motivo: null, desde: "2029-12-25", hasta: "2030-01-09",
    proximo_pago: "2030-01-10", pagos_por_mes: 2,
  });
  assert.equal(s.diasRestantes, 7);
  assert.equal(s.gastadoQuincena, 6000);
  assert.equal(s.gastadoMes, 2000, "la serie del mes conserva su propia ventana");
  const c = s.rangos.find((n) => n.nombre === "conservador");
  assert.equal(c.topeQuincena, 31000);
  assert.equal(c.disponible, 25000);
  assert.equal(c.minimo, Math.round(Math.round(25000 / 7) * .85));
  assert.equal(c.maximo, Math.round(Math.round(25000 / 7) * 1.15));
});

test("D-R2: el día de pago abre ventana y el fin de semana no inventa un adelanto", () => {
  const s = seguir({ hoy: "2030-01-10" });
  assert.equal(s.ventana.desde, "2030-01-10");
  assert.equal(s.ventana.proximo_pago, "2030-01-25");
  assert.equal(s.diasRestantes, 15);
  assert.equal(s.gastadoQuincena, 0);
  const sabado = seguir({ hoy: "2030-01-26" });
  assert.equal(sabado.ventana.desde, "2030-01-25");
});

test("D-R2: pago mensual usa el tope mensual; día inexistente cae al último como la agenda", () => {
  const s = seguir({ hoy: "2030-02-28", ingresos: [{ periodicidad_pago: "mensual", dia_pago: 31 }],
    porMes: { "2030-01": mes(), "2030-02": mes(0) } });
  assert.equal(s.ventana.desde, "2030-02-28");
  assert.equal(s.ventana.proximo_pago, "2030-03-31");
  assert.equal(s.diasRestantes, 31);
  assert.equal(s.rangos[0].topeQuincena, s.rangos[0].topeMensual);
});

test("D-R2: sin días o periodicidad se conserva calendario y se dice por qué", () => {
  for (const ingreso of [[], [{ dia_pago: 10 }], [{ periodicidad_pago: "quincenal", dia_pago: 10 }]]) {
    const s = seguir({ ingresos: ingreso });
    assert.equal(s.ventana.origen, "calendario");
    assert.equal(s.ventana.motivo, "ingreso-sin-calendario");
    assert.equal(s.ventana.desde, "2030-01-01");
    assert.equal(s.ventana.hasta, "2030-01-15");
    assert.equal(s.gastadoQuincena, 2000);
    assert.equal(s.diasRestantes, 13);
  }
});

test("D-R2: calendarios distintos se declaran ambiguos; nunca se elige un sueldo por posición", () => {
  const dos = [...ingresos, { periodicidad_pago: "mensual", dia_pago: 5 }];
  assert.equal(seguir({ ingresos: dos }).ventana.motivo, "ingresos-con-calendarios-distintos");
  assert.deepEqual(seguir({ ingresos: dos }).ventana, seguir({ ingresos: dos.toReversed() }).ventana);
});

test("D-R2: el plan pasa los ingresos al mismo seguimiento, sin copiar el calendario", () => {
  const porMes = { "2029-12": mes(), "2030-01": mes(0) };
  const plan = construirModoAhorro({ hoy: "2030-01-03", ingresos, gastoPorMes: porMes });
  assert.deepEqual(plan.presupuesto.seguimiento.ventana, seguir({ porMes }).ventana);
});

const horizonte = { metas: [{ etiqueta: "Meta sintética", target_centavos: 9000, deadline: "2030-03", estado: "activa" }], cuentas: [], verificaciones: [], filas: [] };
const gastosFijos = [{ etiqueta: "Anual sintético", monto_centavos: 12000, periodicidad: "anual", mes_de_pago: 3 }];

test("D-R3: metas y anuales bajan el margen de hoy y el abono; la derivación conserva ambas reservas", async () => {
  const { apartadosDelPlan } = await import("./apartados-modelo.mjs");
  const a = apartadosDelPlan({ horizonte, gastosFijos, hoy: "2030-01-03" });
  assert.equal(a.total.centavos, 7000);
  assert.deepEqual(a.lista.map((x) => x.aportacion.centavos), [3000, 4000]);
  const s = seguir({ apartadosCentavos: a.total.centavos });
  const base = seguir();
  assert.equal(s.rangos[0].disponible, base.rangos[0].disponible - 3500);
  const c = capacidadDeAbono({ ingresoTotal: 150000, ingresoCompleto: true, necesarioTotal: 0,
    libreActual: 62000, apartadosCentavos: a.total.centavos });
  assert.equal(c[0].abono, 81000);
  const plan = construirModoAhorro({ hoy: "2030-01-03", ingresos: [{ ...ingresos[0], modalidad: "observado", neto_centavos: 150000 }],
    gastoPorMes: { "2029-12": mes(), "2030-01": mes(0) }, horizonte, gastosFijos });
  assert.equal(plan.presupuesto.apartados.total.centavos, 7000);
  assert.equal(plan.escenarios[0].a_deuda_centavos, 81000);
  assert.equal(plan.presupuesto.seguimiento.rangos[0].disponible, 27500);
  assert.equal(plan.presupuesto.niveles[0].minimo, Math.round(Math.round(55000 / 31) * .85));
});

test("D-R3: el rango de referencia también descuenta apartados y no rellena el ausente", () => {
  assert.equal(topeYDiario({ tope: 62000, dias: 31, apartadosCentavos: 31000 }).minimo, 850);
  assert.equal(topeYDiario({ tope: 62000, dias: 31, apartadosCentavos: null }).minimo, null);
});

test("D-R3: apartados sin medir no se convierten en cero ni permiten inventar abono o rango", async () => {
  const { apartadosDelPlan } = await import("./apartados-modelo.mjs");
  const roto = { ...horizonte, metas: [{ ...horizonte.metas[0], target_centavos: null }] };
  const a = apartadosDelPlan({ horizonte: roto, hoy: "2030-01-03" });
  assert.equal(a.total.estado, "sin-dato");
  assert.equal(a.total.centavos, null);
  const c = capacidadDeAbono({ ingresoTotal: 150000, ingresoCompleto: true, necesarioTotal: 0, libreActual: 62000, apartadosCentavos: null });
  assert.equal(c[0].abono, null);
  assert.equal(c[0].motivo, "apartados-sin-medir");
  const r = seguir({ apartadosCentavos: null }).rangos[0];
  assert.equal(r.disponible, null);
  assert.equal(r.minimo, null);
  assert.equal(r.maximo, null);
});

test("D-R3: si el apartado supera el margen, conserva el déficit y el rango ordenado", () => {
  const r = seguir({ apartadosCentavos: 100000 }).rangos[0];
  assert.equal(r.disponible, -25000);
  assert.ok(r.minimo <= r.maximo && r.maximo < 0);
});

test("D-R3: pausadas, alcanzadas, sin plazo y en espera no inventan aportación mensual", async () => {
  const { apartadosDelPlan } = await import("./apartados-modelo.mjs");
  const metas = [
    { ...horizonte.metas[0], etiqueta: "Pausa", estado: "pausada" },
    { ...horizonte.metas[0], etiqueta: "Llegó", target_centavos: 0 },
    { ...horizonte.metas[0], etiqueta: "Sin fecha", deadline: null },
    { ...horizonte.metas[0], etiqueta: "Después", depende_de: "libre-de-deudas" },
  ];
  const a = apartadosDelPlan({ horizonte: { ...horizonte, metas }, hoy: "2030-01-03" });
  assert.equal(a.total.centavos, 0);
  assert.equal(a.lista.length, 0);
  assert.equal(a.no_exigibles.length, 4, "la ausencia de aporte se dice por su veredicto");
});

test("D-R3: al quedar sin deuda, la meta que la esperaba aparta con el juez de D7", async () => {
  const { apartadosDelPlan } = await import("./apartados-modelo.mjs");
  const h = { ...horizonte, metas: [{ ...horizonte.metas[0], depende_de: "libre-de-deudas" }] };
  assert.equal(apartadosDelPlan({ horizonte: h, hoy: "2030-01-03", hayDeuda: false }).total.centavos, 3000);
});

test("D-R3: de insumos a celdas y pantalla, misma derivación; la proyección sin montos no filtra cifras", () => {
  const m = construirModeloPagos({ horizonte, gastos_fijos: gastosFijos, presupuesto: {
    gasto_por_mes: { "2029-12": mes(), "2030-01": mes(0) },
    ingresos: [{ ...ingresos[0], modalidad: "observado", neto_centavos: 150000 }],
  } }, { hoy: "2030-01-03" });
  assert.equal(validarModeloPagos(m).ok, true);
  const t = construirTableroHogar({ modelo: m });
  assert.equal(t.hoy_.apartados, m.plan.presupuesto.apartados);
  assert.equal(t.hoy_.diario.apartado.centavos, 3500);
  const html = seccionHoy(t);
  assert.match(html, /data-apartados/);
  assert.match(html, /Meta sintética/);
  assert.match(html, /Anual sintético/);
  assert.match(html, /tope − gastado − apartado/);
  assert.doesNotMatch(seccionHoy(proyectarSinMontos(t)), /\$[\d,.]/);
  const roto = structuredClone(m);
  delete roto.plan.presupuesto.apartados.total;
  assert.equal(validarModeloPagos(roto).ok, false);
});
