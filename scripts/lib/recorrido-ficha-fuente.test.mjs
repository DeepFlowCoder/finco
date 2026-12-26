// tanda: lenta
// A new card in an empty household: the form asks where the figures come from once, and one pick saves balance,
// limit and minimum with that source; a figure's own source and statement date beat the shared pick. Intent and
// source: the approved ficha-fuente part. The real app answers over HTTP from a copy of the code tree and
// the ledger is the witness; everything is invented (`recorrido-hogar.mjs`).
// Run: node --test scripts/lib/recorrido-ficha-fuente.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

import { abrirInstalacion, newCardThroughForm, textoVisible } from "../../tests/herramientas/recorrido-hogar.mjs";
import { abrirLedgerLectura } from "./ledger.mjs";

const readLedger = (ledgerPath, sql) => {
  const h = abrirLedgerLectura(ledgerPath);
  try { return h.prepare(sql).all().map((x) => ({ ...x })); } finally { h.close(); }
};
const MARKS_SQL = "SELECT campo, fuente, verificado_en AS fecha FROM verificacion WHERE entidad = 'tarjeta' AND etiqueta = ? AND campo IN ('saldo', 'limite', 'pago_minimo') ORDER BY campo";

test("ficha-fuente · a new card with balance, limit and minimum saves after ONE source pick and the figures carry it", { timeout: 180000 }, async () => {
  const A = await abrirInstalacion({ hoy: "2026-02-03T18:00:00Z" });
  try {
    const figures = { "v.institucion": "bbva", "v.saldo": "8000", "v.limite": "30000", "v.pago-minimo": "400" };
    const r = await newCardThroughForm(A.web, { etiqueta: "Tarjeta Uno", ...figures }, { source: "portal" });
    assert.ok(r.pregunta, "the served form asks the source");
    assert.doesNotMatch(r.pregunta, /selected/, "nothing preselected");
    const unanswered = textoVisible(r.sinElegir.cuerpo);
    assert.match(unanswered, /No se guardó nada Hay 1 cosa que arreglar/);
    assert.doesNotMatch(r.sinElegir.cuerpo, /name="f\./, "blocked once, not one picker per figure");
    assert.ok(r.ok, `${r.paso}: ${textoVisible(r.respuesta.cuerpo).slice(0, 400)}`);
    assert.deepEqual(readLedger(A.libro, "SELECT etiqueta, institucion, limite_centavos FROM tarjeta"), [{ etiqueta: "Tarjeta Uno", institucion: "bbva", limite_centavos: 3000000 }]);
    assert.deepEqual(readLedger(A.libro, MARKS_SQL.replace("?", "'Tarjeta Uno'")).map(({ campo, fuente }) => ({ campo, fuente })),
      [{ campo: "limite", fuente: "portal" }, { campo: "pago_minimo", fuente: "portal" }, { campo: "saldo", fuente: "portal" }]);

    // One figure keeps its own source and statement date; the rest keep the shared pick.
    const two = await newCardThroughForm(A.web, { etiqueta: "Tarjeta Dos", ...figures }, { source: "portal", overrides: { limite: "estado-de-cuenta" }, dates: { "estado-de-cuenta": "2026-01-31" } });
    assert.ok(two.ok, `${two.paso}: ${textoVisible(two.respuesta.cuerpo).slice(0, 400)}`);
    assert.deepEqual(readLedger(A.libro, MARKS_SQL.replace("?", "'Tarjeta Dos'")),
      [{ campo: "limite", fuente: "estado-de-cuenta", fecha: "2026-01-31" }, { campo: "pago_minimo", fuente: "portal", fecha: "2026-02-03" }, { campo: "saldo", fuente: "portal", fecha: "2026-02-03" }]);

    // The balance is picked «de memoria» BEFORE the save is rejected; the redrawn form must keep it, and only the
    // shared source (now the statement, with its date) changes. The ledger then holds two different sources.
    const three = await newCardThroughForm(A.web, { etiqueta: "Tarjeta Tres", ...figures }, { source: "portal", overrides: { saldo: "declarado" }, dates: { "estado-de-cuenta": "2026-01-31" }, switchTo: "estado-de-cuenta" });
    assert.ok(three.ok, `${three.paso}: ${textoVisible(three.respuesta.cuerpo).slice(0, 400)}`);
    assert.deepEqual(readLedger(A.libro, MARKS_SQL.replace("?", "'Tarjeta Tres'")),
      [{ campo: "limite", fuente: "estado-de-cuenta", fecha: "2026-01-31" }, { campo: "pago_minimo", fuente: "estado-de-cuenta", fecha: "2026-01-31" }, { campo: "saldo", fuente: "declarado", fecha: "2026-02-03" }]);
  } finally { await A.cerrarApp(); rmSync(A.dir, { recursive: true, force: true }); }
});
