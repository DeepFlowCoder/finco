// The ingest command on invented American Express statements whose printed charges differ from their rows by 0, 2 and
// 60 cents. The ledger types both differences as explainable, one inside the Amex rounding tolerance and one outside
// it; the app learns how a load went only from the command's acknowledgement, so this test reads that acknowledgement
// the way the app does (`acuseDeIngesta`) and checks it agrees with the ledger. The CFO decides whether to load a statement
// unasked from the dry run alone, so the test also reads the dry run the way the CFO does (`verificacionDeSimulacion`).
// Synthetic statements under the system temp folder; no test reads `data/`.
// Run: node --test scripts/lib/diferencia-explicada.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { acuseDeIngesta, verificacionDeSimulacion } from "./acuse-ingesta.mjs";
import { juzgarCarga } from "./cfo-actos.mjs";
import { PERFILES } from "./pdf-estado.mjs";
import { estadoAmex } from "../../tests/herramientas/recorrido-estados.mjs";

const INGESTA = join(dirname(fileURLToPath(import.meta.url)), "..", "ingesta-pdf.mjs");

function ingerir(centavosDeMas) {
  const raiz = mkdtempSync(join(tmpdir(), "diferencia-explicada-"));
  try {
    const pdf = join(raiz, "amex.pdf");
    const db = join(raiz, "ledger.sqlite");
    writeFileSync(pdf, estadoAmex({ centavosDeMas }));
    const args = [INGESTA, "--file", pdf, "--institucion", "amex", "--periodo", "2026-01", "--db", db];
    const seco = spawnSync(process.execPath, [...args, "--dry-run"], { encoding: "utf8" });
    const simulacion = { salio: seco.status === 0, verificacion: verificacionDeSimulacion(`${seco.stdout}${seco.stderr}`) };
    const r = spawnSync(process.execPath, args, { encoding: "utf8" });
    const salida = `${r.stdout}${r.stderr}`;
    const h = new DatabaseSync(db, { readOnly: true });
    try {
      const aserciones = h.prepare("SELECT veredicto_tipo, residual_centavos FROM asercion_saldo").all().map((x) => ({ ...x }));
      return { status: r.status, salida, acuse: acuseDeIngesta(salida, r.status), aserciones, simulacion, seco: `${seco.stdout}${seco.stderr}` };
    } finally { h.close(); }
  } finally { rmSync(raiz, { recursive: true, force: true }); }
}

test("control: 2 cents fall inside the Amex rounding tolerance and 60 cents outside it", () => {
  const tolerancia = PERFILES.amex.tolerancia_centavos;
  assert.ok(tolerancia >= 2 && tolerancia < 60, `tolerancia_centavos = ${tolerancia}`);
});

test("an exact Amex statement enters as a plain match, and its dry run lets the CFO load it unasked", () => {
  const r = ingerir(0);
  assert.equal(r.status, 0, r.salida);
  assert.equal(r.acuse.verificacion, "cuadra", r.salida);
  assert.deepEqual(r.aserciones, [{ veredicto_tipo: null, residual_centavos: null }]);
  assert.deepEqual(juzgarCarga({ via: "pegar", simulacion: r.simulacion }), { hace: true, motivo: null }, r.seco);
});

for (const centavos of [2, 60]) {
  test(`an Amex statement off by ${centavos} cents enters typed, its acknowledgement says explained and its dry run makes the CFO wait`, () => {
    const r = ingerir(centavos);
    assert.equal(r.status, 0, r.salida);
    assert.deepEqual(r.aserciones, [{ veredicto_tipo: "descuadre-explicable", residual_centavos: centavos }]);
    assert.equal(r.acuse.verificacion, "explicable", r.salida);
    assert.deepEqual(juzgarCarga({ via: "pegar", simulacion: r.simulacion }), { hace: false, motivo: "casi-cuadra" }, r.seco);
  });
}
