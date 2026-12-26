// tanda: lenta
// A new card in a household that starts empty: the form asks where the figures come from once, and one pick
// saves balance, limit and minimum with that source. Intent and source: FINC-218's approved part ficha-fuente
// («La ficha de tarjeta pregunta la fuente una vez, antes de Simular»). The real app answers over HTTP from a
// copy of the code tree and the ledger is the witness; everything is invented (`recorrido-hogar.mjs`).
// Correr: node --test scripts/lib/recorrido-ficha-fuente.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { abrirInstalacion, altaDeFichaDeUnaFuente, textoVisible } from "../../tests/herramientas/recorrido-hogar.mjs";

const leer = (libro, sql) => {
  const h = new DatabaseSync(libro, { readOnly: true });
  try { return h.prepare(sql).all().map((x) => ({ ...x })); } finally { h.close(); }
};

test("ficha-fuente · una tarjeta nueva con saldo, límite y mínimo se guarda tras UNA elección de fuente, y los datos la llevan", { timeout: 120000 }, async () => {
  const A = await abrirInstalacion({ hoy: "2026-02-03T18:00:00Z" });
  try {
    const r = await altaDeFichaDeUnaFuente(A.web, "tarjeta", { etiqueta: "Tarjeta Uno", "v.institucion": "bbva", "v.saldo": "8000", "v.limite": "30000", "v.pago-minimo": "400" }, "portal");
    assert.ok(r.pregunta, "la ficha nueva pregunta la fuente arriba");
    assert.doesNotMatch(r.pregunta, /selected/, "nada preseleccionado");
    // Sin elegir: se rechaza UNA vez, en la pregunta compartida; no hay seis «De dónde».
    const sin = textoVisible(r.sinFuente.cuerpo);
    assert.match(sin, /No se guardó nada Hay 1 cosa que arreglar/);
    assert.doesNotMatch(r.sinFuente.cuerpo, /name="f\./);
    assert.ok(r.ok, `${r.paso}: ${textoVisible(r.respuesta.cuerpo).slice(0, 400)}`);
    assert.deepEqual(leer(A.libro, "SELECT etiqueta, institucion, limite_centavos FROM tarjeta"), [{ etiqueta: "Tarjeta Uno", institucion: "bbva", limite_centavos: 3000000 }]);
    assert.deepEqual(leer(A.libro, "SELECT campo, fuente FROM verificacion WHERE entidad = 'tarjeta' AND etiqueta = 'Tarjeta Uno' AND campo IN ('saldo', 'limite', 'pago_minimo') ORDER BY campo"),
      [{ campo: "limite", fuente: "portal" }, { campo: "pago_minimo", fuente: "portal" }, { campo: "saldo", fuente: "portal" }]);
  } finally { await A.cerrarApp(); rmSync(A.dir, { recursive: true, force: true }); }
});
