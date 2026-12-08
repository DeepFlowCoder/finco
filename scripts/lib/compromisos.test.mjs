// Tests de compromisos — las tres fuentes en un solo calendario.
// Fixtures 100% SINTÉTICAS. Lo que defienden, por orden de daño si se rompe:
//   1. Que un compromiso SIN horizonte no desaparezca del total (el titular creería que le sobra mes).
//   2. Que un horizonte no se invente cuando no está declarado.
//   3. Que el plazo de un préstamo se descuente por el tiempo transcurrido.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sumarMeses, mesesEntrePeriodos, pagoMensualPrestamo, normalizarCompromisos, escalones,
  etiquetasComprometidasEnVida, avisoAntiDobleConteo, desgloseDelMes, totalDelMes,
} from "./compromisos.mjs";

const promo = (mensual, restantes) => ({ mensualidad_centavos: mensual, restantes });

test("sumarMeses y mesesEntrePeriodos cruzan el año", () => {
  assert.equal(sumarMeses("2026-11", 3), "2027-02");
  assert.equal(sumarMeses("2026-07", 0), "2026-07");
  assert.equal(mesesEntrePeriodos("2026-07", "2028-01"), 18);
  assert.equal(mesesEntrePeriodos("2026-07", "2026-07"), 0);
  assert.equal(mesesEntrePeriodos("2026-07", "2026-01"), -6);
});

test("el pago del préstamo es un MODELO, y se declara cuál", () => {
  const conTasa = pagoMensualPrestamo({ saldo_centavos: 1_200_00, tasa_anual_pct: "16.5", meses: 12 });
  assert.equal(conTasa.ok, true);
  assert.equal(conTasa.modelo, "frances");
  assert.ok(conTasa.centavos > Math.round(1_200_00 / 12), "con interés la cuota es mayor que el simple reparto");

  const sinTasa = pagoMensualPrestamo({ saldo_centavos: 1_200_00, tasa_anual_pct: null, meses: 12 });
  assert.equal(sinTasa.modelo, "lineal-sin-tasa");
  assert.equal(sinTasa.centavos, 10_000);

  assert.equal(pagoMensualPrestamo({ saldo_centavos: 0, meses: 12 }).ok, false);
  assert.equal(pagoMensualPrestamo({ saldo_centavos: 100, meses: 0 }).ok, false);
});

// ─── la regla central: sin horizonte NO se descarta ni se inventa ────────────

test("un gasto fijo sin evento entra al PISO, no al olvido", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "terreno", monto_centavos: 5_000_00 }],
    eventos: [], periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.deepEqual(r.compromisos, [], "sin deadline no tiene horizonte");
  assert.equal(r.sinHorizonte.length, 1);
  assert.equal(r.sinHorizonte[0].motivo, "sin-evento-con-deadline");
  assert.equal(r.sinHorizonte[0].mensual_centavos, 5_000_00, "pero el monto SÍ se conoce y tiene que contar");

  const e = escalones({ ...r, compromisos: [{ origen: "msi", etiqueta: "x", mensual_centavos: 100_00, restantes: 2, partes: [{ mensual_centavos: 100_00, restantes: 2 }] }] });
  assert.equal(e.piso_centavos, 5_000_00);
  assert.equal(e.tramos[0].centavos, 5_100_00, "el piso se suma a todos los meses");
  assert.equal(e.incompleto, true, "y el calendario se declara incompleto");
});

test("SABOTAJE — si el piso se cayera, el compromiso mensual quedaría subestimado", () => {
  // Ésta es la falla peligrosa: menos compromiso del real ⇒ el titular cree que le sobra mes.
  const sinPiso = escalones({
    compromisos: [{ origen: "msi", etiqueta: "x", mensual_centavos: 100_00, restantes: 1, partes: [{ mensual_centavos: 100_00, restantes: 1 }] }],
    sinHorizonte: [], periodo: "2026-07",
  });
  assert.equal(sinPiso.tramos[0].centavos, 100_00);
  assert.equal(sinPiso.incompleto, false, "sin nada pendiente, el calendario SÍ está completo");
});

test("un evento con deadline ya pasado no produce un horizonte negativo", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "terreno", monto_centavos: 100_00 }],
    eventos: [{ etiqueta: "terreno", deadline: "2026-01" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.deepEqual(r.compromisos, []);
  assert.equal(r.sinHorizonte[0].motivo, "deadline-ya-pasado");
});

test("el evento se cruza con el gasto fijo por ETIQUETA, y sólo por etiqueta", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "terreno", monto_centavos: 100_00 }],
    eventos: [{ etiqueta: "boda", deadline: "2027-05" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.equal(r.compromisos.length, 0, "el deadline de la boda no es el del terreno");
  assert.equal(r.sinHorizonte[0].motivo, "sin-evento-con-deadline");
});

test("identidad: el cruce evento↔gasto fijo NO distingue mayúsculas (regresión Terreno/terreno)", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "terreno", monto_centavos: 100_00 }],
    eventos: [{ etiqueta: "Terreno", deadline: "2027-05" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.equal(r.compromisos.length, 1, `compromisos: ${JSON.stringify(r.compromisos)}`);
  assert.equal(r.compromisos[0].etiqueta, "terreno");
  assert.equal(r.sinHorizonte.length, 0, `sinHorizonte: ${JSON.stringify(r.sinHorizonte)}`);
});

test("identidad: DOS eventos que normalizan a la MISMA etiqueta NO se eligen a ojo — se declara evento-duplicado", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "terreno", monto_centavos: 100_00 }],
    eventos: [
      { etiqueta: "Terreno", deadline: "2030-01" },
      { etiqueta: "terreno", deadline: "2035-06" },
    ],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.equal(r.compromisos.length, 0, "no se compromete con un deadline adivinado");
  assert.equal(r.sinHorizonte[0].motivo, "evento-duplicado");
});

// ─── el préstamo: el plazo restante DECRECE ──────────────────────────────────

test("el plazo del préstamo se descuenta por el tiempo desde que se verificó", () => {
  const v = new Map([["prestamo|Iconn|plazo", "2026-02-10"]]);
  const r = normalizarCompromisos({
    prestamos: [{ etiqueta: "Iconn", monto_centavos: 100_000_00, plazo: 36, tasa: "16.5" }],
    verificadoEn: v, periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.equal(r.compromisos.length, 1);
  assert.equal(r.compromisos[0].restantes, 30, "36 verificados en febrero son 30 en agosto");
  assert.equal(r.compromisos[0].horizonte, "derivado");
});

test("SABOTAJE — sin fecha de verificación NO hay horizonte, y no se usa el valor crudo", () => {
  // Usar 36 tal cual sería dibujar un horizonte anclado en una fecha que nadie declaró.
  const r = normalizarCompromisos({
    prestamos: [{ etiqueta: "Iconn", monto_centavos: 100_000_00, plazo: 36, tasa: "16.5" }],
    verificadoEn: new Map(), periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.deepEqual(r.compromisos, []);
  assert.equal(r.sinHorizonte[0].motivo, "sin-ancla");
  assert.ok(Number.isInteger(r.sinHorizonte[0].mensual_centavos), "el monto mensual sí se conoce: va al piso");
});

test("un plazo DECLARADO de memoria no se presenta como uno sacado del contrato", () => {
  // `declarado` ancla igual (hay fecha), pero el horizonte que sale de ahí es un recuerdo.
  // Si el calendario lo pintara igual que el resto, dibujarlo lo convertiría en un hecho.
  const base = { etiqueta: "Iconn", monto_centavos: 100_000_00, plazo: 36, tasa: "16.5" };
  const conContrato = normalizarCompromisos({
    prestamos: [base], periodo: "2026-07", hoy: "2026-08-10",
    verificadoEn: new Map([["prestamo|Iconn|plazo", { fecha: "2026-02-10", fuente: "contrato" }]]),
  });
  assert.equal(conContrato.compromisos[0].horizonte, "derivado");

  const deMemoria = normalizarCompromisos({
    prestamos: [base], periodo: "2026-07", hoy: "2026-08-10",
    verificadoEn: new Map([["prestamo|Iconn|plazo", { fecha: "2026-02-10", fuente: "declarado" }]]),
  });
  assert.equal(deMemoria.compromisos[0].horizonte, "derivado-de-declarado");
  assert.equal(deMemoria.compromisos[0].restantes, 30, "el descuento del tiempo es el mismo");
});

test("un plazo agotado por el paso del tiempo se reporta, no se dibuja", () => {
  const v = new Map([["prestamo|Iconn|plazo", "2020-01-10"]]);
  const r = normalizarCompromisos({
    prestamos: [{ etiqueta: "Iconn", monto_centavos: 100_000_00, plazo: 36, tasa: "16.5" }],
    verificadoEn: v, periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.equal(r.compromisos.length, 0);
  assert.equal(r.sinHorizonte[0].motivo, "agotado", "o terminó, o el registro quedó viejo: las dos piden mirar");
});

// ─── el escalonado ───────────────────────────────────────────────────────────

test("los meses con el mismo total se colapsan en un tramo", () => {
  const r = normalizarCompromisos({
    msi: [promo(100_00, 1), promo(50_00, 1)],
    gastosFijos: [{ etiqueta: "terreno", monto_centavos: 200_00 }],
    eventos: [{ etiqueta: "terreno", deadline: "2026-10" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  const e = escalones(r);
  assert.equal(e.incompleto, false, "las dos fuentes tienen horizonte");
  // ago: MSI(150) + terreno(200) = 350 · sep y oct: sólo terreno = 200
  assert.deepEqual(e.tramos.map((t) => [t.desde, t.hasta, t.centavos]), [
    ["2026-08", "2026-08", 350_00],
    ["2026-09", "2026-10", 200_00],
  ]);
  assert.equal(e.ultimo_mes, "2026-10");
  assert.equal(e.horizonte_meses, 3);
});

test("cada promo MSI se apaga en SU mes, no todas juntas", () => {
  const r = normalizarCompromisos({ msi: [promo(100_00, 1), promo(50_00, 3)], periodo: "2026-07", hoy: "2026-08-10" });
  const e = escalones(r);
  assert.deepEqual(e.tramos.map((t) => [t.desde, t.hasta, t.centavos]), [
    ["2026-08", "2026-08", 150_00],
    ["2026-09", "2026-10", 50_00],
  ]);
});

test("una promo ya terminada no aporta a ningún mes", () => {
  const r = normalizarCompromisos({ msi: [promo(100_00, 0)], periodo: "2026-07", hoy: "2026-08-10" });
  assert.deepEqual(r.compromisos, []);
  assert.deepEqual(escalones(r).tramos, []);
});

test("PERMANENTE no es lo mismo que DESCONOCIDO", () => {
  // La renta no tiene fin, y eso es el dato, no un dato faltante. Si contara como hueco, el
  // aviso de "incompleto" quedaría prendido para siempre y dejaría de leerse.
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "renta", monto_centavos: 900_00 }, { etiqueta: "otro", monto_centavos: 100_00 }],
    eventos: [{ etiqueta: "renta", deadline: "indefinido" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.equal(r.permanentes.length, 1);
  assert.equal(r.permanentes[0].etiqueta, "renta");
  assert.equal(r.sinHorizonte.length, 1, "el otro sí es un hueco de verdad");

  const e = escalones(r);
  assert.equal(e.piso_permanente_centavos, 900_00);
  assert.equal(e.piso_desconocido_centavos, 100_00);
  assert.equal(e.piso_centavos, 1_000_00, "los dos se pagan todos los meses");
  assert.equal(e.incompleto, true, "por el desconocido, no por la renta");

  const soloRenta = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "renta", monto_centavos: 900_00 }],
    eventos: [{ etiqueta: "renta", deadline: "INDEFINIDO" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.equal(escalones(soloRenta).incompleto, false, "declarar que no termina SÍ completa el dato");
  assert.equal(escalones(soloRenta).piso_permanente_centavos, 900_00);
});

test("sin nada que fechar pero con piso, el calendario NO dice 'último mes'", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "terreno", monto_centavos: 200_00 }], eventos: [],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  const e = escalones(r);
  assert.deepEqual(e.tramos, []);
  assert.equal(e.ultimo_mes, null, "no hay una fecha en la que esto se apague, y no se inventa");
  assert.equal(e.piso_centavos, 200_00);
  assert.equal(e.incompleto, true);
});

// ─── BODA: pagos ÚNICOS en el escalonado (fixtures sintéticas) ───────────────

const bodaPago = (centavos, fecha, regla = "dias-antes") =>
  ({ proveedor: "X", restante_centavos: centavos, fecha_estimada: fecha, regla_fecha: regla, importado_en: "2026-08-10" });

test("boda: un pago único suma SÓLO en su mes — pico, no renta", () => {
  const r = normalizarCompromisos({
    bodaPagos: [bodaPago(50_000, "2026-09-15")],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.equal(r.unicos.length, 1);
  assert.deepEqual(r.unicos[0], { origen: "boda", periodo: "2026-09", centavos: 50_000, n: 1, atrasados: 0, sinParsear: 0 });
  const e = escalones(r);
  // mes 1 (2026-08): sin boda. mes 2 (2026-09): el pico.
  assert.equal(e.tramos.length, 2, "dos tramos: el mes vacío y el pico");
  assert.equal(e.tramos[0].centavos, 0, "2026-08 no carga el pago de septiembre");
  assert.equal(e.tramos[1].centavos, 50_000);
  assert.equal(e.tramos[1].unico.n, 1);
});

test("GUARD arrastre: un pago con fecha YA PASADA se arrastra al primer mes, MARCADO — no desaparece", () => {
  const r = normalizarCompromisos({
    bodaPagos: [bodaPago(30_000, "2026-07-23"), bodaPago(20_000, "2026-08-07")],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  // Ambos caen a 2026-08 (mes 1): el de julio por arrastre, el de agosto porque ahí cae.
  assert.equal(r.unicos.length, 1);
  assert.equal(r.unicos[0].periodo, "2026-08");
  assert.equal(r.unicos[0].centavos, 50_000, "el vencido NO desaparece del total");
  assert.equal(r.unicos[0].atrasados, 1, "y queda MARCADO como atrasado");
  const e = escalones(r);
  assert.equal(e.tramos[0].centavos, 50_000);
});

test("boda: el último pago único EXTIENDE el horizonte si cae después del último compromiso mensual", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "g", monto_centavos: 1_000 }],
    eventos: [{ etiqueta: "g", deadline: "2026-08" }],
    bodaPagos: [bodaPago(5_000, "2026-10-01")],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  const e = escalones(r);
  assert.equal(e.ultimo_mes, "2026-10", "lo último fechable es el pago de boda");
});

test("boda: un mes con pico NO se colapsa con un vecino aunque el total empate", () => {
  // parte mensual de 500 que vive sólo el mes 1 + único de 500 en el mes 2:
  // totales iguales (500 y 500) — sin el guard se fundirían en un tramo "plano".
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "g", monto_centavos: 500 }],
    eventos: [{ etiqueta: "g", deadline: "2026-08" }],
    bodaPagos: [bodaPago(500, "2026-09-15")],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  const e = escalones(r);
  assert.equal(e.tramos.length, 2, "el pico se ve como pico");
  assert.equal(e.tramos[0].centavos, e.tramos[1].centavos, "el fixture de verdad empata totales");
  assert.equal(e.tramos[1].unico.n, 1);
});

test("boda: un pago con restante 0 (ya pagado) NO compromete nada", () => {
  const r = normalizarCompromisos({
    bodaPagos: [bodaPago(0, "2026-09-15")],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  assert.equal(r.unicos.length, 0);
});

// ─── SPEC-DP§P4 — anti-doble-conteo de vida: las etiquetas salen del modelo ────

test("§P4: etiquetasComprometidasEnVida saca los permanentes del modelo, no de una lista fija", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "renta", monto_centavos: 1500 }, { etiqueta: "gimnasio", monto_centavos: 400 }],
    eventos: [{ etiqueta: "renta", deadline: "indefinido" }, { etiqueta: "gimnasio", deadline: "indefinido" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  const etq = etiquetasComprometidasEnVida(r);
  assert.deepEqual([...etq].sort(), ["gimnasio", "renta"], "los DOS permanentes aparecen");
});

test("§P4 SABOTAJE hardcodeo: un permanente NUEVO tiene que aparecer solo (una lista fija lo perdería)", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "colegiatura", monto_centavos: 3000 }],
    eventos: [{ etiqueta: "colegiatura", deadline: "indefinido" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  const etq = etiquetasComprometidasEnVida(r);
  assert.ok(etq.includes("colegiatura"), "un permanente sintético jamás visto aparece — prueba que se DERIVA, no se hardcodea");
});

test("§P4: avisoAntiDobleConteo lleva la leyenda fija + las etiquetas; sin permanentes no inventa alarma", () => {
  const lineas = avisoAntiDobleConteo(["renta", "gimnasio"]);
  assert.equal(lineas.length, 1);
  assert.ok(lineas[0].includes("vida NO debe incluir estos"));
  assert.ok(lineas[0].includes("renta") && lineas[0].includes("gimnasio"));
  assert.deepEqual(avisoAntiDobleConteo([]), [], "sin permanentes no hay riesgo declarable: sin línea");
});

// ─── SPEC-DP§P8 — desgloseDelMes: el comprometido por etiqueta, Σ == totalDelMes ───

test("§P8 desgloseDelMes: Σ del desglose por etiqueta == totalDelMes.centavos (mensual + piso + boda)", () => {
  const r = normalizarCompromisos({
    gastosFijos: [{ etiqueta: "renta", monto_centavos: 700 }, { etiqueta: "gimnasio", monto_centavos: 400 }, { etiqueta: "g", monto_centavos: 500 }],
    eventos: [{ etiqueta: "renta", deadline: "indefinido" }, { etiqueta: "gimnasio", deadline: "indefinido" }, { etiqueta: "g", deadline: "2026-09" }],
    bodaPagos: [{ proveedor: "X", restante_centavos: 9_000, fecha_estimada: "2026-08-15", regla_fecha: "dias-antes", importado_en: "2026-08-10" }],
    periodo: "2026-07", hoy: "2026-08-10",
  });
  for (const mes of ["2026-08", "2026-09", "2026-10"]) {
    const d = desgloseDelMes(r, mes);
    const total = totalDelMes(r, mes);
    const suma = d.reduce((a, f) => a + f.centavos, 0);
    assert.equal(suma, total.centavos, `desglose de ${mes} suma el total`);
  }
  const ago = desgloseDelMes(r, "2026-08");
  assert.ok(ago.some((f) => f.etiqueta === "renta"), "renta (permanente) aparece");
  assert.ok(ago.some((f) => /boda/.test(f.etiqueta)), "el pico de boda aparece con nombre");
  assert.equal(desgloseDelMes(r, "2026-07"), null, "el mes ancla devuelve null (como totalDelMes)");
});
