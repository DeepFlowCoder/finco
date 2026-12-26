// tanda: rapida
// The `--csv` flag of ingesta-pdf through the real CLI (FINC-321; intent: the captain's request on
// FINC-154 — attach the bank's CSV as a reference to resolve a rejected statement's difference, and
// write nothing if it does not resolve). Synthetic PDF built from the synthetic Santander credit
// fixture whose row p2:6 is read 300.00 over what the statement's totals imply; invented amounts.
//   node --test scripts/lib/csv-de-referencia-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const CLI = join(AQUI, "..", "ingesta-pdf.mjs");

const csv = (importes) => ["Fecha,Descripción,Importe",
  ...[["2026-01-05", importes[0]], ["2026-01-09", importes[1]], ["2026-01-12", importes[2]], ["2026-01-20", importes[3]]]
    .map(([f, i]) => `${f},x,${i}`)].join("\n");

function correr(csvTexto, extra = []) {
  const tmp = mkdtempSync(join(tmpdir(), "csv-referencia-"));
  try {
    const pdf = join(tmp, "e.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(readFileSync(join(FIX, "estado-santander-credito-mal-leido.xhtml"), "utf8"))));
    const archivo = join(tmp, "banco.csv");
    writeFileSync(archivo, csvTexto);
    const db = join(tmp, "ledger.sqlite");
    const r = spawnSync(process.execPath, [CLI, "--file", pdf, "--institucion", "santander/likeu", "--periodo", "2026-01",
      "--db", db, "--csv", archivo, ...extra], { encoding: "utf8", cwd: tmp });
    const filas = existsSync(db) ? (() => { const h = new DatabaseSync(db, { readOnly: true });
      try { return h.prepare("SELECT monto_centavos FROM transaccion ORDER BY id").all().map((x) => x.monto_centavos); } catch { return []; } finally { h.close(); } })() : [];
    const huella = join(tmp, "correcciones-de-fila.log");
    return { status: r.status, salida: `${r.stdout}${r.stderr}`, filas, huella: existsSync(huella) ? readFileSync(huella, "utf8") : "" };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

test("the bank's CSV corrects the misread row, the month reconciles exactly and the correction leaves a trail without the amount", () => {
  const r = correr(csv(["1000.00", "2500.00", "300.00", "-4000.00"]));
  assert.equal(r.status, 0, r.salida);
  assert.match(r.salida, /csv del banco: 1 importe\(s\) corregido\(s\)/);
  assert.deepEqual(r.filas, [-100000, -250000, -30000, 400000]);
  assert.match(r.huella, /"decidido_por":"csv-del-banco"/);
  assert.match(r.huella, /"cuadre":"exacto"/);
  assert.ok(!r.huella.includes("2500") && !r.huella.includes("250000"), "the trail never carries the amount");
});

test("a CSV whose amount does not reconcile the month is refused by name and nothing is written", () => {
  const r = correr(csv(["1000.00", "2600.00", "300.00", "-4000.00"]));
  assert.equal(r.status, 1, r.salida);
  assert.match(r.salida, /\[sigue-sin-cuadrar\]/);
  assert.deepEqual(r.filas, []);
  assert.equal(r.huella, "");
});

test("a CSV from another month is refused by name and nothing is written", () => {
  const r = correr("Fecha,Descripción,Importe\n2020-03-01,x,5.00");
  assert.equal(r.status, 1, r.salida);
  assert.match(r.salida, /\[csv-sin-filas-del-mes\]/);
  assert.deepEqual(r.filas, []);
});
