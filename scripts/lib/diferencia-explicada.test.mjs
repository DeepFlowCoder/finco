// The ingest command on invented American Express statements whose printed charges differ from their rows by 0, 2 and
// 60 cents. The ledger types both differences as explainable, one inside the Amex rounding tolerance and one outside
// it; the app learns how a load went only from the command's acknowledgement, so this test reads that acknowledgement
// the way the app does (`acuseDeIngesta`) and checks it agrees with the ledger. The CFO decides whether to load a statement
// unasked from the dry run alone, so the test also reads the dry run the way the CFO does (`verificacionDeSimulacion`).
// A statement whose summary loses the previous balance leaves §B10 nothing to type a difference with: inside the
// tolerance too, that difference is rejected and the ledger is never written, while the correction lane and the bank's
// CSV can still take it up.
// Synthetic statements under the system temp folder; no test reads `data/`.
// Run: node --test scripts/lib/diferencia-explicada.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

function ingerir(centavosDeMas, { anteriorIlegible = false, carril = [], csv = null } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "diferencia-explicada-"));
  try {
    const pdf = join(raiz, "amex.pdf");
    const db = join(raiz, "ledger.sqlite");
    writeFileSync(pdf, estadoAmex({ centavosDeMas, anteriorIlegible }));
    if (csv != null) { writeFileSync(join(raiz, "banco.csv"), csv); carril = [...carril, "--csv", join(raiz, "banco.csv")]; }
    const args = [INGESTA, "--file", pdf, "--institucion", "amex", "--periodo", "2026-01", "--db", db, ...carril];
    const seco = spawnSync(process.execPath, [...args, "--dry-run"], { encoding: "utf8" });
    const simulacion = { salio: seco.status === 0, verificacion: verificacionDeSimulacion(`${seco.stdout}${seco.stderr}`) };
    const r = spawnSync(process.execPath, args, { encoding: "utf8" });
    const salida = `${r.stdout}${r.stderr}`;
    const resultado = { status: r.status, salida, acuse: acuseDeIngesta(salida, r.status), libro: existsSync(db), aserciones: [], simulacion, seco: `${seco.stdout}${seco.stderr}` };
    if (!resultado.libro) return resultado;
    const h = new DatabaseSync(db, { readOnly: true });
    try {
      resultado.aserciones = h.prepare("SELECT veredicto_tipo, residual_centavos FROM asercion_saldo").all().map((x) => ({ ...x }));
      resultado.anteriores = h.prepare("SELECT saldo_anterior_centavos FROM asercion_saldo").all().map((x) => x.saldo_anterior_centavos);
      return resultado;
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

test("control: without the previous balance an exact Amex statement still enters as a plain match", () => {
  const r = ingerir(0, { anteriorIlegible: true });
  assert.equal(r.status, 0, r.salida);
  assert.equal(r.acuse.verificacion, "cuadra", r.salida);
  assert.deepEqual(r.aserciones, [{ veredicto_tipo: null, residual_centavos: null }]);
  assert.deepEqual(r.anteriores, [null], "the summary lost the previous balance");
});

test("without the previous balance §B10 cannot type 2 cents: the ingest rejects the statement, writes no ledger, and its dry run makes the CFO wait", () => {
  const r = ingerir(2, { anteriorIlegible: true });
  assert.equal(r.status, 1, r.salida);
  assert.deepEqual(r.acuse, { ok: false, filas_nuevas: null, motivo: "descuadre-contra-totales", verificacion: null }, r.salida);
  assert.equal(r.libro, false, r.salida);
  assert.match(r.seco, /BLOQUEA \[totales-incompletos\]/);
  assert.deepEqual(juzgarCarga({ via: "pegar", simulacion: r.simulacion }), { hace: false, motivo: "casi-cuadra" }, r.seco);
});

test("the correction lane takes up the 2 cents §B10 cannot type instead of refusing them as an exact match", () => {
  // The lane the «Corregir» screen's automatic button runs. An Amex statement prints no running balance, so the lane
  // finds nothing to accuse and refuses for that reason, never because the statement already matches.
  const r = ingerir(2, { anteriorIlegible: true, carril: ["--doble-lectura", "--tercer-lector", "--reconstruir"] });
  assert.equal(r.status, 1, r.salida);
  assert.equal(r.acuse.motivo, "sin-cadena-que-acuse", r.salida);
  assert.equal(r.libro, false, r.salida);
});

test("the bank's CSV resolves the 2 cents §B10 cannot type, and the statement then enters as an exact match", () => {
  // The CSV reads the first purchase 2 cents above the statement's row, which is what its printed charges imply.
  const r = ingerir(2, { anteriorIlegible: true, csv: "Fecha,Descripción,Importe\n2026-01-16,x,800.02\n2026-01-16,x,450.50\n2026-01-09,x,-2000.00\n" });
  assert.equal(r.status, 0, r.salida);
  assert.match(r.salida, /csv del banco: 1 importe\(s\) corregido\(s\)/);
  assert.equal(r.acuse.verificacion, "cuadra", r.salida);
  assert.deepEqual(r.aserciones, [{ veredicto_tipo: null, residual_centavos: null }]);
});
