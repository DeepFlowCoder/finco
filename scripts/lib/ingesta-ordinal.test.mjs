// ROJOS Parte A del GO ciclo-de-vida — ordinal en linea_hash + re-ingesta. Valores SINTÉTICOS.
// Correr: NODE_NO_WARNINGS=1 node --test scripts/lib/ingesta-ordinal.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { lineHash } from "./ingesta.mjs";
import { openLedger, migrate, insertEstado, insertTransacciones, contarTransacciones, estadoPorSha, borrarEstado } from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "..", "db", "migrations");

function dbConEstado() {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const id = insertEstado(db, { institucion: "sint", periodo: "2026-07", archivo: "f.csv", origen_sha256: "sha-A", formato: "csv", ingerido_en: "2026-08-05T00:00:00Z" });
  return { db, id };
}
// Dos movimientos GENUINAMENTE distintos pero idénticos en (fecha+desc+monto).
const idem = () => ({ fecha: "2026-07-19", descripcion: "CAFE SINTETICO", monto_centavos: -4550, moneda: "MXN", saldo_centavos: null });

test("lineHash: el ORDINAL cambia el hash (dos idénticos → hashes distintos)", () => {
  const f = idem();
  assert.notEqual(lineHash("sha", f, 0), lineHash("sha", f, 1), "ordinal distinto → hash distinto");
  assert.equal(lineHash("sha", f, 0), lineHash("sha", f, 0), "determinista con el mismo ordinal");
});

test("RA1 · dos movimientos idénticos en un archivo → 2 filas (hoy: 1)", () => {
  const { db, id } = dbConEstado();
  const nuevas = insertTransacciones(db, id, [idem(), idem()], "sha-A");
  assert.equal(nuevas, 2, "los idénticos se distinguen por ordinal");
  assert.equal(contarTransacciones(db, id), 2);
});

test("RA2 · re-insertar las MISMAS filas → 0 duplicados (idempotencia preservada)", () => {
  const { db, id } = dbConEstado();
  const filas = [idem(), idem(), { fecha: "2026-07-20", descripcion: "OTRO", monto_centavos: -100, moneda: "MXN", saldo_centavos: null }];
  assert.equal(insertTransacciones(db, id, filas, "sha-A"), 3);
  assert.equal(insertTransacciones(db, id, filas, "sha-A"), 0, "mismos ordinales → mismos hashes → 0 nuevos");
  assert.equal(contarTransacciones(db, id), 3);
});

test("RA1 · el ordinal se guarda como COLUMNA (auditable / detectar huecos)", () => {
  const { db, id } = dbConEstado();
  insertTransacciones(db, id, [idem(), idem()], "sha-A");
  const ords = db.prepare("SELECT ordinal FROM transaccion WHERE estado_id = ? ORDER BY ordinal").all(id).map((r) => r.ordinal);
  assert.deepEqual(ords, [0, 1]);
});

test("RA4 · borrarEstado elimina el estado y sus transacciones; estadoPorSha lo encuentra", () => {
  const { db, id } = dbConEstado();
  insertTransacciones(db, id, [idem(), idem()], "sha-A");
  const prev = estadoPorSha(db, "sha-A");
  assert.equal(prev.id, id);
  assert.equal(prev.filas, 2);
  const borradas = borrarEstado(db, id);
  assert.equal(borradas, 2);
  assert.equal(estadoPorSha(db, "sha-A"), null);
  assert.equal(contarTransacciones(db, id), 0);
});
