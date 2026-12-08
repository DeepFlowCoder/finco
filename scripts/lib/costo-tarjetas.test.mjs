// Costo real de tarjeta por periodo. Todo valor y etiqueta es SINTÉTICO.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clasificarCostoExplicito, costosPorTarjetaPeriodo,
} from "./costo-tarjetas.mjs";
import {
  openLedger, migrate, insertEstado, insertTransacciones, leerMovimientosParaCostoTarjetas,
} from "./ledger.mjs";

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");

test("clasifica sólo intereses e IVA explícitos; una mezcla inseparable no se inventa", () => {
  assert.equal(clasificarCostoExplicito("INTERESES ORDINARIOS"), "intereses");
  assert.equal(clasificarCostoExplicito("IVA DE INTERESES Y COMISIONES"), "iva");
  assert.equal(clasificarCostoExplicito("IMPUESTO AL VALOR AGREGADO"), "iva");
  assert.equal(clasificarCostoExplicito("INTERESES E IVA EN UN SOLO CARGO"), "mixto-no-separable");
  assert.equal(clasificarCostoExplicito("PAGO PARA NO GENERAR INTERESES"), null, "una etiqueta informativa no es un cargo");
  assert.equal(clasificarCostoExplicito("COMPRA SYNTHETIC"), null);
});

test("agrega por tarjeta y periodo desde estados ingeridos, incluidos ceros medidos", () => {
  const tarjetas = [
    { etiqueta: "azul", institucion: "banco/azul" },
    { etiqueta: "oro", institucion: "banco/oro" },
  ];
  const movimientos = [
    { estado_id: 1, institucion: "banco/azul", periodo: "2026-07", descripcion: "INTERESES", monto_centavos: -1200 },
    { estado_id: 1, institucion: "banco/azul", periodo: "2026-07", descripcion: "IVA DE INTERESES", monto_centavos: -192 },
    { estado_id: 1, institucion: "banco/azul", periodo: "2026-07", descripcion: "COMPRA SYNTHETIC", monto_centavos: -5000 },
    { estado_id: 2, institucion: "banco/oro", periodo: "2026-07", descripcion: "COMPRA SYNTHETIC", monto_centavos: -3000 },
  ];
  const r = costosPorTarjetaPeriodo(tarjetas, movimientos);
  assert.equal(r.ok, true);
  assert.deepEqual(r.filas, [
    { tarjeta: "azul", institucion: "banco/azul", periodo: "2026-07", estados: 1, n_intereses: 1, n_iva: 1, n_mixtos: 0, intereses_centavos: 1200, iva_centavos: 192 },
    { tarjeta: "oro", institucion: "banco/oro", periodo: "2026-07", estados: 1, n_intereses: 0, n_iva: 0, n_mixtos: 0, intereses_centavos: 0, iva_centavos: 0 },
  ]);
});

test("reversiones reducen el costo y una institución ambigua se niega", () => {
  const movimientos = [
    { estado_id: 1, institucion: "banco", periodo: "2026-07", descripcion: "INTERESES", monto_centavos: -1000 },
    { estado_id: 1, institucion: "banco", periodo: "2026-07", descripcion: "DEVOLUCION INTERESES", monto_centavos: 250 },
  ];
  const bien = costosPorTarjetaPeriodo([{ etiqueta: "única", institucion: "banco" }], movimientos);
  assert.equal(bien.filas[0].intereses_centavos, 750);

  const amb = costosPorTarjetaPeriodo([
    { etiqueta: "a", institucion: "banco" }, { etiqueta: "b", institucion: "banco" },
  ], movimientos);
  assert.equal(amb.ok, false);
  assert.deepEqual(amb.problemas, [{ institucion: "banco", motivo: "tarjeta-ambigua", tarjetas: 2 }]);
  assert.deepEqual(amb.filas, []);
});

test("lector sqlite conserva periodos sin costo explícito y no expone hashes", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const id = insertEstado(db, {
    institucion: "banco/azul", periodo: "2026-07", archivo: "sintetico.pdf",
    origen_sha256: "a".repeat(64), formato: "pdf", ingerido_en: "2026-07-31T00:00:00Z",
  });
  insertTransacciones(db, id, [{
    fecha: "2026-07-01", descripcion: "COMPRA SYNTHETIC", monto_centavos: -1000,
    moneda: "MXN", saldo_centavos: null,
  }], "a".repeat(64));
  const rows = leerMovimientosParaCostoTarjetas(db);
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["descripcion", "estado_id", "institucion", "monto_centavos", "periodo"]);
});
