// Tests of the OCR lane's caps against the real pdfinfo, pdftoppm and tesseract, from the task's intent: a PDF
// over the page, pixel or dpi cap must be refused BEFORE a page is rendered, with a named code, and a read must
// stop when the page images pass the byte budget. Documents are invented
// (tests/herramientas/pdf-de-forma.mjs); what a legitimate statement reads as is owned by extraer-paginas.test.mjs
// and the fixture suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extraerPaginas } from "./extraer-paginas.mjs";
import { binarioPresente } from "./extraer-paginas.mjs";
import { raizOcrDePrueba } from "../../tests/herramientas/ocr-temporal-ayuda.mjs";
import { TOPES_OCR } from "./tope-ocr.mjs";
import { pdfDeForma } from "../../tests/herramientas/pdf-de-forma.mjs";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const hay = ["pdfinfo", "pdftoppm", "tesseract"].every((b) => binarioPresente(b));
const opciones = { skip: hay ? false : "needs poppler and tesseract" };

/** A private TMPDIR for the run, so the folders the lane creates are the only ones in it. */
function conTmp(fn) {
  const base = mkdtempSync(join(tmpdir(), "fc-topes-"));
  const previo = process.env.TMPDIR;
  process.env.TMPDIR = base;
  try { return fn(base); } finally {
    if (previo === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previo;
    rmSync(base, { recursive: true, force: true });
  }
}
const quedan = (base) => (existsSync(raizOcrDePrueba(base)) ? readdirSync(raizOcrDePrueba(base)) : []);
const refusa = (fn) => { try { fn(); } catch (e) { return e; } assert.fail("it should have refused"); };

test("a PDF of more pages than the cap is refused by name and nothing is written", opciones, () => conTmp((base) => {
  const pdf = join(base, "muchas.pdf");
  writeFileSync(pdf, pdfDeForma({ paginas: TOPES_OCR.paginas + 1, ancho: 72, alto: 72 }));
  const e = refusa(() => extraerPaginas(pdf, { ocr: true }));
  assert.equal(e.codigo, "ocr-demasiadas-paginas");
  assert.deepEqual(quedan(base), [], "no folder, no image");
}));

test("a tiny PDF whose one page box is far above the pixel cap is refused before it is rendered", opciones, () => conTmp((base) => {
  const pdf = join(base, "gigante.pdf");
  writeFileSync(pdf, pdfDeForma({ ancho: 5000, alto: 5000 }));
  const antes = Date.now();
  const e = refusa(() => extraerPaginas(pdf, { ocr: true, dpi: 300 }));
  assert.equal(e.codigo, "ocr-pagina-demasiado-grande");
  assert.ok(Date.now() - antes < 5000, "it was measured, not rendered");
  assert.deepEqual(quedan(base), []);
}));

test("a Letter crop box over a 5000 x 5000 pt media box is refused: pdftoppm renders the media box", opciones, () => conTmp((base) => {
  const pdf = join(base, "caja.pdf");
  writeFileSync(pdf, pdfDeForma({ ancho: 5000, alto: 5000, cajaRecortada: { ancho: 612, alto: 792 } }));
  assert.equal(refusa(() => extraerPaginas(pdf, { ocr: true, dpi: 300 })).codigo, "ocr-pagina-demasiado-grande");
  assert.deepEqual(quedan(base), []);
}));

test("a dpi above the cap is refused by name on a legitimate page", opciones, () => conTmp((base) => {
  const pdf = join(base, "carta.pdf");
  writeFileSync(pdf, pdfDeForma({}));
  assert.equal(refusa(() => extraerPaginas(pdf, { ocr: true, dpi: TOPES_OCR.dpiMax + 1 })).codigo, "ocr-dpi-excesivo");
}));

test("the read stops at the page that passes the byte budget: pdftoppm is not run for the pages after it", opciones, () => conTmp((base) => {
  const pdf = join(base, "pesado.pdf");
  writeFileSync(pdf, pdfDeForma({ paginas: 6, imagen: { w: 600, h: 800 } }));
  // A pdftoppm in front of the real one on PATH that logs each page it is asked to render.
  const bin = join(base, "bin");
  const registro = join(base, "paginas.log");
  mkdirSync(bin);
  // Homebrew and distro packages put pdftoppm in different folders, so the wrapper execs the one PATH finds.
  const real = spawnSync("sh", ["-c", "command -v pdftoppm"], { encoding: "utf8" }).stdout.trim();
  assert.ok(real, "pdftoppm is on PATH");
  writeFileSync(join(bin, "pdftoppm"), `#!/bin/sh\ncase "$*" in *-singlefile*) echo "$*" >> '${registro}';; esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  let e;
  try { e = refusa(() => extraerPaginas(pdf, { ocr: true, dpi: 150, bytesMax: 200_000 })); } finally { process.env.PATH = path; }
  assert.equal(e.codigo, "ocr-demasiado-disco");
  const renders = readFileSync(registro, "utf8").trim().split("\n").length;
  assert.ok(renders >= 1 && renders <= 2, `pdftoppm ran for ${renders} of 6 pages: it stopped at the page that passed the budget`);
  assert.deepEqual(quedan(base), []);
}));

test("a 3-page statement image still reads page by page, in order, and leaves no folder", opciones, () => conTmp((base) => {
  const pdf = join(base, "tres.pdf");
  const r = spawnSync(process.execPath, [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"),
    join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-santander-debito-transferencia-detalle.xhtml"), pdf, "--imagen"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const paginas = extraerPaginas(pdf, { ocr: true });
  assert.deepEqual(paginas.map((p) => p.numero), [1, 2, 3]);
  for (const p of paginas) assert.ok(p.palabras.length > 5, `page ${p.numero} read words`);
  assert.deepEqual(quedan(base), []);
}));
