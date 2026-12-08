// Tests de «Tu gasto» (`gasto-modelo.mjs`, PURO), sobre filas INVENTADAS:
//   · el detector de fugas: recurrente (uno por mes en ≥ 3 meses), cambio de precio, nuevo en 60
//     días, posible doble (mismo importe a ≤ 4 días); lo del banco y lo sin nombre no son fugas;
//   · las compras nuevas a meses salen de la ficha (`parcialidad === 1`) y lo sin lector se DICE;
//   · un bloque que no se puede armar trae su motivo (con glosa), jamás un panel de ceros;
//   · lo del banco: un mes sin estado no es un cero, y el promedio es sobre los meses medidos;
//   · el ritmo cuenta desde tu día de pago, o desde la quincena del calendario y lo dice;
//   · los vocabularios del contrato son los MISMOS del modelo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  fugasDelGasto, comercioDe, construirAnalisisGasto, GLOSAS_DE_GASTO, CLASES_DE_FUGA, DIRECCIONES, CUBETAS,
  MESES_DE_RECURRENTE, DIAS_DE_NUEVO,
  TIPOS_DE_PERIODO, CLASES_DE_HABITO, GRAFICA_DE_HABITO, normalizarPeriodo, semanasDelGasto, vidaYDeuda, alertasDelGasto,
  filasDelPeriodo, filtrarGasto, explorarGasto, habitosDelGasto, UMBRAL_DIA_CARO_X100, UMBRAL_DISPARO_PCT,
  proyeccionAEsteRitmo, DIAS_MINIMOS_PROYECCION,
} from "./gasto-modelo.mjs";
import { CLASES_DE_FUGA_APP, DIRECCIONES_DE_GASTO, CUBETAS_DE_GASTO, TIPOS_DE_PERIODO_APP, CLASES_DE_HABITO_APP, GRAFICAS_DE_HABITO_APP } from "./app-local/contrato.mjs";
import { TOLERANCIA_DIAS_DUP } from "./dedup-estados.mjs";

const TAX = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "taxonomy.json"), "utf8"));
const HOY = "2026-10-06";
let id = 0;
const fila = (fecha, descripcion, centavos, categoria = "gasto.entretenimiento", extra = {}) => ({ id: ++id, fecha, descripcion, monto_centavos: -centavos, categoria, institucion: "banco-sint", ...extra });
const clases = (l) => l.map((f) => `${f.clase}:${f.comercio}`).sort();

test("vocabularios: los del contrato son los MISMOS del modelo, y cada motivo tiene su glosa de tú", () => {
  assert.deepEqual([...CLASES_DE_FUGA_APP], [...CLASES_DE_FUGA]);
  assert.deepEqual([...DIRECCIONES_DE_GASTO], [...DIRECCIONES]);
  assert.deepEqual([...CUBETAS_DE_GASTO], [...CUBETAS]);
  for (const g of Object.values(GLOSAS_DE_GASTO)) {
    assert.ok(g.length >= 8);
    assert.doesNotMatch(g, /\b(querés|tenés|podés|elegí)\b/);
  }
});

test("comercio: la cabeza de la sesión de grupos, si no el destinatario, si no «sin nombre legible»", () => {
  assert.equal(comercioDe({ descripcion: "CINEPOLIS SINT 123" }), "cinepolis");
  assert.equal(comercioDe({ descripcion: "SPEI 0042", beneficiario: "Persona Sint" }), "persona sint");
  assert.equal(comercioDe({ descripcion: "123 456" }), "sin nombre legible");
});

test("fugas: recurrente, cambio de precio, nuevo y posible doble; lo del banco y lo sin nombre no entran", () => {
  const gasto = [
    // Recurrente con cambio de precio: uno por mes en tres meses.
    fila("2026-07-09", "STREAMSINT MENSUAL", 19900, "gasto.suscripciones"),
    fila("2026-08-09", "STREAMSINT MENSUAL", 19900, "gasto.suscripciones"),
    fila("2026-09-09", "STREAMSINT MENSUAL", 24900, "gasto.suscripciones"),
    // Recurrente sin cambio.
    fila("2026-07-02", "GIMNASIOSINT", 50000), fila("2026-08-02", "GIMNASIOSINT", 50000), fila("2026-09-02", "GIMNASIOSINT", 50000),
    // Dos en un mes: NO es cadencia mensual.
    fila("2026-07-03", "TAQUERIASINT", 10000), fila("2026-07-20", "TAQUERIASINT", 12000), fila("2026-08-03", "TAQUERIASINT", 9000), fila("2026-09-03", "TAQUERIASINT", 9000),
    // Nuevo (primer movimiento a menos de 60 días) y doble (mismo importe a 2 días).
    fila("2026-09-20", "TIENDANUEVA SINT", 30000, "gasto.compras"), fila("2026-09-22", "TIENDANUEVA SINT", 30000, "gasto.compras"),
    // Lo que cobra el banco: tiene su bloque, no es fuga aunque se repita.
    fila("2026-07-28", "INTERES SINT", 25000, "gasto.comisiones"), fila("2026-08-28", "INTERES SINT", 25000, "gasto.comisiones"), fila("2026-09-28", "INTERES SINT", 25000, "gasto.comisiones"),
    // Sin nombre legible: no es un comercio.
    fila("2026-09-01", "0001 0002", 5000), fila("2026-09-02", "0001 0002", 5000),
  ];
  const l = fugasDelGasto(gasto, { hoy: HOY, tax: TAX });
  // Lo recurrente y los cambios de precio ya no son de este detector: un solo juez, el de
  // «Suscripciones y comisiones» (`recurrentes-modelo`, D1 = a). Aquí sólo nuevos y dobles.
  assert.deepEqual(clases(l), ["nuevo:tiendanueva", "posible-doble:tiendanueva"].sort());
  assert.ok(!l.some((f) => f.clase === "recurrente" || f.clase === "cambio-de-precio"), "un solo juez de lo recurrente");
  const doble = l.find((f) => f.clase === "posible-doble");
  assert.deepEqual([doble.fecha, doble.fecha_2, doble.importe_centavos], ["2026-09-20", "2026-09-22", 30000]);
  assert.equal(MESES_DE_RECURRENTE, 3);
  assert.equal(DIAS_DE_NUEVO, 60);
  // El doble usa la vara del dedup: a TOLERANCIA_DIAS_DUP + 1 días ya no es doble.
  const lejos = fugasDelGasto([fila("2026-09-01", "OTRASINT", 1000), fila(`2026-09-${String(2 + TOLERANCIA_DIAS_DUP).padStart(2, "0")}`, "OTRASINT", 1000)], { hoy: HOY, tax: TAX });
  assert.equal(lejos.filter((f) => f.clase === "posible-doble").length, 0);
});

test("sin taxonomía, cada bloque dice su motivo (con glosa) y ninguno es un panel de ceros", () => {
  const g = construirAnalisisGasto({ hoy: HOY, filas: [fila("2026-09-01", "X", 100)], tax: null, cuerpoDeVariables: () => ({}) });
  for (const k of ["mes", "recortable", "comercios", "fugas", "ritmo"]) {
    assert.equal(g[k].ok, false, k);
    assert.ok(GLOSAS_DE_GASTO[g[k].motivo], `${k}: ${g[k].motivo}`);
  }
});

test("compras nuevas a meses: la primera parcialidad de la ficha; una tarjeta sin lector se DICE", () => {
  const fichas = [
    { etiqueta: "Alfa sint", msi: { estado: "medido", periodo: "2026-09", promos: [
      { plazo: 6, parcialidad: 1, restantes: 5, mensualidad: { centavos: 10000 } },
      { plazo: 12, parcialidad: 4, restantes: 8, mensualidad: { centavos: 5000 } },
    ] } },
    { etiqueta: "Beta sint", msi: { estado: "sin-lector", promos: [] } },
  ];
  const g = construirAnalisisGasto({ hoy: HOY, filas: [], tax: TAX, porMes: {}, fichas, cuerpoDeVariables: () => ({}) });
  assert.deepEqual(g.fugas.lista.filter((f) => f.clase === "msi-nueva").map((f) => [f.tarjeta, f.plazo, f.restantes, f.mensualidad_centavos]), [["Alfa sint", 6, 5, 10000]]);
  assert.deepEqual(g.fugas.msi_sin_lector, [{ tarjeta: "Beta sint", estado: "sin-lector" }]);
});

test("lo del banco: intereses e IVA del estado, comisiones que no son interés; un mes sin estado no es cero", () => {
  const filas = [
    fila("2026-07-10", "ALGO SINT", 100000, "gasto.restaurantes"), fila("2026-08-10", "ALGO SINT", 100000, "gasto.restaurantes"),
    fila("2026-09-10", "ALGO SINT", 100000, "gasto.restaurantes"), fila("2026-10-02", "ALGO SINT", 100000, "gasto.restaurantes"),
    fila("2026-08-15", "ANUALIDAD SINT", 50000, "gasto.comisiones", { periodo: "2026-08" }),
    fila("2026-08-28", "INTERES ORDINARIO", 30000, "gasto.comisiones", { periodo: "2026-08" }),
  ];
  const costos = { filas: [
    { tarjeta: "Alfa sint", periodo: "2026-08", intereses_centavos: 30000, iva_centavos: 4800, n_mixtos: 0 },
    { tarjeta: "Alfa sint", periodo: "2026-09", intereses_centavos: 20000, iva_centavos: 3200, n_mixtos: 1 },
  ], problemas: [] };
  const g = construirAnalisisGasto({ hoy: HOY, filas, tax: TAX, costos, cuerpoDeVariables: () => ({}) });
  const por = Object.fromEntries(g.banco.meses.map((m) => [m.mes, m]));
  assert.equal(por["2026-07"].estados, 0, "julio no tiene estado: hueco, no cero");
  assert.deepEqual([por["2026-08"].intereses_centavos, por["2026-08"].iva_centavos, por["2026-08"].comisiones_centavos], [30000, 4800, 50000], "el interés no se cuenta dos veces");
  assert.equal(g.banco.n_meses_medidos, 2);
  assert.equal(g.banco.total_centavos, 30000 + 4800 + 50000 + 20000 + 3200);
  assert.equal(g.banco.promedio_centavos, Math.round(g.banco.total_centavos / 2));
  assert.equal(g.banco.n_mixtos, 1);
});

test("el ritmo: por día desde tu pago (con calendario quincenal) o por la quincena del calendario, y lo dice", () => {
  const filas = ["2026-07", "2026-08", "2026-09"].flatMap((m) => [fila(`${m}-11`, "CAFESINT", 1000, "gasto.restaurantes"), fila(`${m}-02`, "CAFESINT", 3000, "gasto.restaurantes")]);
  filas.push(fila("2026-10-01", "CAFESINT", 1000, "gasto.restaurantes"));
  const ingresos = [{ etiqueta: "Uno", periodicidad_pago: "quincenal", dia_pago: 10, dia_pago_2: 25 }];
  const conPago = construirAnalisisGasto({ hoy: HOY, filas, tax: TAX, ingresos, cuerpoDeVariables: () => ({}) }).ritmo;
  assert.equal(conPago.base, "pago");
  // El 11 es el día 1 desde el pago del 10; el 2 es el día 7 o 8 desde el 25 del mes anterior.
  assert.equal(conPago.quincena.find((d) => d.dia === 1).promedio_centavos, 1000);
  assert.ok(conPago.quincena.filter((d) => d.dia >= 7 && d.dia <= 8).reduce((a, d) => a + d.promedio_centavos, 0) === 3000);
  const sinPago = construirAnalisisGasto({ hoy: HOY, filas, tax: TAX, ingresos: [], cuerpoDeVariables: () => ({}) }).ritmo;
  assert.equal(sinPago.base, "calendario");
  assert.equal(sinPago.quincena.find((d) => d.dia === 1).promedio_centavos, 3000, "el 2 es el segundo día de la quincena");
  // La semana suma lo mismo, salvo el redondeo al centavo de cada día.
  assert.ok(Math.abs(sinPago.semana.reduce((a, d) => a + d.promedio_centavos, 0) - 4000) <= 7);
});

// ── EXPLORAR (D-GASTO 2026-11-11): periodo, filtros, tendencia, calor y hábitos ─────────────────

test("vocabularios de explorar: los del contrato son los MISMOS del modelo", () => {
  assert.deepEqual([...TIPOS_DE_PERIODO_APP], [...TIPOS_DE_PERIODO]);
  assert.deepEqual([...CLASES_DE_HABITO_APP], [...CLASES_DE_HABITO]);
  assert.deepEqual([...GRAFICAS_DE_HABITO_APP], [...new Set(Object.values(GRAFICA_DE_HABITO))]);
});

const filasExplorar = () => {
  const filas = [];
  for (const m of ["2026-06", "2026-07", "2026-08", "2026-09"]) {
    filas.push(fila(`${m}-05`, "RESTAURANTESINT", 100000, "gasto.restaurantes", { institucion: "alfa" }));
    filas.push(fila(`${m}-16`, "DESPENSASINT", 50000, "gasto.despensa", { institucion: "beta" }));
    filas.push(fila(`${m}-02`, "0001 0002", 10000, "sin-categoria", { institucion: "beta" }));
  }
  return filas;
};

test("semanas: LUN–DOM sobre el rango de las filas; el periodo se normaliza y es fail-closed", () => {
  const gasto = filasExplorar();
  const semanas = semanasDelGasto(gasto);
  assert.ok(semanas.length >= 15, "cuatro meses son muchas semanas");
  assert.equal(semanas[0].fin - semanas[0].ini, 6);
  assert.equal(new Date(semanas[0].ini * 86400000).getUTCDay(), 1, "la semana empieza en lunes");
  const meses = ["2026-06", "2026-07", "2026-08", "2026-09"];
  assert.deepEqual(normalizarPeriodo({}, { meses, semanas, mesHoy: "2026-10" }), { tipo: "mes", mes: "2026-10" }, "sin pedido: el mes calendario aunque esté vacío");
  assert.deepEqual(normalizarPeriodo({ tipo: "rango", desde: "2026-09", hasta: "2026-07" }, { meses, semanas, mesHoy: "2026-10" }), { tipo: "rango", desde: "2026-07", hasta: "2026-09" }, "un rango invertido se ordena");
  assert.deepEqual(normalizarPeriodo({ tipo: "nones", mes: "no-es-mes" }, { meses, semanas, mesHoy: "2026-10" }), { tipo: "mes", mes: "2026-10" }, "tipo y mes sin forma caen al default");
  const s = normalizarPeriodo({ tipo: "semana", semana: "1900-01-01" }, { meses, semanas, mesHoy: "2026-10" });
  assert.equal(s.semana, semanas.at(-1).id, "una semana desconocida cae a la última");
});

test("filas del periodo y filtros: mes, semana, rango, banco y categoría", () => {
  const gasto = filasExplorar();
  const semanas = semanasDelGasto(gasto);
  assert.equal(filasDelPeriodo(gasto, { tipo: "mes", mes: "2026-08" }, semanas).length, 3);
  assert.equal(filasDelPeriodo(gasto, { tipo: "rango", desde: "2026-07", hasta: "2026-08" }, semanas).length, 6);
  const s = semanas.find((x) => x.ini <= semanas[0].ini && semanas[0].ini <= x.fin);
  assert.equal(filasDelPeriodo(gasto, { tipo: "semana", semana: semanas.at(-1).id }, semanas).length, 1, "la última semana toca sólo el 16 de septiembre");
  assert.equal(filtrarGasto(gasto, { institucion: "alfa" }).length, 4);
  assert.equal(filtrarGasto(gasto, { categoria: "gasto.despensa" }).length, 4);
  assert.equal(filtrarGasto(gasto, { institucion: "no-existe" }).length, 0);
});

test("explorar: resumen, categorías ordenadas sin semáforo, bancos, calor y tendencia con hueco null", () => {
  const gasto = filasExplorar();
  const porMes = { "2026-06": { n: 3 }, "2026-07": { n: 3 }, "2026-08": { n: 3 }, "2026-09": { n: 3 } };
  const x = explorarGasto({ hoy: HOY, gasto, porMes, tax: TAX, ingresos: [], entrada: { tipo: "mes", mes: "2026-09" }, conComercio: true });
  assert.equal(x.resumen.total_centavos, 160000);
  assert.equal(x.resumen.promedio_centavos, 160000, "los cuatro meses pesan lo mismo: el promedio es ese");
  assert.equal(x.media_mensual_centavos, 160000, "la línea «tu media» usa el promedio mensual sin escala");
  assert.equal(x.resumen.direccion, "igual");
  assert.deepEqual(x.categorias.map((c) => c.categoria), ["gasto.restaurantes", "gasto.despensa", "sin-categoria"]);
  for (const c of x.categorias) { assert.ok(!("semaforo" in c) && !("pastilla" in c)); assert.ok(["arriba", "abajo", "igual"].includes(c.direccion)); }
  assert.deepEqual(x.bancos.map((b) => [b.institucion, b.total_centavos]), [["alfa", 100000], ["beta", 60000]]);
  assert.equal(x.bancos[0].principales[0].categoria, "gasto.restaurantes");
  // El calor: 7×5, promedios enteros o null; aquí toca sólo la semana 1 del mes.
  assert.equal(x.calor.celdas.length, 7);
  assert.ok(x.calor.celdas.every((f) => f.length === 5));
  assert.equal(x.calor.celdas[0][4], null, "lunes de la semana 5 no existe en sep 2026: hueco, jamás un cero inventado");
  // La tendencia: 4 puntos (los meses con datos), sin null porque todos tienen filas.
  assert.deepEqual(x.tendencia.puntos.map((p) => p.id), ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10"]);
  const rest = x.tendencia.series.find((s) => s.categoria === "gasto.restaurantes");
  assert.deepEqual(rest.datos, [100000, 100000, 100000, 100000, null]);
  // Un mes sin filas quiebra la serie en null (hueco), no en cero.
  const porMesHueco = { ...porMes, "2026-05": { n: 0 } };
  const x2 = explorarGasto({ hoy: HOY, gasto, porMes: porMesHueco, tax: TAX, ingresos: [], entrada: {}, conComercio: false });
  assert.equal(x2.tendencia.puntos[0].id, "2026-05");
  assert.equal(x2.tendencia.series[0].datos[0], null, "un mes sin datos es hueco, jamás cero");
});

test("la matriz: categoría × semana del mes (o × mes del rango); hueco ⊘, cero honesto, semana ⇒ null", () => {
  const gasto = filasExplorar();
  const porMes = { "2026-06": { n: 3 }, "2026-07": { n: 3 }, "2026-08": { n: 3 }, "2026-09": { n: 3 } };
  // Los dos bancos del fixture observados de corrido: sin intervalos, sólo los días con fila
  // «observan» y casi todo sería hueco (la ausencia de movimiento no prueba un cero).
  const observacion = { intervalos: [
    { institucion: "alfa", desde: "2026-06-01", hasta: "2026-10-06" },
    { institucion: "beta", desde: "2026-06-01", hasta: "2026-10-06" },
  ] };
  const mes = explorarGasto({ hoy: HOY, gasto, porMes, tax: TAX, ingresos: [], entrada: { tipo: "mes", mes: "2026-09" }, conComercio: false, observacion });
  const m = mes.matriz;
  assert.equal(m.unidad, "semana");
  // Septiembre 2026 toca cinco semanas LUN–DOM; dentro del mes, todas observadas de corrido.
  assert.deepEqual(m.columnas.map((c) => c.id), ["2026-08-31", "2026-09-07", "2026-09-14", "2026-09-21", "2026-09-28"]);
  assert.ok(m.columnas.every((c) => c.visto && !c.parcial));
  assert.deepEqual(m.filas.map((f) => [f.categoria, f.total_centavos]), [
    ["gasto.restaurantes", 100000], ["gasto.despensa", 50000], ["sin-categoria", 10000],
  ]);
  const rest = m.filas.find((f) => f.categoria === "gasto.restaurantes");
  assert.deepEqual(rest.celdas, [100000, 0, 0, 0, 0], "una semana vista sin gasto de la categoría es 0 honesto");
  const desp = m.filas.find((f) => f.categoria === "gasto.despensa");
  assert.equal(desp.celdas[2], 50000, "el 16 de sep cae en la semana del 14 al 20");
  assert.deepEqual(m.totales, [110000, 0, 50000, 0, 0]);
  // Rango: las columnas son los meses.
  const rango = explorarGasto({ hoy: HOY, gasto, porMes, tax: TAX, ingresos: [], entrada: { tipo: "rango", desde: "2026-07", hasta: "2026-09" }, conComercio: false, observacion });
  assert.equal(rango.matriz.unidad, "mes");
  assert.deepEqual(rango.matriz.columnas.map((c) => c.id), ["2026-07", "2026-08", "2026-09"]);
  assert.deepEqual(rango.matriz.filas.find((f) => f.categoria === "gasto.restaurantes").celdas, [100000, 100000, 100000]);
  // Un mes del rango SIN observación: su columna entera es hueco (null), jamás un cero.
  const conHueco = explorarGasto({ hoy: HOY, gasto, porMes, tax: TAX, ingresos: [], entrada: { tipo: "rango", desde: "2026-09", hasta: "2026-11" }, conComercio: false, observacion });
  const nov = conHueco.matriz.columnas.find((c) => c.id === "2026-11");
  assert.equal(nov.visto, false);
  const idx = conHueco.matriz.columnas.indexOf(nov);
  assert.ok(conHueco.matriz.filas.every((f) => f.celdas[idx] === null), "noviembre sin observar: celda null, no cero");
  assert.equal(conHueco.matriz.totales[idx], null);
  // Periodo «semana»: un solo subperiodo no es matriz.
  const semana = explorarGasto({ hoy: HOY, gasto, porMes, tax: TAX, ingresos: [], entrada: { tipo: "semana" }, conComercio: false, observacion });
  assert.equal(semana.matriz, null);
  // El acotado: con más de FILAS_DE_MATRIZ categorías, las de abajo se agrupan en «todo lo demás».
  // Doce categorías REALES de la taxonomía, una fila cada una:
  const reales = TAX.categorias.filter((c) => c.id.startsWith("gasto.")).slice(0, 12);
  const doce = reales.map((c, i) => fila("2026-09-05", `C${i} SINT`, 1000 * (i + 1), c.id));
  const acotada = explorarGasto({ hoy: HOY, gasto: [...gasto, ...doce], porMes, tax: TAX, ingresos: [], entrada: { tipo: "mes", mes: "2026-09" }, conComercio: false, observacion });
  const demas = acotada.matriz.filas.at(-1);
  const nCat = new Set([...gasto, ...doce].map((f) => f.categoria)).size;
  assert.ok(nCat > 10, "el fixture desborda el acotado");
  assert.equal(acotada.matriz.filas.length, 11, "10 visibles + «todo lo demás»");
  assert.equal(demas.categoria, null);
  assert.equal(demas.n, nCat - 10);
});

test("explorar semana: la tendencia pasa a semanas y el detalle con comercio es sólo con conComercio", () => {
  const gasto = filasExplorar();
  const porMes = Object.fromEntries(["2026-06", "2026-07", "2026-08", "2026-09"].map((m) => [m, { n: 3 }]));
  const x = explorarGasto({ hoy: HOY, gasto, porMes, tax: TAX, ingresos: [], entrada: { tipo: "semana" }, conComercio: false });
  assert.equal(x.tendencia.unidad, "semana");
  assert.equal(x.tendencia.puntos.length, 12, "las últimas doce semanas");
  assert.equal(x.detalle, null, "sin conComercio no hay comercios (el teléfono, recibo 0328)");
  const mac = explorarGasto({ hoy: HOY, gasto, porMes, tax: TAX, ingresos: [], entrada: { mes: "2026-09", categoria: "gasto.restaurantes" }, conComercio: true });
  assert.equal(mac.detalle.categoria, "gasto.restaurantes");
  assert.deepEqual(mac.detalle.comercios.map((c) => c.comercio), ["restaurantesint"]);
  assert.equal(mac.detalle.movimientos.length, 1, "el mes elegido tiene un cargo de restaurantes");
});

test("hábitos: cada regla dispara cuando sus datos lo sostienen y calla cuando no", () => {
  // Día caro contra día barato, aislado: todos los viernes caros, todos los martes baratos.
  const filasDia = [];
  for (const m of ["2026-06", "2026-07", "2026-08", "2026-09"]) {
    for (let d = 1; d <= 28; d++) {
      const fecha = `${m}-${String(d).padStart(2, "0")}`;
      const dow = new Date(fecha + "T00:00:00Z").getUTCDay();
      if (dow === 5) filasDia.push(fila(fecha, "VIERNESSINT", 400000, "gasto.restaurantes"));
      else if (dow === 2) filasDia.push(fila(fecha, "MARTESSINT", 10000, "gasto.compras"));
      else filasDia.push(fila(fecha, "BASESINT", 15000, "gasto.compras"));
    }
  }
  const porMesDia = Object.fromEntries(["2026-06", "2026-07", "2026-08", "2026-09"].map((m) => [m, { n: 1 }]));
  const hsDia = habitosDelGasto({ gasto: filasDia, porMes: porMesDia, tax: TAX, hoy: HOY, ingresos: [], conComercio: true });
  const diaCaro = hsDia.find((h) => h.clase === "dia-caro");
  assert.equal(diaCaro.dia_mas, 4, "el viernes (0=lunes) es el día caro");
  assert.equal(diaCaro.dia_menos, 1, "el martes, el barato");
  assert.ok(diaCaro.veces_x100 >= UMBRAL_DIA_CARO_X100);

  // Tendencia, disparo tras el pago y concentración: tres meses completos al alza en compras y
  // gasto fuerte los días 15-16 de cada mes (te pagan el 15 y el 30).
  const filas = [];
  for (const m of ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10"]) {
    filas.push(fila(`${m}-15`, "QUINCENASINT", 80000, "gasto.compras"), fila(`${m}-16`, "QUINCENASINT2", 80000, "gasto.compras"));
    for (let d = 1; d <= 28; d++) {
      const fecha = `${m}-${String(d).padStart(2, "0")}`;
      if (new Date(fecha + "T00:00:00Z").getUTCDay() === 5) filas.push(fila(fecha, "VIERNESSINT", 400000, "gasto.restaurantes"));
    }
  }
  filas.push(fila("2026-08-10", "ALZASINT", 100000, "gasto.compras"), fila("2026-09-10", "ALZASINT", 200000, "gasto.compras"), fila("2026-10-10", "ALZASINT", 300000, "gasto.compras"));
  const porMes = Object.fromEntries(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10"].map((m) => [m, { n: filas.filter((x) => x.fecha.startsWith(m)).length }]));
  const ingresos = [{ periodicidad_pago: "quincenal", dia_pago: 15, dia_pago_2: 30 }];
  const hs = habitosDelGasto({ gasto: filas, porMes, tax: TAX, hoy: "2026-11-06", ingresos, conComercio: true, observado: f => f < "2026-11", completo: m => m < "2026-11" });
  const porClase = Object.fromEntries(hs.map((h) => [h.clase, h]));
  assert.equal(porClase["tendencia-tres-meses"].categoria, "gasto.compras");
  assert.deepEqual(porClase["tendencia-tres-meses"].valores_centavos, [260000, 360000, 460000]);
  assert.ok(porClase["disparo-tras-pago"].pct >= UMBRAL_DISPARO_PCT);
  assert.equal(porClase["disparo-tras-pago"].dias_de_pago.join(","), "15,30");
  assert.equal(porClase["concentracion-comercio"].categoria, "gasto.restaurantes");
  assert.equal(porClase["concentracion-comercio"].comercio, "viernessint");
  assert.equal(porClase["concentracion-comercio"].pct, 100);
  // Sin el pago declarado, el disparo calla (no hay vara que lo mida).
  const sinPago = habitosDelGasto({ gasto: filas, porMes, tax: TAX, hoy: HOY, ingresos: [], conComercio: false });
  assert.ok(!sinPago.some((h) => h.clase === "disparo-tras-pago"));
  assert.ok(!sinPago.some((h) => h.clase === "concentracion-comercio"), "sin conComercio no hay comercio (el teléfono)");
  // Pocos meses: ningún hábito habla (menos de tres meses es ruido, no patrón).
  const corto = habitosDelGasto({ gasto: filas, porMes: { "2026-09": { n: 10 } }, tax: TAX, hoy: HOY, ingresos, conComercio: true });
  assert.deepEqual(corto, []);
});

test("el armado incluye explorar (versión 2) y, sin taxonomía, también dice su motivo", () => {
  const g = construirAnalisisGasto({ hoy: HOY, filas: filasExplorar(), tax: TAX, cuerpoDeVariables: () => ({}) });
  assert.equal(g.version, 2);
  assert.equal(g.explorar.ok, true);
  const sin = construirAnalisisGasto({ hoy: HOY, filas: [fila("2026-09-01", "X", 100)], tax: null, cuerpoDeVariables: () => ({}) });
  assert.equal(sin.explorar.ok, false);
  assert.ok(GLOSAS_DE_GASTO[sin.explorar.motivo]);
});

test("vida vs deuda: el servicio de deuda es pago a tarjeta + mensualidades MSI + comisiones; el resto es consumo; las mecánicas no entran", () => {
  const gastoFiltrado = [
    fila("2026-09-01", "SUPER SINT", 50000, "gasto.despensa"),
    fila("2026-09-02", "PAGO TARJETA", 80000, "mecanica.pago-deuda"),
    fila("2026-09-03", "MSI PARCIALIDAD", 10000, "gasto.msi-parcialidad"),
    fila("2026-09-04", "COMISION", 2000, "gasto.comisiones"),
    fila("2026-09-05", "MSI PAGO", 9000, "mecanica.pago-msi"),
    fila("2026-09-06", "TRASPASO", 7000, "mecanica.traspaso-propio"),
    fila("2026-09-07", "DIFERIMIENTO", 6000, "mecanica.msi-diferimiento"),
    fila("2026-09-08", "ABONO RECIBIDO", 30000, "gasto.despensa", { monto_centavos: 30000 }),
  ];
  const vd = vidaYDeuda({ gastoFiltrado });
  assert.deepEqual(vd, { consumo_centavos: 60000, deuda_centavos: 80000 + 2000 + 9000, n_consumo: 2, n_deuda: 3 });
  // Vacío: ceros observados, no un hueco (el bloque calla si no hay nada que dividir).
  assert.deepEqual(vidaYDeuda({ gastoFiltrado: [] }), { consumo_centavos: 0, deuda_centavos: 0, n_consumo: 0, n_deuda: 0 });
});

test("alertas de tendencia: sube MES A MES los últimos tres meses completos; mecánicas, comisiones y sin categoría quedan fuera", () => {
  const sube = (mes, centavos, categoria = "gasto.restaurantes") => fila(`${mes}-05`, "X SINT", centavos, categoria);
  const deVentana = [
    sube("2026-06", 10000), sube("2026-07", 20000), sube("2026-08", 30000), sube("2026-09", 40000),
    fila("2026-06-05", "COMISION", 5000, "gasto.comisiones"), fila("2026-07-05", "COMISION", 6000, "gasto.comisiones"), fila("2026-08-05", "COMISION", 7000, "gasto.comisiones"), fila("2026-09-05", "COMISION", 8000, "gasto.comisiones"),
    fila("2026-06-05", "SIN CAT", 9000, "sin-categoria"), fila("2026-07-05", "SIN CAT", 10000, "sin-categoria"), fila("2026-08-05", "SIN CAT", 11000, "sin-categoria"), fila("2026-09-05", "SIN CAT", 12000, "sin-categoria"),
    fila("2026-06-05", "PAGO", 50000, "mecanica.pago-deuda"), fila("2026-07-05", "PAGO", 60000, "mecanica.pago-deuda"), fila("2026-08-05", "PAGO", 70000, "mecanica.pago-deuda"), fila("2026-09-05", "PAGO", 80000, "mecanica.pago-deuda"),
    // Otro que sube sólo dos meses: no alerta.
    fila("2026-06-05", "Y", 10000, "gasto.despensa"), fila("2026-07-05", "Y", 20000, "gasto.despensa"), fila("2026-08-05", "Y", 10000, "gasto.despensa"), fila("2026-09-05", "Y", 10000, "gasto.despensa"),
  ];
  const alertas = alertasDelGasto({ deVentana, ventana: ["2026-06", "2026-07", "2026-08", "2026-09"], tax: TAX });
  assert.deepEqual(alertas.map((a) => [a.categoria, a.meses_alza]), [["gasto.restaurantes", 3]]);
  assert.equal(alertas[0].desde_centavos, 10000);
  assert.equal(alertas[0].ahora_centavos, 40000);
  // Ventana corta: sin juicio posible.
  assert.deepEqual(alertasDelGasto({ deVentana, ventana: ["2026-08", "2026-09"], tax: TAX }), []);
});

test("explorar trae la división del periodo y las alertas (las dos siempre presentes)", () => {
  const x = explorarGasto({ hoy: HOY, gasto: filasExplorar(), porMes: { "2026-06": { n: 3 }, "2026-07": { n: 3 }, "2026-08": { n: 3 }, "2026-09": { n: 3 } }, tax: TAX, ingresos: [], entrada: { tipo: "mes", mes: "2026-09" }, conComercio: false });
  assert.ok(Number.isInteger(x.vida_deuda.consumo_centavos) && Number.isInteger(x.vida_deuda.deuda_centavos));
  assert.ok(Array.isArray(x.alertas));
  for (const a of x.alertas) { assert.ok(a.meses_alza >= 1); assert.ok(a.ahora_centavos > a.desde_centavos); }
});

test("la proyección «a este ritmo»: sólo el mes en curso a medias, con su base de días; calla donde no hay datos", () => {
  const base = { hoy: "2026-10-06", periodo: { tipo: "mes", mes: "2026-10" }, parcial: true, total_centavos: 100000, n: 4 };
  const p = proyeccionAEsteRitmo(base);
  assert.deepEqual(p, { proyectado_centavos: Math.round((100000 / 6) * 31), transcurridos: 6, dias_mes: 31 });
  // Mes pasado: ya cerró (aunque esté a medias: es ingesta pendiente, no futuro).
  assert.equal(proyeccionAEsteRitmo({ ...base, periodo: { tipo: "mes", mes: "2026-09" } }), null);
  // Periodo completo: no hay nada que proyectar.
  assert.equal(proyeccionAEsteRitmo({ ...base, parcial: false }), null);
  // Semana y rango: la proyección es cosa de meses.
  assert.equal(proyeccionAEsteRitmo({ ...base, periodo: { tipo: "semana", semana: "2026-10-05" } }), null);
  assert.equal(proyeccionAEsteRitmo({ ...base, periodo: { tipo: "rango", desde: "2026-10", hasta: "2026-11" } }), null);
  // Días 1–2: ruido de un día raro, se calla.
  assert.equal(proyeccionAEsteRitmo({ ...base, hoy: "2026-10-01" }), null);
  assert.equal(proyeccionAEsteRitmo({ ...base, hoy: "2026-10-02" }), null);
  // Sin gasto observado: un cero no proyecta nada.
  assert.equal(proyeccionAEsteRitmo({ ...base, total_centavos: 0, n: 0 }), null);
  // Febrero: respeta los días del mes.
  const feb = proyeccionAEsteRitmo({ hoy: "2026-02-10", periodo: { tipo: "mes", mes: "2026-02" }, parcial: true, total_centavos: 100000, n: 2 });
  assert.equal(feb.dias_mes, 28);
  // En explorar, el resumen la trae para el mes en curso y la calla para uno pasado.
  const porMes = { "2026-06": { n: 3 }, "2026-07": { n: 3 }, "2026-08": { n: 3 }, "2026-09": { n: 3 }, "2026-10": { n: 1 } };
  const curso = explorarGasto({ hoy: "2026-10-06", gasto: [...filasExplorar(), fila("2026-10-03", "HOYSINT", 50000)], porMes, tax: TAX, ingresos: [], entrada: {}, conComercio: false });
  assert.equal(curso.resumen.proyeccion.proyectado_centavos, Math.round((50000 / 6) * 31));
  assert.equal(curso.resumen.proyeccion.transcurridos, 6);
  const pasado = explorarGasto({ hoy: "2026-10-06", gasto: filasExplorar(), porMes, tax: TAX, ingresos: [], entrada: { tipo: "mes", mes: "2026-09" }, conComercio: false });
  assert.equal(pasado.resumen.proyeccion, null, "un mes pasado no se proyecta: ya cerró");
});
