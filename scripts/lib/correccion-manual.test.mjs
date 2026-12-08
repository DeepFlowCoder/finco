// Tests del CARRIL MANUAL de ingesta (§manual). Fixtures SINTÉTICAS, cifras inventadas acá.
//   node --test scripts/lib/correccion-manual.test.mjs
//
// La barra de este archivo, como en correccion-fila.test.mjs, es VER NEGARSE al carril y ver
// CUADRAR el camino feliz de cada una de las CINCO causas. Y la pieza de privacidad: que el
// delta de glifos haga IMPOSIBLE reconstruir el token completo.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  planDeCorreccionManual, simularConjuntoManual, deltaDeGlifos, formatoMagnitud,
  MODOS_DE_FALLO, CAMPOS_ASERCION, DIRECCIONES, fechaCompatibleConPeriodo, glosaDeManual,
} from "./correccion-manual.mjs";

// Un bloque de totales sintético: cargos $3,500.00 · pagos $2,000.00 · anterior $10,000.00 ·
// cierre $8,500.00 (deuda: anterior − cargos + pagos).
const TOTALES = {
  verificable: true, cargos: 350000, pagos: 200000, saldo_anterior: 1000000, saldo_cierre: 850000,
};

// Tres filas; la primera tiene el importe MAL LEÍDO (−$2,308.00 en vez de −$2,300.00).
const FILAS_MAL_LEIDAS = [
  { ref: "p1:1", fecha: "2026-01-05", descripcion: "compra a", monto_centavos: -230800, moneda: "MXN", saldo_centavos: null },
  { ref: "p1:2", fecha: "2026-01-10", descripcion: "compra b", monto_centavos: -120000, moneda: "MXN", saldo_centavos: null },
  { ref: "p1:3", fecha: "2026-01-15", descripcion: "pago", monto_centavos: 200000, moneda: "MXN", saldo_centavos: null },
];

// Dos filas; falta el cargo de $2,300.00 entero.
const FILAS_SIN_LA_PRIMERA = FILAS_MAL_LEIDAS.slice(1);

test("fila-ausente — camino feliz: agrega el renglón que faltaba y el conjunto cuadra", () => {
  const plan = planDeCorreccionManual({
    correcciones: [{ modo: "fila-ausente", fecha: "2026-01-05", descripcion: "compra a", importe: "2300.00", direccion: "cargo" }],
    filas: FILAS_SIN_LA_PRIMERA, totales: TOTALES, periodo: "2026-01",
  });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(plan.filas.length, 3);
  const agregada = plan.filas.find((f) => f.ref === "m1");
  assert.ok(agregada, "la herramienta asigna una referencia manual estable, distinta de las OCR");
  assert.equal(agregada.monto_centavos, -230000, "cargo ⇒ monto negativo");
  assert.deepEqual(plan.hechos[0].campos_provistos, { fecha: true, descripcion: true, importe: true });
  const sim = simularConjuntoManual({ filas: plan.filas, totales: plan.totales });
  assert.equal(sim.ok, true, JSON.stringify(sim));
});

test("importe-mal-leido — camino feliz: corrige el token, hereda la dirección, y cuadra", () => {
  const plan = planDeCorreccionManual({
    correcciones: [{ modo: "importe-mal-leido", ref: "p1:1", importe: "2300.00" }],
    filas: FILAS_MAL_LEIDAS, totales: TOTALES, periodo: "2026-01",
  });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const corregida = plan.filas.find((f) => f.ref === "p1:1");
  assert.equal(corregida.monto_centavos, -230000, "la dirección se HEREDA de la fila (cargo)");
  assert.equal(plan.hechos[0].direccion, "cargo");
  assert.equal(plan.hechos[0].n_cambios_glifo, 1);
  assert.deepEqual(plan.hechos[0].delta_glifos, [{ tipo: "sustitucion", de: "8", a: "0" }]);
  const sim = simularConjuntoManual({ filas: plan.filas, totales: plan.totales });
  assert.equal(sim.ok, true, JSON.stringify(sim));
});

test("importe-mal-leido — reinstala una fila PERDIDA cuyo único dato ilegible era el importe", () => {
  const plan = planDeCorreccionManual({
    correcciones: [{ modo: "importe-mal-leido", ref: "p1:1", importe: "2300.00" }],
    filas: FILAS_SIN_LA_PRIMERA,
    perdidas: [{
      ref: "p1:1", fecha: "2026-01-05", descripcion: "compra sintética",
      direccion: "cargo", importe_leido: "2,3OO.OO", pagina: 1, y0: 10, y1: 11,
      saldo_centavos: 770000,
    }],
    totales: TOTALES,
    periodo: "2026-01",
  });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(plan.filas.length, 3);
  const corregida = plan.filas.find((f) => f.ref === "p1:1");
  assert.equal(corregida.monto_centavos, -230000, "la dirección se hereda de la columna de la fila PERDIDA");
  assert.equal(corregida.fecha, "2026-01-05", "conserva la fecha que sí se leyó");
  assert.equal(corregida.descripcion, "compra sintética", "conserva la descripción que sí se leyó");
  assert.equal(plan.hechos[0].modo_fallo, "importe-mal-leido", "el aprendizaje registra la causa verdadera");
  assert.equal(plan.hechos[0].operacion, "sustituir", "se sustituye el importe; no se inventa una fila ausente");
  assert.ok(plan.hechos[0].n_cambios_glifo >= 1, "el aprendizaje conserva la forma del error sin guardar valores");
  assert.equal(simularConjuntoManual({ filas: plan.filas, totales: plan.totales }).ok, true, "pasa el mismo juez exacto");
});

test("fecha-mal-leida — camino feliz: corrige la fecha, con su delta, y el cuadre no se toca", () => {
  const filas = FILAS_MAL_LEIDAS.map((f) => (f.ref === "p1:1" ? { ...f, monto_centavos: -230000 } : f)); // importe ya correcto
  const plan = planDeCorreccionManual({
    correcciones: [{ modo: "fecha-mal-leida", ref: "p1:1", fecha: "2026-01-06" }],
    filas, totales: TOTALES, periodo: "2026-01",
  });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(plan.filas[0].fecha, "2026-01-06");
  assert.deepEqual(plan.hechos[0].delta_glifos, [{ tipo: "sustitucion", de: "5", a: "6" }]);
  const sim = simularConjuntoManual({ filas: plan.filas, totales: plan.totales });
  assert.equal(sim.ok, true, JSON.stringify(sim));
});

test("sin-asercion — camino feliz: transcribe el cierre que el OCR no leyó y vuelve a pasar el predicado", () => {
  const filas = FILAS_MAL_LEIDAS.map((f) => (f.ref === "p1:1" ? { ...f, monto_centavos: -230000 } : f));
  const totales = { ...TOTALES, verificable: false, motivo: "totales-incompletos", faltantes: ["saldo_cierre"] };
  delete totales.saldo_cierre;
  const plan = planDeCorreccionManual({
    correcciones: [{ modo: "sin-asercion", campo: "saldo_cierre", valor: "8500.00" }],
    filas, totales, periodo: "2026-01",
  });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(plan.totales.saldo_cierre, 850000);
  assert.equal(plan.totales.verificable, true);
  assert.equal(plan.hechos[0].campo_asercion, "saldo_cierre");
  assert.equal(plan.hechos[0].direccion, null);
  assert.equal(plan.hechos[0].n_cambios_glifo, 0);
  const sim = simularConjuntoManual({ filas: plan.filas, totales: plan.totales });
  assert.equal(sim.ok, true, JSON.stringify(sim));
});

test("sin-asercion — admite un componente impreso en cero sin abrir las demás causas", () => {
  const filas = [
    { ref: "p1:1", fecha: "2026-01-05", descripcion: "compra sintética", monto_centavos: -350000, moneda: "MXN" },
  ];
  const totales = {
    verificable: false, motivo: "totales-incompletos", faltantes: ["pagos"],
    cargos: 350000, saldo_anterior: 1000000, saldo_cierre: 650000,
  };
  const plan = planDeCorreccionManual({
    correcciones: [{ modo: "sin-asercion", campo: "pagos", valor: "0.00" }],
    filas, totales, periodo: "2026-01",
  });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(plan.totales.pagos, 0);
  assert.equal(simularConjuntoManual({ filas: plan.filas, totales: plan.totales }).ok, true);

  const base = { filas, totales, periodo: "2026-01" };
  for (const [valor, motivo] of [["-1.00", "importe-con-signo"], ["+0.00", "importe-con-signo"], ["cero", "importe-no-parseable"]]) {
    const r = planDeCorreccionManual({ ...base, correcciones: [{ modo: "sin-asercion", campo: "pagos", valor }] });
    assert.equal(r.motivo, motivo, `${valor} debe seguir rechazado`);
  }
  assert.equal(planDeCorreccionManual({
    ...base,
    correcciones: [{ modo: "fila-ausente", fecha: "2026-01-05", descripcion: "otra", importe: "0.00", direccion: "cargo" }],
  }).motivo, "importe-no-positivo");
  assert.equal(planDeCorreccionManual({
    ...base,
    correcciones: [{ modo: "importe-mal-leido", ref: "p1:1", importe: "0.00" }],
  }).motivo, "importe-no-positivo");
});

test("varias correcciones — TODO O NADA: el conjunto se aplica junto y una inválida lo niega entero", () => {
  // Dos filas mal leídas; las dos juntas cierran el mes.
  const filas = [
    { ref: "p1:1", fecha: "2026-01-05", descripcion: "a", monto_centavos: -230800, moneda: "MXN" },
    { ref: "p1:2", fecha: "2026-01-10", descripcion: "b", monto_centavos: -120500, moneda: "MXN" },
    { ref: "p1:3", fecha: "2026-01-15", descripcion: "pago", monto_centavos: 200000, moneda: "MXN" },
  ];
  const totales = { verificable: true, cargos: 350000, pagos: 200000, saldo_anterior: 1000000, saldo_cierre: 850000 };
  const plan = planDeCorreccionManual({
    correcciones: [
      { modo: "importe-mal-leido", ref: "p1:1", importe: "2300.00" },
      { modo: "importe-mal-leido", ref: "p1:2", importe: "1200.00" },
    ],
    filas, totales, periodo: "2026-01",
  });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(simularConjuntoManual({ filas: plan.filas, totales: plan.totales }).ok, true);

  // La MISMA lista con una corrección inválida (fila inexistente) niega el conjunto entero.
  const malo = planDeCorreccionManual({
    correcciones: [
      { modo: "importe-mal-leido", ref: "p1:1", importe: "2300.00" },
      { modo: "importe-mal-leido", ref: "p9:9", importe: "100.00" },
    ],
    filas, totales, periodo: "2026-01",
  });
  assert.equal(malo.ok, false);
  assert.equal(malo.motivo, "fila-inexistente");
});

test("negativas — fecha inválida, fila inexistente, dirección ausente, modo desconocido, sin cambio", () => {
  const base = {
    filas: FILAS_MAL_LEIDAS,
    perdidas: [{ ref: "p8:8", fecha: "2026-01-05", descripcion: "sintética", direccion: "cargo", importe_leido: "1O.OO" }],
    totales: TOTALES,
    periodo: "2026-01",
  };
  assert.equal(planDeCorreccionManual({ ...base, correcciones: [{ modo: "fila-ausente", fecha: "2026-13-40", descripcion: "x", importe: "1.00", direccion: "cargo" }] }).motivo, "fecha-invalida");
  assert.equal(planDeCorreccionManual({ ...base, correcciones: [{ modo: "importe-mal-leido", ref: "p9:9", importe: "100.00" }] }).motivo, "fila-inexistente");
  assert.equal(planDeCorreccionManual({ ...base, correcciones: [{ modo: "fila-ausente", fecha: "2026-01-05", descripcion: "x", importe: "1.00" }] }).motivo, "direccion-ausente");
  assert.equal(planDeCorreccionManual({ ...base, correcciones: [{ modo: "otra-cosa" }] }).motivo, "modo-desconocido");
  // La corrección que no cambia ningún glifo se niega: no hay nada que aprender.
  assert.equal(planDeCorreccionManual({ ...base, correcciones: [{ modo: "importe-mal-leido", ref: "p1:1", importe: "2308.00" }] }).motivo, "sin-cambio");
  assert.ok(glosaDeManual("sin-cambio"), "y cada rechazo tiene su glosa");
});

test("sin-asercion — componente no impreso: el conjunto se niega en el cuadre, no inventa una aserción", () => {
  // El documento NO imprimió `cargos` (faltan), y transcribir SÓLO el cierre no alcanza: el
  // predicado compartido vuelve a negar (verificable sigue false), así que no hay puerta trasera.
  const filas = FILAS_MAL_LEIDAS.map((f) => (f.ref === "p1:1" ? { ...f, monto_centavos: -230000 } : f));
  const totales = { ...TOTALES, verificable: false, motivo: "totales-incompletos", faltantes: ["cargos"] };
  delete totales.cargos;
  const plan = planDeCorreccionManual({
    correcciones: [{ modo: "sin-asercion", campo: "saldo_cierre", valor: "8500.00" }],
    filas, totales, periodo: "2026-01",
  });
  assert.equal(plan.ok, true, "la corrección se aplica (transcribe un componente impreso)");
  const sim = simularConjuntoManual({ filas: plan.filas, totales: plan.totales });
  assert.equal(sim.ok, false, "pero el conjunto NO pasa: cargos sigue ausente y la aserción no es posible");
  assert.match(sim.motivo, /asercion-imposible|cuadre-no-verificable/);
});

test("privacidad — el token completo es IMPOSIBLE de recuperar desde delta_glifos", () => {
  const d = deltaDeGlifos("2308.00", "2300.00");
  assert.equal(d.n_cambios, 1);
  const serial = JSON.stringify(d.cambios);
  for (const prohibido of ["2308.00", "2300.00", "230", ".00", "308", "300"]) {
    assert.ok(!serial.includes(prohibido), `se filtró contexto del token: ${prohibido} (delta=${serial})`);
  }
  // Sólo el glifo que CAMBIÓ, uno por lado. Nunca el prefijo ni el sufijo.
  assert.deepEqual(d.cambios, [{ tipo: "sustitucion", de: "8", a: "0" }]);

  // Y lo mismo para una fecha: el delta nombra el día cambiado, no la fecha completa.
  const f = deltaDeGlifos("2026-01-15", "2026-01-16");
  assert.deepEqual(f.cambios, [{ tipo: "sustitucion", de: "5", a: "6" }]);
  assert.ok(!JSON.stringify(f.cambios).includes("2026"));

  // Una supresión deja la marca de ausencia, jamás el contexto alrededor.
  const s = deltaDeGlifos("2300.00", "230.00");
  assert.deepEqual(s.cambios, [{ tipo: "supresion", de: "0", a: null }]);
  assert.ok(!JSON.stringify(s.cambios).includes(".00"));

  // Vocabularios cerrados, para que no se abra un sexto cajón por la puerta de atrás.
  assert.deepEqual([...MODOS_DE_FALLO].sort(), ["direccion-mal-leida", "fecha-mal-leida", "fila-ausente", "importe-mal-leido", "sin-asercion"]);
  assert.deepEqual([...DIRECCIONES].sort(), ["abono", "cargo"]);
  assert.deepEqual([...CAMPOS_ASERCION].sort(), ["cargos", "pagos", "saldo_a_meses", "saldo_anterior", "saldo_cierre"]);
  assert.equal(formatoMagnitud(230800), "2308.00");
  assert.equal(fechaCompatibleConPeriodo("2026-01-15", "2026-01").ok, true);
  assert.equal(fechaCompatibleConPeriodo("2025-12-31", "2026-01").ok, true, "mes inmediato anterior (corte a mitad de mes)");
  assert.equal(fechaCompatibleConPeriodo("2025-11-30", "2026-01").ok, false);
});

// ─── direccion-mal-leida (SPEC-F2§MANUAL, la quinta causa) ───────────────────────────────────
// El pago de $2,000.00 se leyó como CARGO: Σ = −2308 −1200 −2000 ≠ declarado. Con el importe de
// p1:1 ya correcto, invertir p1:3 es lo ÚNICO que cierra el mes.
const FILAS_PAGO_COMO_CARGO = [
  { ref: "p1:1", fecha: "2026-01-05", descripcion: "compra a", monto_centavos: -230000, moneda: "MXN", saldo_centavos: null, ancla_de_clase: false },
  { ref: "p1:2", fecha: "2026-01-10", descripcion: "compra b", monto_centavos: -120000, moneda: "MXN", saldo_centavos: null, ancla_de_clase: false },
  { ref: "p1:3", fecha: "2026-01-15", descripcion: "devolucion", monto_centavos: -200000, moneda: "MXN", saldo_centavos: null, ancla_de_clase: false },
];

test("direccion-mal-leida — camino feliz: invierte UNA fila, conserva todo lo demás, y cuadra por los DOS lados", () => {
  const antes = simularConjuntoManual({ filas: FILAS_PAGO_COMO_CARGO, totales: TOTALES });
  assert.equal(antes.ok, false);
  assert.deepEqual([antes.lados.cargos, antes.lados.pagos], ["sobra", "falta"], "el diagnóstico dice qué lado quedó fuera");
  const plan = planDeCorreccionManual({
    correcciones: [{ modo: "direccion-mal-leida", ref: "p1:3" }],
    filas: FILAS_PAGO_COMO_CARGO, totales: TOTALES, periodo: "2026-01",
  });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  const inv = plan.filas.find((f) => f.ref === "p1:3");
  const orig = FILAS_PAGO_COMO_CARGO.find((f) => f.ref === "p1:3");
  assert.equal(inv.monto_centavos, 200000, "cargo → abono, MISMA magnitud");
  assert.equal(inv.fecha, orig.fecha);
  assert.equal(inv.descripcion, orig.descripcion);
  assert.equal(orig.monto_centavos, -200000, "la fila de entrada no se muta");
  assert.deepEqual(plan.hechos[0], {
    modo_fallo: "direccion-mal-leida", operacion: "sustituir", direccion: "abono",
    fila_ref: "p1:3", campo_asercion: null, delta_glifos: [], n_cambios_glifo: 0,
    campos_provistos: null, ancla_de_clase: 0,
  });
  const sim = simularConjuntoManual({ filas: plan.filas, totales: plan.totales });
  assert.equal(sim.ok, true, JSON.stringify(sim));
});

test("direccion-mal-leida — invertir la fila EQUIVOCADA no cuadra (el juez no cambió)", () => {
  const plan = planDeCorreccionManual({
    correcciones: [{ modo: "direccion-mal-leida", ref: "p1:2" }],
    filas: FILAS_PAGO_COMO_CARGO, totales: TOTALES, periodo: "2026-01",
  });
  assert.equal(plan.ok, true);
  const sim = simularConjuntoManual({ filas: plan.filas, totales: plan.totales });
  assert.equal(sim.ok, false);
  assert.equal(sim.motivo, "sigue-sin-cuadrar");
});

test("direccion-mal-leida — se combina con fila-ausente y con importe-mal-leido en el MISMO conjunto", () => {
  // Falta p1:2 entero, p1:1 trae el importe mal leído, y el pago entró como cargo.
  const filas = [
    { ...FILAS_PAGO_COMO_CARGO[0], monto_centavos: -230800 },
    FILAS_PAGO_COMO_CARGO[2],
  ];
  const plan = planDeCorreccionManual({
    correcciones: [
      { modo: "fila-ausente", fecha: "2026-01-10", descripcion: "compra b", importe: "1200.00", direccion: "cargo" },
      { modo: "direccion-mal-leida", ref: "p1:3" },
      { modo: "importe-mal-leido", ref: "p1:1", importe: "2300.00" },
    ],
    filas, totales: TOTALES, periodo: "2026-01",
  });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.deepEqual(plan.hechos.map((h) => h.modo_fallo), ["fila-ausente", "direccion-mal-leida", "importe-mal-leido"]);
  assert.equal(simularConjuntoManual({ filas: plan.filas, totales: plan.totales }).ok, true);
  // El orden no importa: el importe HEREDA la dirección que haya en ese momento, y la inversión
  // conserva la magnitud que haya en ese momento — las dos composiciones dan la misma fila.
  const alReves = planDeCorreccionManual({
    correcciones: [{ modo: "importe-mal-leido", ref: "p1:3", importe: "2000.01" }, { modo: "direccion-mal-leida", ref: "p1:3" }],
    filas: FILAS_PAGO_COMO_CARGO, totales: TOTALES, periodo: "2026-01",
  });
  const derecho = planDeCorreccionManual({
    correcciones: [{ modo: "direccion-mal-leida", ref: "p1:3" }, { modo: "importe-mal-leido", ref: "p1:3", importe: "2000.01" }],
    filas: FILAS_PAGO_COMO_CARGO, totales: TOTALES, periodo: "2026-01",
  });
  assert.equal(alReves.filas[2].monto_centavos, 200001);
  assert.equal(derecho.filas[2].monto_centavos, 200001);
});

test("direccion-mal-leida — negativas: fila inexistente, fila nueva, fila en cero, doble inversión", () => {
  const base = { filas: FILAS_PAGO_COMO_CARGO, totales: TOTALES, periodo: "2026-01" };
  assert.equal(planDeCorreccionManual({ ...base, correcciones: [{ modo: "direccion-mal-leida", ref: "p9:9" }] }).motivo, "fila-inexistente");
  // Una fila agregada a mano ya trae su dirección EXPLÍCITA: no hay lectura que invertir.
  assert.equal(planDeCorreccionManual({ ...base, correcciones: [
    { modo: "fila-ausente", fecha: "2026-01-10", descripcion: "x", importe: "1.00", direccion: "cargo" },
    { modo: "direccion-mal-leida", ref: "m1" },
  ] }).motivo, "fila-inexistente");
  const enCero = [{ ...FILAS_PAGO_COMO_CARGO[0], monto_centavos: 0 }];
  assert.equal(planDeCorreccionManual({ ...base, filas: enCero, correcciones: [{ modo: "direccion-mal-leida", ref: "p1:1" }] }).motivo, "sin-direccion-que-invertir");
  const doble = planDeCorreccionManual({ ...base, correcciones: [{ modo: "direccion-mal-leida", ref: "p1:3" }, { modo: "direccion-mal-leida", ref: "p1:3" }] });
  assert.equal(doble.ok, false);
  assert.equal(doble.motivo, "direccion-ya-invertida");
  for (const m of ["sin-direccion-que-invertir", "direccion-ya-invertida"]) assert.ok(glosaDeManual(m), `glosa de ${m}`);
});

test("direccion-mal-leida — el bit del ancla: 1 con ancla, 0 por default, null si el perfil no firma por clase", () => {
  const conAncla = FILAS_PAGO_COMO_CARGO.map((f) => (f.ref === "p1:3" ? { ...f, ancla_de_clase: true } : f));
  const sinTabla = FILAS_PAGO_COMO_CARGO.map(({ ancla_de_clase, ...f }) => f);
  const c = { correcciones: [{ modo: "direccion-mal-leida", ref: "p1:3" }], totales: TOTALES, periodo: "2026-01" };
  assert.equal(planDeCorreccionManual({ ...c, filas: conAncla }).hechos[0].ancla_de_clase, 1);
  assert.equal(planDeCorreccionManual({ ...c, filas: FILAS_PAGO_COMO_CARGO }).hechos[0].ancla_de_clase, 0);
  assert.equal(planDeCorreccionManual({ ...c, filas: sinTabla }).hechos[0].ancla_de_clase, null);
  // Y el hecho NO lleva ni importe, ni descripción, ni fecha.
  const h = planDeCorreccionManual({ ...c, filas: FILAS_PAGO_COMO_CARGO }).hechos[0];
  const serial = JSON.stringify(h);
  for (const prohibido of ["2000", "devolucion", "2026-01-15"]) assert.ok(!serial.includes(prohibido), `se filtró ${prohibido}`);
});
