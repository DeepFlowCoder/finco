// Tests de reconciliar — node:test. Fixtures SINTÉTICOS (montos ficticios) en
// tests/fixtures/reconciliacion/. Ledger de prueba :memory:. Ningún monto real.
//
// Correr: node --test scripts/lib/reconciliar.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  snapshotDesdeLedger, reconciliarSaldos, tipoDeCategoria,
  snapshotDeDeuda, progresoDeMetas, resumirTrayectoriaDeuda,
} from "./reconciliar.mjs";
import {
  openLedger, migrate, insertSnapshot, insertSnapshotLineas, contarSnapshots,
  insertSnapshotCompleto, leerTrayectoriaDeuda,
} from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const FIX = join(ROOT, "tests", "fixtures", "reconciliacion");
const MIGRATIONS = join(ROOT, "db", "migrations");
const filas = JSON.parse(readFileSync(join(FIX, "ledger-categorizado.json"), "utf8"));
const presupuesto = JSON.parse(readFileSync(join(FIX, "presupuesto-sintetico.json"), "utf8"));

test("tipoDeCategoria deriva ingreso/gasto del prefijo", () => {
  assert.equal(tipoDeCategoria("ingreso.nomina"), "ingreso");
  assert.equal(tipoDeCategoria("gasto.despensa"), "gasto");
  assert.equal(tipoDeCategoria("sin-categoria"), null);
});

test("VERDE snapshot: neto/ingreso/gasto/recuperable correctos", () => {
  const s = snapshotDesdeLedger(filas, presupuesto);
  assert.equal(s.neto_centavos, 21000); // 50000-25000-12000+8000
  assert.equal(s.ingreso_centavos, 58000); // 50000+8000
  assert.equal(s.gasto_centavos, -37000); // -25000-12000
  assert.equal(s.recuperable_centavos, 8000); // meta=recuperable
  assert.equal(s.n_transacciones, 4);
});

test("VERDE variance: servicios SOBRE, despensa BAJO", () => {
  const s = snapshotDesdeLedger(filas, presupuesto);
  assert.equal(s.porCategoria["gasto.servicios"].estado, "sobre"); // gastado 25000 vs 20000
  assert.equal(s.porCategoria["gasto.servicios"].variance_centavos, 5000);
  assert.equal(s.porCategoria["gasto.despensa"].estado, "bajo"); // gastado 12000 vs 15000
  assert.equal(s.porCategoria["gasto.despensa"].variance_centavos, -3000);
});

test("categoría de ingreso o sin presupuesto → sin-presupuesto (no variance)", () => {
  const s = snapshotDesdeLedger(filas, presupuesto);
  assert.equal(s.porCategoria["ingreso.nomina"].estado, "sin-presupuesto");
  assert.equal(s.porCategoria["ingreso.nomina"].variance_centavos, null);
});

test("VERDE reconciliación: saldos corridos consistentes → ok + verificable", () => {
  const r = reconciliarSaldos(filas);
  assert.ok(r.ok);
  assert.ok(r.verificable);
  assert.equal(r.inconsistencias.length, 0);
  assert.equal(r.verificadas, 3);
});

test("D1 · NO-VERIFICABLE: filas SIN saldo → ok:false, verificable:false [sin-columna-saldo]", () => {
  // Insumo de actividad (tarjeta): filas presentes pero ninguna con saldo corrido.
  const sinSaldo = [
    { monto_centavos: -1000, saldo_centavos: null },
    { monto_centavos: -2000, saldo_centavos: null },
    { monto_centavos: 500, saldo_centavos: null },
  ];
  const r = reconciliarSaldos(sinSaldo);
  assert.equal(r.verificadas, 0);
  assert.equal(r.verificable, false, "0 verificadas con filas presentes → NO-VERIFICABLE");
  assert.equal(r.ok, false, "ok EXIGE haber verificado algo (no un verde vacío)");
  assert.equal(r.motivo, "sin-columna-saldo");
});

test("D1 · NO-VERIFICABLE: <2 filas → sin-filas-comparables", () => {
  const r = reconciliarSaldos([{ monto_centavos: -1000, saldo_centavos: 5000 }]);
  assert.equal(r.verificable, false);
  assert.equal(r.motivo, "sin-filas-comparables");
});

test("ROJO reconciliación: un saldo inconsistente → inconsistencia [saldo-inconsistente]", () => {
  const malas = filas.map((f) => ({ ...f }));
  malas[2].saldo_centavos = 99999; // rompe la consistencia del saldo corrido
  const r = reconciliarSaldos(malas);
  assert.ok(!r.ok);
  assert.ok(r.inconsistencias.some((x) => x.motivo === "saldo-inconsistente"));
});

test("LEAK-SAFE reconciliación: inconsistencias solo {fila, motivo}, sin montos", () => {
  const malas = filas.map((f) => ({ ...f }));
  malas[1].saldo_centavos = 12345;
  const r = reconciliarSaldos(malas);
  const blob = JSON.stringify(r.inconsistencias);
  assert.ok(!blob.includes("12345"));
  for (const x of r.inconsistencias) assert.deepEqual(Object.keys(x).sort(), ["fila", "motivo"]);
});

test("Snapshot append-only en :memory: (dos corridas → 2 snapshots inmutables)", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const s = snapshotDesdeLedger(filas, presupuesto);
  for (const fecha of ["2026-07-15", "2026-07-31"]) {
    const id = insertSnapshot(db, { fecha, generado_en: "2026-08-04T00:00:00Z", ...s });
    insertSnapshotLineas(db, id, s.porCategoria);
  }
  assert.equal(contarSnapshots(db), 2);
});

test("todas las migraciones aplican (incluye reconciliación completa) e idempotentes", () => {
  const db = openLedger(":memory:");
  assert.ok(migrate(db, MIGRATIONS) >= 25);
  assert.equal(migrate(db, MIGRATIONS), 0);
});

test("payoff en snapshot consume hitosDeDeuda: préstamo prioritario y una sola secuencia", () => {
  const tarjetas = [
    { etiqueta: "media", saldo_centavos: 40000, limite_centavos: 100000, tasa: "40" },
    { etiqueta: "cara", saldo_centavos: 30000, limite_centavos: 100000, tasa: "60" },
    { etiqueta: "lista", saldo_centavos: 0, limite_centavos: 100000, tasa: "20" },
  ];
  const prestamos = [{ etiqueta: "familia", monto_centavos: 50000, tasa: "5", plazo: "12", prioritaria: 1 }];
  const d = snapshotDeDeuda(tarjetas, prestamos);
  assert.equal(d.ok, true);
  assert.equal(d.hitos.siguiente.etiqueta, "familia", "la excepción declarada viene de ordenPayoff vía hitosDeDeuda");
  assert.deepEqual(d.trayectoria.filter((x) => x.estado !== "listo").map((x) => x.etiqueta), ["familia", "cara", "media"]);
  assert.equal(d.trayectoria.find((x) => x.etiqueta === "lista").estado, "listo");
  assert.equal(d.deuda_centavos, 120000);
});

test("progreso de metas deriva aportes por etiqueta y niega porcentaje sin target", () => {
  const metas = [
    { etiqueta: "fondo", target_centavos: 100000, deadline: "2027-01-31" },
    { etiqueta: "sin-cifra", target_centavos: null, deadline: null },
  ];
  const p = progresoDeMetas(metas, [
    { meta: "fondo", monto_centavos: -30000 },
    { meta: "fondo", monto_centavos: 5000 }, // devolución: revierte avance
    { meta: "otra", monto_centavos: -99999 },
  ]);
  assert.deepEqual(p[0], {
    etiqueta: "fondo", declarado: true, motivo: null, target_centavos: 100000,
    acumulado_centavos: 25000, brecha_centavos: 75000, progreso_pct: 25,
    deadline: "2027-01-31", estado: "en-progreso", n_movimientos: 2,
  });
  assert.deepEqual(p[1], {
    etiqueta: "sin-cifra", declarado: false, motivo: "sin-target", target_centavos: null,
    acumulado_centavos: null, brecha_centavos: null, progreso_pct: null,
    deadline: null, estado: "no-declarada", n_movimientos: 0,
  });
});

test("trayectoria histórica declara dirección sin exponer montos", () => {
  assert.deepEqual(resumirTrayectoriaDeuda([
    { snapshot_id: 1, deuda_centavos: 100000 },
    { snapshot_id: 2, deuda_centavos: 80000 },
    { snapshot_id: 3, deuda_centavos: 80000 },
  ]), { puntos: 3, direccion: "baja", ultimo_movimiento: "igual" });
  assert.deepEqual(resumirTrayectoriaDeuda([]), { puntos: 0, direccion: "sin-datos", ultimo_movimiento: "sin-datos" });
});

test("snapshot completo persiste deuda + metas en un solo append y forma trayectoria", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const core = snapshotDesdeLedger(filas, presupuesto, { ventana: ventanaDeMes("2026-07") });
  const deuda = snapshotDeDeuda([
    { etiqueta: "sintética", saldo_centavos: 90000, limite_centavos: 200000, tasa: "30" },
  ], []);
  const metas = progresoDeMetas([{ etiqueta: "fondo", target_centavos: 100000, deadline: null }], [
    { meta: "fondo", monto_centavos: -25000 },
  ]);
  const primero = insertSnapshotCompleto(db, {
    fecha: "2026-07-31", generado_en: "2026-07-31T12:00:00Z", core, deuda, metas,
  });
  insertSnapshotCompleto(db, {
    fecha: "2026-08-31", generado_en: "2026-08-31T12:00:00Z", core,
    deuda: { ...deuda, deuda_centavos: 70000 }, metas,
  });
  assert.equal(primero, 1);
  assert.equal(contarSnapshots(db), 2);
  assert.deepEqual(leerTrayectoriaDeuda(db).map((x) => x.deuda_centavos), [90000, 70000]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM snapshot_deuda_hito").get().n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM snapshot_meta").get().n, 2);
});

test("snapshot y sus satélites son append-only también ante SQL directo", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const core = snapshotDesdeLedger(filas, presupuesto);
  const deuda = snapshotDeDeuda([], []);
  insertSnapshotCompleto(db, {
    fecha: "2026-07-31", generado_en: "2026-07-31T12:00:00Z", core, deuda, metas: [],
  });
  assert.throws(() => db.exec("UPDATE snapshot SET n_transacciones = 0 WHERE id = 1"), /snapshot-append-only/);
  assert.throws(() => db.exec("DELETE FROM snapshot_deuda_resumen WHERE snapshot_id = 1"), /snapshot-append-only/);
});

// ─────────────────────────────────────────────────────────────────────────────
// VENTANA TEMPORAL (vector A6) y VISTA MENSUAL. Montos sintéticos.
// ─────────────────────────────────────────────────────────────────────────────
import {
  ventanaDeMes, mesesDeVentana, presupuestoAplicable, serieMensual, participacionDeGasto,
} from "./reconciliar.mjs";
import { leerLedgerCategorizado, rangoDeFechas, insertEstado, insertTransacciones } from "./ledger.mjs";

const MIG = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");

test("ventanaDeMes cubre el mes completo, incluidos meses de 28/30/31", () => {
  assert.deepEqual(ventanaDeMes("2026-07"), { desde: "2026-07-01", hasta: "2026-07-31", meses: 1 });
  assert.deepEqual(ventanaDeMes("2026-06"), { desde: "2026-06-01", hasta: "2026-06-30", meses: 1 });
  assert.deepEqual(ventanaDeMes("2026-02"), { desde: "2026-02-01", hasta: "2026-02-28", meses: 1 });
  assert.deepEqual(ventanaDeMes("2028-02"), { desde: "2028-02-01", hasta: "2028-02-29", meses: 1 }, "bisiesto");
  assert.equal(ventanaDeMes("2026-13"), null);
  assert.equal(ventanaDeMes("julio"), null);
});

test("mesesDeVentana cuenta meses calendario, cruzando año", () => {
  assert.equal(mesesDeVentana({ desde: "2026-07-01", hasta: "2026-07-31" }), 1);
  assert.equal(mesesDeVentana({ desde: "2026-01-03", hasta: "2026-07-27" }), 7);
  assert.equal(mesesDeVentana({ desde: "2025-12-01", hasta: "2026-01-31" }), 2);
  assert.equal(mesesDeVentana(null), null, "ventana no declarada ⇒ desconocida, no 0");
});

test("A6 — presupuesto MENSUAL sólo aplica a una ventana de UN mes", () => {
  assert.equal(presupuestoAplicable(ventanaDeMes("2026-07")), true);
  assert.equal(presupuestoAplicable({ desde: "2026-01-03", hasta: "2026-07-27" }), false);
  assert.equal(presupuestoAplicable(null), false, "sin ventana declarada NO se finge que aplica");
});

test("ROJO A6 — 7 meses contra un target mensual NO produce variance", () => {
  const filas = [
    { fecha: "2026-01-05", categoria: "gasto.despensa", meta: null, monto_centavos: -50000 },
    { fecha: "2026-07-05", categoria: "gasto.despensa", meta: null, monto_centavos: -50000 },
  ];
  const presupuesto = { "gasto.despensa": 30000 };
  const multi = snapshotDesdeLedger(filas, presupuesto, { ventana: { desde: "2026-01-01", hasta: "2026-07-31" } });
  assert.equal(multi.presupuesto_aplicable, false);
  assert.equal(multi.porCategoria["gasto.despensa"].estado, "presupuesto-no-aplicable");
  assert.equal(multi.porCategoria["gasto.despensa"].variance_centavos, null, "un variance acá sería el número falso A6");

  const unMes = snapshotDesdeLedger(filas.slice(1), presupuesto, { ventana: ventanaDeMes("2026-07") });
  assert.equal(unMes.presupuesto_aplicable, true);
  assert.equal(unMes.porCategoria["gasto.despensa"].estado, "sobre");
  assert.equal(unMes.porCategoria["gasto.despensa"].variance_centavos, 20000);
});

test("el snapshot DECLARA su ventana y cuántos meses abarca", () => {
  const s = snapshotDesdeLedger([], {}, { ventana: ventanaDeMes("2026-07") });
  assert.deepEqual(s.ventana, { desde: "2026-07-01", hasta: "2026-07-31", meses: 1 });
  assert.equal(s.meses_de_ventana, 1);
});

test("serieMensual agrupa por fecha del MOVIMIENTO, no por periodo de ingesta", () => {
  const filas = [
    { fecha: "2026-01-05", categoria: "gasto.despensa", meta: null, monto_centavos: -1000 },
    { fecha: "2026-01-20", categoria: "gasto.salud", meta: null, monto_centavos: -500 },
    { fecha: "2026-02-02", categoria: "ingreso.nomina", meta: null, monto_centavos: 9000 },
  ];
  const s = serieMensual(filas);
  assert.deepEqual(s.map((b) => b.mes), ["2026-01", "2026-02"]);
  assert.equal(s[0].n, 2);
  assert.equal(s[0].gasto_centavos, -1500);
  assert.equal(s[1].ingreso_centavos, 9000);
  assert.equal(s[0].porCategoria["gasto.despensa"].n, 1);
});

test("serieMensual descarta fechas mal formadas en vez de inventar un mes", () => {
  const s = serieMensual([{ fecha: "sin-fecha", categoria: "gasto.salud", meta: null, monto_centavos: -100 }]);
  assert.deepEqual(s, []);
});

test("REGRESIÓN — participacionDeGasto incluye sin-categoria en el DENOMINADOR", () => {
  // El bug shippeado: filtrar por tipo==='gasto' dejaba lo no categorizado fuera del total,
  // y la categoría reconocida se llevaba un % enorme de un total que no era el total.
  const porCategoria = {
    "gasto.transporte": { tipo: "gasto", total_centavos: -1000, n: 10 },
    "sin-categoria": { tipo: null, total_centavos: -9000, n: 90 },
  };
  const p = participacionDeGasto(porCategoria);
  const transporte = p.filas.find((x) => x.categoria === "gasto.transporte");
  assert.equal(Math.round(transporte.pct), 10, "10%, NO 100% — el denominador es toda la salida");
  assert.equal(Math.round(p.cobertura_pct), 10);
  assert.equal(p.filas.find((x) => x.categoria === "sin-categoria").sinCategorizar, true);
});

test("participacionDeGasto ignora los ingresos (sólo mide salida)", () => {
  const p = participacionDeGasto({
    "ingreso.nomina": { tipo: "ingreso", total_centavos: 100000, n: 1 },
    "gasto.despensa": { tipo: "gasto", total_centavos: -2000, n: 2 },
  });
  assert.equal(p.filas.length, 1);
  assert.equal(Math.round(p.filas[0].pct), 100);
  assert.equal(Math.round(p.cobertura_pct), 100);
});

test("participacionDeGasto con ventana vacía no divide por cero", () => {
  const p = participacionDeGasto({});
  assert.deepEqual(p, { filas: [], cobertura_pct: 0 });
});

test("leerLedgerCategorizado FILTRA por fecha del movimiento", () => {
  const db = openLedger(":memory:");
  migrate(db, MIG);
  const sha = "a".repeat(64);
  const id = insertEstado(db, {
    institucion: "sintetica", periodo: "2026-07", archivo: "s.csv",
    origen_sha256: sha, formato: "csv", ingerido_en: "2026-07-31T00:00:00Z",
  });
  insertTransacciones(db, id, [
    { fecha: "2026-01-05", descripcion: "UNO", monto_centavos: -100, moneda: "MXN", saldo_centavos: null },
    { fecha: "2026-07-05", descripcion: "DOS", monto_centavos: -200, moneda: "MXN", saldo_centavos: null },
    { fecha: "2026-07-28", descripcion: "TRES", monto_centavos: -300, moneda: "MXN", saldo_centavos: null },
  ], sha);

  assert.equal(leerLedgerCategorizado(db).length, 3, "sin ventana ⇒ toda la historia");
  assert.equal(leerLedgerCategorizado(db, { desde: "2026-07-01", hasta: "2026-07-31" }).length, 2);
  assert.equal(leerLedgerCategorizado(db, { desde: "2026-07-06", hasta: "2026-07-31" }).length, 1);
  assert.equal(leerLedgerCategorizado(db, { desde: "2030-01-01", hasta: "2030-12-31" }).length, 0);

  const r = rangoDeFechas(db);
  assert.deepEqual(r, { desde: "2026-01-05", hasta: "2026-07-28", n: 3 });
});

test("rangoDeFechas sobre un ledger vacío no explota", () => {
  const db = openLedger(":memory:");
  migrate(db, MIG);
  assert.deepEqual(rangoDeFechas(db), { desde: null, hasta: null, n: 0 });
});

// ─────────────────────────────────────────────────────────────────────────────
// TIPO "mecanica" (vector A10): asiento contable que NO es dinero entrando ni saliendo.
// Medido sobre data real: `MONTO A DIFERIR` = 11 cargos + 11 abonos que netean EXACTO
// a cero y pesan 35% del volumen. Contarlos infla gasto E ingreso a la vez.
// ─────────────────────────────────────────────────────────────────────────────
const MEC = [
  { fecha: "2026-03-10", categoria: "mecanica.msi-diferimiento", meta: null, monto_centavos: -120000 },
  { fecha: "2026-03-10", categoria: "mecanica.msi-diferimiento", meta: null, monto_centavos: 120000 },
  { fecha: "2026-03-15", categoria: "gasto.msi-parcialidad", meta: "pagar-deuda", monto_centavos: -10000 },
  { fecha: "2026-03-20", categoria: "gasto.despensa", meta: null, monto_centavos: -5000 },
  { fecha: "2026-03-01", categoria: "ingreso.nomina", meta: null, monto_centavos: 90000 },
];

test("tipoDeCategoria reconoce mecanica.*", () => {
  assert.equal(tipoDeCategoria("mecanica.msi-diferimiento"), "mecanica");
  assert.equal(tipoDeCategoria("gasto.msi-parcialidad"), "gasto");
});

test("A10 — la mecánica NO entra a gasto, ingreso ni neto", () => {
  const s = snapshotDesdeLedger(MEC, {}, { ventana: ventanaDeMes("2026-03") });
  assert.equal(s.gasto_centavos, -15000, "sólo parcialidad + despensa; NO el diferimiento");
  assert.equal(s.ingreso_centavos, 90000, "sólo nómina; NO la contraparte del diferimiento");
  assert.equal(s.neto_centavos, 75000);
});

test("A10 — pero la mecánica se CUENTA aparte: nada desaparece en silencio", () => {
  const s = snapshotDesdeLedger(MEC, {}, { ventana: ventanaDeMes("2026-03") });
  assert.equal(s.n_mecanica, 2);
  assert.equal(s.mecanica_centavos, 0, "el par de diferimiento netea exacto a cero");
  assert.equal(s.n_transacciones, 5, "el total sigue contando TODAS las filas");
  assert.equal(s.porCategoria["mecanica.msi-diferimiento"].tipo, "mecanica");
  assert.equal(s.porCategoria["mecanica.msi-diferimiento"].n, 2);
});

test("A10 — la mecánica NUNCA entra al denominador de participación", () => {
  const s = snapshotDesdeLedger(MEC, {}, { ventana: ventanaDeMes("2026-03") });
  const p = participacionDeGasto(s.porCategoria);
  assert.ok(!p.filas.some((x) => x.categoria.startsWith("mecanica")), "un asiento contable no es salida");
  const msi = p.filas.find((x) => x.categoria === "gasto.msi-parcialidad");
  assert.equal(Math.round(msi.pct), 67, "10000 de 15000 = 67%, no diluido por el diferimiento");
  assert.equal(Math.round(p.cobertura_pct), 100);
});

test("ROJO — si el diferimiento contara como gasto, el gasto se DUPLICA", () => {
  // Falsador: el mismo set, pero con el diferimiento etiquetado como gasto común.
  const malEtiquetado = MEC.map((f) =>
    f.categoria === "mecanica.msi-diferimiento" ? { ...f, categoria: "gasto.otros" } : f);
  const malo = snapshotDesdeLedger(malEtiquetado, {}, { ventana: ventanaDeMes("2026-03") });
  const bueno = snapshotDesdeLedger(MEC, {}, { ventana: ventanaDeMes("2026-03") });
  assert.equal(malo.gasto_centavos, -135000);
  assert.equal(bueno.gasto_centavos, -15000);
  assert.ok(Math.abs(malo.gasto_centavos) > Math.abs(bueno.gasto_centavos) * 8,
    "9x de inflación: esta es exactamente la magnitud del número falso que el tipo mecanica evita");
});

test("serieMensual separa la mecánica del gasto del mes", () => {
  const s = serieMensual(MEC);
  assert.equal(s.length, 1);
  assert.equal(s[0].gasto_centavos, -15000);
  assert.equal(s[0].ingreso_centavos, 90000);
  assert.equal(s[0].n_mecanica, 2);
  assert.equal(s[0].mecanica_centavos, 0);
  assert.equal(s[0].n, 5, "el conteo de movimientos del mes sigue siendo el total");
});

test("la taxonomía en disco declara mecanica.* y el orden que la hace ganar", () => {
  const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const tax = JSON.parse(readFileSync(join(raiz, "taxonomy.json"), "utf8"));
  const ids = tax.categorias.map((c) => c.id);
  const iDif = ids.indexOf("mecanica.msi-diferimiento");
  const iPar = ids.indexOf("gasto.msi-parcialidad");
  assert.ok(iDif >= 0 && iPar >= 0, "ambas categorías de MSI existen");
  assert.ok(iDif < iPar, "'monto a diferir' DEBE evaluarse antes que 'meses en automatico'");
  // Colisiones medidas que no se pueden romper: primer match por orden gana.
  const idx = (id) => ids.indexOf(id);
  assert.ok(idx("gasto.combustible") < idx("gasto.despensa"), "'oxxo gas' antes que 'oxxo'");
  assert.ok(idx("gasto.restaurantes") < idx("gasto.transporte"), "'uber eats' antes que 'uber'");
});
