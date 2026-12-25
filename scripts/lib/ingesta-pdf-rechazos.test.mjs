// What `ingesta-pdf` refuses before it reads a statement's movements: a flag outside its list (the
// CLI flag allowlist rule of AGENTS.md), a missing or non-PDF file, flags that do not go together, an
// OCR engine it does not know, and a picture PDF read without --ocr. Each refusal exits with its own
// code, names its reason on stderr and leaves no ledger behind.
// Invented statements turned into PDFs under the system temp folder; no test reads `data/`.
// Run: node --test scripts/lib/ingesta-pdf-rechazos.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { aPdf, estadoDeImagen, leerFixture } from "../../tests/herramientas/recorrido-estados.mjs";

const INGESTA = join(dirname(fileURLToPath(import.meta.url)), "..", "ingesta-pdf.mjs");
const FIXTURE = "estado-santander-debito-sintetico.xhtml";

const raiz = mkdtempSync(join(tmpdir(), "ingesta-rechazos-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
const TEXTO = join(raiz, "estado.pdf");
const IMAGEN = join(raiz, "imagen.pdf");
const CSV = join(raiz, "estado.csv");
writeFileSync(TEXTO, aPdf(leerFixture(FIXTURE)));
writeFileSync(IMAGEN, estadoDeImagen(FIXTURE));
writeFileSync(CSV, "fecha,monto\n");

const CASOS = [
  ["a flag outside the list", ["--bogus", "1"], 2, /bandera no reconocida: --bogus\n {2}banderas válidas: .*--file /],
  ["a bare word", ["suelto"], 2, /argumento no reconocido: suelto/],
  ["no --file", ["--dry-run"], 2, /uso: --file <ruta>/],
  ["a file that is not a PDF", ["--file", CSV, "--dry-run"], 3, /formato 'csv' no soportado/],
  ["--detalle-json with --manual", ["--file", TEXTO, "--dry-run", "--detalle-json", "--manual"], 2, /\[contratos-json-mezclados\].*NADA se escribió/],
  ["--plan-json without --manual", ["--file", TEXTO, "--dry-run", "--plan-json"], 2, /\[plan-json-sin-manual\].*NADA se escribió/],
  ["--manual-modo with --plan-json", ["--file", TEXTO, "--manual", "--plan-json", "--manual-modo", "falta"], 2, /\[manual-modo-con-plan-json\].*NADA se escribió/],
  ["--escribir in the manual lane without --plan-json", ["--file", TEXTO, "--manual", "--escribir"], 2, /\[escribir-sin-plan-json\].*NADA se escribió/],
  ["an OCR engine it does not know", ["--file", TEXTO, "--dry-run", "--motor", "bogus"], 3, /\[motor-desconocido\] motor 'bogus'/],
  ["a second reading with an engine that has no second configuration", ["--file", TEXTO, "--dry-run", "--motor", "vision", "--doble-lectura"], 3, /\[doble-lectura-sin-traduccion\]/],
  ["a picture PDF without --ocr", ["--file", IMAGEN, "--dry-run", "--institucion", "santander-debito", "--periodo", "2026-01"], 1, /\[sin-capa-de-texto\][^\n]*\n.*Vuelve a correr con --ocr\./],
];

for (const [caso, banderas, codigo, motivo] of CASOS) {
  test(`ingesta-pdf refuses ${caso}: exit ${codigo}, the reason on stderr, no ledger`, () => {
    const db = join(raiz, `${codigo}-${banderas.join("").replace(/\W/g, "")}.sqlite`);
    const r = spawnSync(process.execPath, [INGESTA, ...banderas, "--db", db], { encoding: "utf8", input: "" });
    assert.equal(r.status, codigo, `${r.stdout}${r.stderr}`);
    assert.match(r.stderr, motivo);
    assert.equal(existsSync(db), false, "a refusal creates no ledger");
  });
}
