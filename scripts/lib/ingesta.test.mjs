// Tests de ingesta — node:test, sin deps externas (usa node:sqlite built-in).
//
// Fixtures SINTÉTICOS trackeados en `tests/fixtures/ingesta/`; el ledger de prueba
// es `:memory:` (hermético, cero estado en disco). Los montos sintéticos se
// transforman a centavos en runtime — el pipeline nunca imprime el valor crudo.
//
// Correr: node --test scripts/lib/ingesta.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseAmountToCentavos, normalizeEstadoCsv, lineHash } from "./ingesta.mjs";
import { openLedger, migrate, insertEstado, insertTransacciones, contarTransacciones } from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "ingesta");
const MIGRATIONS = join(HERE, "..", "..", "db", "migrations");
const leer = (n) => readFileSync(join(FIX, n), "utf8");
const bufBien = readFileSync(join(FIX, "BANCO-SYNTHETIC_2026-07_estado.csv"));

test("parseAmountToCentavos: parsea, con comas, y rechaza basura", () => {
  assert.equal(parseAmountToCentavos("250.00"), 25000);
  assert.equal(parseAmountToCentavos("1,234.56"), 123456);
  assert.equal(parseAmountToCentavos("-50.5"), -5050);
  assert.equal(parseAmountToCentavos(""), null);
  assert.equal(parseAmountToCentavos("abc"), null);
  assert.equal(parseAmountToCentavos("1.2.3"), null);
});

test("VERDE: estado sintético bien formado → 3 filas, signos correctos", () => {
  const r = normalizeEstadoCsv(leer("BANCO-SYNTHETIC_2026-07_estado.csv"));
  assert.ok(r.ok);
  assert.equal(r.filas.length, 3);
  assert.deepEqual(r.errores, []);
  // cargo → negativo, abono → positivo.
  assert.equal(r.filas[0].monto_centavos, -25000); // PAGO SERVICIO (cargo 250.00)
  assert.equal(r.filas[1].monto_centavos, 50000); // DEPOSITO NOMINA (abono 500.00)
  assert.equal(r.filas[2].monto_centavos, -12050); // COMPRA (cargo 120.50)
});

test("ROJO: columnas requeridas ausentes → ok:false [columnas-requeridas-ausentes]", () => {
  const r = normalizeEstadoCsv(leer("BANCO-SYNTHETIC_columnas-faltantes.csv"));
  assert.ok(!r.ok);
  assert.equal(r.filas.length, 0);
  assert.ok(r.errores.some((e) => e.motivo === "columnas-requeridas-ausentes"));
});

test("ROJO: estado malformado → fecha-invalida + monto-ausente, ok:false", () => {
  const r = normalizeEstadoCsv(leer("BANCO-SYNTHETIC_2026-07_malformado.csv"));
  assert.ok(!r.ok);
  const motivos = r.errores.map((e) => e.motivo);
  assert.ok(motivos.includes("fecha-invalida"));
  assert.ok(motivos.includes("monto-ausente"));
});

test("ROJO: cargo y abono simultáneos se rechazan", () => {
  const csv = "fecha,descripcion,cargo,abono\n2026-07-05,AMBOS SYNTHETIC,10.00,20.00\n";
  const r = normalizeEstadoCsv(csv);
  assert.ok(!r.ok);
  assert.ok(r.errores.some((e) => e.motivo === "cargo-y-abono-simultaneos"));
});

test("Marcador de saldo (sin movimiento, con saldo) se OMITE, no es error", () => {
  const csv = "fecha,descripcion,cargo,abono,saldo\n2026-07-01,SALDO INICIAL SYNTHETIC,,,1000.00\n2026-07-05,PAGO SYNTHETIC,10.00,,990.00\n";
  const r = normalizeEstadoCsv(csv);
  assert.ok(r.ok);
  assert.equal(r.filas.length, 1);
  assert.equal(r.omitidas.length, 1);
  assert.equal(r.omitidas[0].motivo, "saldo-sin-movimiento");
});

test("lineHash es determinista y cambia con el monto", () => {
  const f = { fecha: "2026-07-05", descripcion: "X SYNTHETIC", monto_centavos: -25000 };
  const g = { ...f, monto_centavos: -25001 };
  assert.equal(lineHash("sha", f), lineHash("sha", f));
  assert.notEqual(lineHash("sha", f), lineHash("sha", g));
});

test("VERDE end-to-end: carga a :memory: → 3 transacciones", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const norm = normalizeEstadoCsv(bufBien.toString("utf8"));
  const id = insertEstado(db, {
    institucion: "BANCO-SYNTHETIC", periodo: "2026-07", archivo: "estado.csv",
    origen_sha256: "sha-sintetico-1", formato: "csv", ingerido_en: "2026-08-03T00:00:00Z",
  });
  const nuevas = insertTransacciones(db, id, norm.filas, "sha-sintetico-1");
  assert.equal(nuevas, 3);
  assert.equal(contarTransacciones(db, id), 3);
});

test("Idempotencia: re-ingerir las mismas filas NO duplica (INSERT OR IGNORE)", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const norm = normalizeEstadoCsv(bufBien.toString("utf8"));
  const id = insertEstado(db, {
    institucion: "BANCO-SYNTHETIC", periodo: "2026-07", archivo: "estado.csv",
    origen_sha256: "sha-sintetico-2", formato: "csv", ingerido_en: "2026-08-03T00:00:00Z",
  });
  insertTransacciones(db, id, norm.filas, "sha-sintetico-2");
  const nuevasSegunda = insertTransacciones(db, id, norm.filas, "sha-sintetico-2");
  assert.equal(nuevasSegunda, 0); // dedup por (estado_id, linea_hash)
  assert.equal(contarTransacciones(db, id), 3);
});

test("migrate es idempotente (0 nuevas la segunda vez)", () => {
  const db = openLedger(":memory:");
  // Robusto al crecimiento del set de migraciones (0001, 0002, …): aplica ≥1 la
  // primera vez y 0 la segunda. El intent es la idempotencia, no el conteo.
  assert.ok(migrate(db, MIGRATIONS) >= 1);
  assert.equal(migrate(db, MIGRATIONS), 0);
});

test("LEAK-SAFE: los errores no exponen el valor crudo rechazado", () => {
  const r = normalizeEstadoCsv(leer("BANCO-SYNTHETIC_2026-07_malformado.csv"));
  const blob = JSON.stringify(r.errores);
  assert.ok(!blob.includes("100.00")); // el monto de la fila con fecha mala no se filtra
  assert.ok(!blob.includes("DESC SYNTHETIC"));
  // Cada error es solo {fila, motivo}.
  for (const e of r.errores) assert.deepEqual(Object.keys(e).sort(), ["fila", "motivo"]);
});
