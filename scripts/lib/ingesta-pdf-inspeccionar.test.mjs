// `ingesta-pdf --inspeccionar`, the mode that profiles a new issuer: its header promises row shapes
// and counts only, never an amount, a description or a date. `--cadena` sweeps the running-balance
// chain and names a broken transition by its index and page; `--leer-corte` answers in yes/no bits.
// Invented statements turned into PDFs under the system temp folder; no test reads `data/`.
// Run: node --test scripts/lib/ingesta-pdf-inspeccionar.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { perfilesDisponibles } from "./pdf-estado.mjs";
import { parseFixture } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { aPdf, leerFixture } from "../../tests/herramientas/recorrido-estados.mjs";

const INGESTA = join(dirname(fileURLToPath(import.meta.url)), "..", "ingesta-pdf.mjs");

function inspeccionar(fixture, banderas = []) {
  const raiz = mkdtempSync(join(tmpdir(), "ingesta-inspeccionar-"));
  try {
    const pdf = join(raiz, "estado.pdf");
    const db = join(raiz, "ledger.sqlite");
    writeFileSync(pdf, aPdf(leerFixture(fixture)));
    const r = spawnSync(process.execPath, [INGESTA, "--file", pdf, "--inspeccionar", ...banderas, "--db", db], { encoding: "utf8" });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, conLibro: existsSync(db) };
  } finally { rmSync(raiz, { recursive: true, force: true }); }
}

test("--inspeccionar prints the page table and row shapes and none of the statement's words or amounts", () => {
  const fixture = "estado-santander-debito-sintetico.xhtml";
  const paginas = parseFixture(leerFixture(fixture));
  const r = inspeccionar(fixture);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.conLibro, false, "profiling writes no ledger");
  const lineas = r.stdout.split("\n");
  assert.equal(lineas[0], `ingesta-pdf --inspeccionar: ${paginas.length} página(s)`);
  paginas.forEach((_, i) => assert.match(r.stdout, new RegExp(`^ +${i + 1} +\\d+ +\\d+$`, "m"), "one row of words and rows per page"));
  assert.match(r.stdout, /^ +4 {2}TXT\|NUM\|TXT\|IMPORTE\|IMPORTE$/m, "the four movement rows share one shape");
  assert.ok(lineas.includes(`  perfiles disponibles   : ${perfilesDisponibles().join(", ")}`), r.stdout);
  const palabras = paginas.flatMap((pg) => pg.palabras.map((w) => w.texto)).filter((t) => t.length >= 4);
  assert.deepEqual(palabras.filter((t) => r.stdout.includes(t)), [], "no word of the statement reaches stdout");
});

test("--cadena on a statement whose running balance holds names no broken transition", () => {
  const r = inspeccionar("estado-santander-debito-sintetico.xhtml", ["--cadena"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.conLibro, false);
  assert.equal(r.stdout.match(/^ {4}filas 4 · transiciones 3 {3}H_A 3\/3 {3}H_B 0\/3 {3}veredicto saldo-segundo-importe$/gm)?.length, 3, r.stdout);
  assert.equal(r.stdout.match(/^ {4}H_A falla en: —$/gm)?.length, 3, "every transition holds on all three selectors");
  assert.doesNotMatch(r.stdout, /\d\.\d{2}/, "no amount reaches stdout");
});

test("--cadena names a broken running balance by transition and page, and --leer-corte answers in bits", () => {
  const r = inspeccionar("estado-santander-debito-mal-leido.xhtml", ["--cadena", "--leer-corte", "--declarado", "15"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.conLibro, false);
  assert.match(r.stdout, /^ {2}trae corte legible : no \[sin-etiqueta-de-corte\]$/m);
  assert.match(r.stdout, /^ {2}coincide con declarado : no \[documento-sin-corte\]$/m);
  assert.equal(r.stdout.match(/^ {2}escalón \d · /gm)?.length, 3, "three widening selectors");
  assert.equal(r.stdout.match(/^ {4}filas 4 · transiciones 3 {3}H_A 2\/3 {3}H_B 0\/3 {3}veredicto ninguna$/gm)?.length, 3, r.stdout);
  assert.equal(r.stdout.match(/^ {4}H_A falla en: 2\[p2\]$/gm)?.length, 3, "the misread amount breaks the second transition, on page 2");
  assert.doesNotMatch(r.stdout, /\d\.\d{2}/, "no amount reaches stdout");
});
