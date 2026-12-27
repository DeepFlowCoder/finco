// What the two correction lanes of `ingesta-pdf` refuse once they have read a month that does not
// balance: the §DL lane (`--doble-lectura`, `--corregir`) ends in «Cero cambios» and the `--manual` lane
// in «NADA se escribió», as the headers of `scripts/lib/ingesta-pdf/carril-dl.mjs` and `carril-manual.mjs`
// promise. Each refusal names its reason, the row, source, field or direction the refusal carries (the
// fields the JSDoc of `planDeCorreccion` and `planDeCorreccionManual` names), its gloss, and exits with
// its own code; no ledger is left behind.
// The statement is the invented misread-amount month of `tests/fixtures/pdf-estado/`, turned into a PDF
// under the system temp folder; no test reads `data/`.
// Run: node --test scripts/lib/ingesta-pdf-carriles-rechazos.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GLOSAS_DE_CORRECCION } from "./correccion-fila.mjs";
import { GLOSAS_DE_MANUAL } from "./correccion-manual.mjs";
import { GLOSAS_DE_SEGUNDA_LECTURA } from "./segunda-lectura.mjs";
import { aPdf, leerFixture } from "../../tests/herramientas/recorrido-estados.mjs";

const INGESTA = join(dirname(fileURLToPath(import.meta.url)), "..", "ingesta-pdf.mjs");
// The misread amount sits on row p2:4, the one row the running-balance chain accuses; p2:2 is a sound row.
const ACUSADA = "p2:4";
const SANA = "p2:2";

const raiz = mkdtempSync(join(tmpdir(), "ingesta-carriles-rechazos-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
const PDF = join(raiz, "estado.pdf");
writeFileSync(PDF, aPdf(leerFixture("estado-santander-debito-mal-leido.xhtml")));

let n = 0;
function correr(banderas, stdin = "") {
  const db = join(raiz, `ledger-${++n}.sqlite`);
  const r = spawnSync(process.execPath, [INGESTA, "--file", PDF, "--institucion", "banco-sint", "--perfil", "santander-débito",
    "--periodo", "2026-01", ...banderas, "--db", db], { encoding: "utf8", input: stdin });
  return { status: r.status, stderr: r.stderr, salida: `${r.stdout}${r.stderr}`, conLibro: existsSync(db) };
}

const linea = (texto) => new RegExp(`^${texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m");

const DL = [
  ["a second reading without --ocr", ["--dry-run", "--doble-lectura"], 1,
    `ingesta-pdf: RECHAZADO — [segunda-lectura-imposible] segundo-lector-seria-el-mismo — ${GLOSAS_DE_SEGUNDA_LECTURA["segundo-lector-seria-el-mismo"]}. Cero cambios.`],
  ["a correction without --motivo", ["--dry-run", "--corregir", `${ACUSADA}=2300.00`], 2,
    `ingesta-pdf: RECHAZADO — [motivo-obligatorio] — ${GLOSAS_DE_CORRECCION["motivo-obligatorio"]}. Cero cambios.`],
  ["a correction from a source it does not know", ["--dry-run", "--corregir", `${ACUSADA}=2300.00`, "--motivo", "papel", "--fuente", "memoria"], 1,
    `ingesta-pdf: RECHAZADO — [fuente-desconocida] ('memoria') — ${GLOSAS_DE_CORRECCION["fuente-desconocida"]}. Cero cambios.`],
  ["a correction of a row the chain does not accuse", ["--dry-run", "--corregir", `${SANA}=1.00`, "--motivo", "papel", "--fuente", "estado-de-cuenta"], 1,
    `ingesta-pdf: RECHAZADO — [fila-no-acusada] en '${SANA}' — ${GLOSAS_DE_CORRECCION["fila-no-acusada"]}. Cero cambios.`],
];

for (const [caso, banderas, codigo, esperada] of DL) {
  test(`the §DL lane refuses ${caso}: exit ${codigo}, reason and gloss on stderr, no ledger`, () => {
    const r = correr(banderas);
    assert.equal(r.status, codigo, r.salida);
    assert.match(r.stderr, linea(esperada));
    assert.equal(r.conLibro, false, "a refusal creates no ledger");
  });
}

// The answers typed at the `--manual` prompts: a cause number, then that cause's questions, then ENTER.
const MANUAL = [
  ["a row that is neither read nor lost", `5\np9:99\n\n`,
    `ingesta-pdf: RECHAZADO — [fila-inexistente] en 'p9:99' — ${GLOSAS_DE_MANUAL["fila-inexistente"]}. NADA se escribió.`],
  ["a lost row with a direction that is neither charge nor payment", `1\n2026-01-12\nTIENDA SINTETICA\n300.00\nretiro\n\n`,
    `ingesta-pdf: RECHAZADO — [direccion-desconocida] ('retiro') — ${GLOSAS_DE_MANUAL["direccion-desconocida"]}. NADA se escribió.`],
  ["a balance assertion on a field it does not know", `4\nsaldo_medio\n100.00\n\n`,
    `ingesta-pdf: RECHAZADO — [campo-de-asercion-desconocido] ('saldo_medio') — ${GLOSAS_DE_MANUAL["campo-de-asercion-desconocido"]}. NADA se escribió.`],
];

for (const [caso, stdin, esperada] of MANUAL) {
  test(`the --manual lane refuses ${caso}: exit 1, reason and gloss on stderr, no ledger`, () => {
    const r = correr(["--manual"], stdin);
    assert.equal(r.status, 1, r.salida);
    assert.match(r.stderr, linea(esperada));
    assert.equal(r.conLibro, false, "a refusal creates no ledger");
  });
}
