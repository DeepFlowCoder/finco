// tanda: rapida
// FC-Entry 153: this household keeps what it sent to the parents' shared book as it was sent. Migration 0057's guards
// refuse deleting a row, changing what was sent, or taking a row back to «enviando»; only the book's answer moves it.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate } from "./ledger.mjs";
import { reservarGasto, guardarRespuestaDeGasto, reservarPago, guardarPagoConfirmado, guardarNoEsPago, leerPuente } from "./puente-disco.mjs";

const MIGRACIONES = fileURLToPath(new URL("../../db/migrations", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "fc-puente-disco-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const LIBRO = "b".repeat(32);
const EN = "2026-10-02T18:00:00Z";

// One migrated ledger for both tests: migrating takes most of this file's time, and each test uses its own rows.
const RUTA = join(dir, "ledger.sqlite");
{ const db = openLedger(RUTA); try { migrate(db, MIGRACIONES); } finally { db.close(); } }
const ledger = () => openLedger(RUTA);

test("a sent expense keeps what was sent: no delete, no other amount or send, never back to «enviando»", () => {
  const db = ledger();
  try {
    const r = reservarGasto(db, { linea_hash: "h1", libro: LIBRO, destino: "padres", centavos: 180000, en: EN });
    assert.equal(r.estado, "enviando");
    assert.equal(reservarGasto(db, { linea_hash: "h1", libro: LIBRO, destino: "padres", centavos: 180000, en: EN }).envio, r.envio, "a re-tap sends the same number");
    guardarRespuestaDeGasto(db, "h1", { gasto_id: 9, parte: 60000, estado: "anotado", en: EN });
    guardarRespuestaDeGasto(db, "h1", { gasto_id: 9, parte: 60000, estado: "en-duda", en: EN });
    assert.throws(() => db.prepare("DELETE FROM puente_gasto WHERE linea_hash = 'h1'").run(), /no se borra/);
    assert.throws(() => db.prepare("UPDATE puente_gasto SET centavos = 1 WHERE linea_hash = 'h1'").run(), /lo enviado no cambia/);
    assert.throws(() => db.prepare("UPDATE puente_gasto SET gasto_id = 10 WHERE linea_hash = 'h1'").run(), /lo enviado no cambia/);
    assert.throws(() => db.prepare("UPDATE puente_gasto SET estado = 'enviando', gasto_id = NULL, parte = NULL WHERE linea_hash = 'h1'").run(), /lo enviado no cambia/);
    assert.deepEqual({ ...leerPuente(db).gastos.get("h1") }, { linea_hash: "h1", libro: LIBRO, gasto_id: 9, destino: "padres", centavos: 180000, parte: 60000, estado: "en-duda", envio: r.envio, en: EN });
  } finally { db.close(); }
});

test("an answered transfer is final: «confirmado» and «no-es» never change, and «no-es» was sent nowhere", () => {
  const db = ledger();
  try {
    reservarPago(db, { linea_hash: "t1", libro: LIBRO, centavos: 60000, en: EN });
    guardarPagoConfirmado(db, "t1", { pago_id: 3, en: EN });
    assert.throws(() => db.prepare("UPDATE puente_pago SET pago_id = 4 WHERE linea_hash = 't1'").run(), /lo decidido no cambia/);
    guardarNoEsPago(db, { linea_hash: "t2", libro: LIBRO, centavos: 50000, en: EN });
    assert.equal(leerPuente(db).pagos.get("t2").envio, null);
    assert.throws(() => db.prepare("UPDATE puente_pago SET estado = 'confirmado', pago_id = 5 WHERE linea_hash = 't2'").run(), /lo decidido no cambia/);
    assert.throws(() => guardarNoEsPago(db, { linea_hash: "t1", libro: LIBRO, centavos: 60000, en: EN }), /UNIQUE|PRIMARY/);
    assert.throws(() => db.prepare("DELETE FROM puente_pago").run(), /no se borra/);
  } finally { db.close(); }
});
