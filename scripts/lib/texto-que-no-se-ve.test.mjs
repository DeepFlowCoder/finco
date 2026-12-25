// Intent: the maintainer's approved plan "avisar cuando un PDF dice algo que no se ve" (option 2): a statement whose text
// layer holds words the page does not draw does not load by itself. Three poppler probes run right after pdftotext
// (invisible text, words with no ink, words outside the CropBox); a hit throws `texto-que-no-se-ve` with the count and
// nothing else; the OCR read renders the CropBox, so it reads what a viewer shows.
// Every PDF here is invented: `tests/herramientas/pdf-texto-oculto.mjs` hides one extra row in finco's synthetic BBVA
// statement, and the no-false-alarm test draws each synthetic fixture statement as a text PDF.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { variantes } from "../../tests/herramientas/pdf-texto-oculto.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { pdfSinPermisoDeCopiar } from "../../tests/herramientas/pdf-sin-copiar.mjs";
import { textoQueNoSeVe } from "./texto-que-no-se-ve.mjs";
import { extraerPaginas } from "./extraer-paginas.mjs";
import { porQueNoSePudo } from "./nombres-del-hogar.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURES = join(RAIZ, "tests", "fixtures", "pdf-estado");

const SIN_TESSERACT = spawnSync("tesseract", ["--version"]).error ? "tesseract is not installed" : false;

let work;
const pdfs = {};
before(() => {
  work = mkdtempSync(join(tmpdir(), "fc-texto-oculto-"));
  for (const [nombre, bytes] of Object.entries(variantes())) { pdfs[nombre] = join(work, `${nombre}.pdf`); writeFileSync(pdfs[nombre], bytes); }
});
after(() => rmSync(work, { recursive: true, force: true }));

const veredicto = (nombre) => textoQueNoSeVe(pdfs[nombre], execFileSync("pdftotext", ["-bbox-layout", pdfs[nombre], "-"], { encoding: "utf8" }));

// Each probe against the variants only it is meant to catch. B-* hide ONE extra row of 6 words; A-* hide a whole page of text.
const POR_SONDA = [
  ["invisibles", ["A-3Tr", "A-7Tr", "B-3Tr", "B-forma-3Tr"]],
  ["sinTinta", ["B-blanco", "B-tapado", "B-recorte", "B-alfa0", "B-mismo-color", "B-diminuto", "B-minusculo"]],
  ["fuera", ["B-fuera-del-recorte"]],
];
for (const [sonda, nombres] of POR_SONDA) {
  for (const nombre of nombres) {
    test(`the ${sonda} probe rejects ${nombre}`, () => {
      const v = veredicto(nombre);
      assert.ok(v[sonda] > 0, JSON.stringify(v));
    });
  }
}

test("the same statement with the row drawn plainly shows nothing hidden", () => {
  assert.deepEqual(veredicto("B-control"), { palabras: 0, invisibles: 0, sinTinta: 0, fuera: 0 });
});

test("the hidden row of a 6-word variant counts 6 words, not characters", () => {
  assert.equal(veredicto("B-3Tr").invisibles, 6);
  assert.equal(veredicto("B-fuera-del-recorte").fuera, 6);
});

test("no fixture statement, drawn as a text PDF, gets a hit", () => {
  const lista = readdirSync(FIXTURES).filter((f) => f.endsWith(".xhtml")).sort();
  const dir = mkdtempSync(join(work, "fixtures-"));
  let revisados = 0;
  const conHit = [];
  for (const f of lista) {
    const pdf = join(dir, `${f}.pdf`);
    writeFileSync(pdf, pdfDeTexto(parseFixture(readFileSync(join(FIXTURES, f), "utf8")), { conRayas: false }));
    const xhtml = execFileSync("pdftotext", ["-bbox-layout", pdf, "-"], { encoding: "utf8" });
    if (!/<word /.test(xhtml)) continue;
    revisados++;
    if (textoQueNoSeVe(pdf, xhtml).palabras > 0) conHit.push(f);
  }
  assert.ok(revisados >= 50, `only ${revisados} fixtures had a text layer: the test would prove little`);
  assert.deepEqual(conHit, []);
});

// A statement whose permissions forbid copying makes pdftohtml print no text unless it is told `-nodrm`: both reads
// would then agree on zero and hidden text would pass.
test("hidden text in a copy-restricted statement is still found", () => {
  const archivo = join(work, "sin-copiar.pdf");
  writeFileSync(archivo, pdfSinPermisoDeCopiar("Invented hidden words here", { invisible: true }));
  assert.match(execFileSync("pdfinfo", [archivo], { encoding: "utf8" }), /copy:no/);
  const xhtml = execFileSync("pdftotext", ["-bbox-layout", archivo, "-"], { encoding: "utf8" });
  assert.equal(textoQueNoSeVe(archivo, xhtml).invisibles, 4);
  writeFileSync(archivo, pdfSinPermisoDeCopiar("Invented visible words here"));
  assert.equal(textoQueNoSeVe(archivo, execFileSync("pdftotext", ["-bbox-layout", archivo, "-"], { encoding: "utf8" })).palabras, 0);
});

test("extraerPaginas stops a statement with hidden text, naming a count and no word, amount or path", () => {
  assert.throws(() => extraerPaginas(pdfs["B-3Tr"]), (e) => {
    assert.equal(e.codigo, "texto-que-no-se-ve");
    assert.match(e.message, /al menos 6 palabra\(s\)/);
    assert.doesNotMatch(e.message, /OCULTO|40\.00|fc-texto-oculto|\.pdf/);
    return true;
  });
  assert.ok(extraerPaginas(pdfs["B-control"]).length >= 1);
});

test("ingesta-pdf exits 1 with the motive and the count, and prints nothing of the hidden row", () => {
  const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "ingesta-pdf.mjs"), "--file", pdfs["B-3Tr"], "--institucion", "bbva", "--periodo", "2026-01", "--dry-run"], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(r.status, 1, r.stderr);
  const salida = `${r.stdout}${r.stderr}`;
  assert.match(salida, /\[texto-que-no-se-ve\] el texto del PDF trae al menos 6 palabra\(s\) que la página no dibuja/);
  assert.match(salida, /--ocr/);
  assert.doesNotMatch(salida, /OCULTO|40\.00|fc-texto-oculto|B-3Tr/);
});

test("without pdftohtml the check fails closed instead of letting the statement through", () => {
  const dir = join(work, "sin-pdftohtml");
  mkdirSync(dir);
  for (const r of ["pdftotext", "pdftoppm", "pdfinfo"]) symlinkSync(execFileSync("which", [r], { encoding: "utf8" }).trim(), join(dir, r));
  const antes = process.env.PATH;
  process.env.PATH = dir;
  try {
    assert.throws(() => textoQueNoSeVe(pdfs["B-control"], "<page width=\"612\" height=\"792\"></page>"), (e) => e.codigo === "lector-de-pdf-ausente" && /pdftohtml/.test(e.message));
  } finally { process.env.PATH = antes; }
});

test("«Leer por OCR» is offered for this motive and Corregir is not", () => {
  const p = porQueNoSePudo("texto-que-no-se-ve");
  assert.equal(p.ocr, true);
  assert.notEqual(p.corregir, true);
  assert.match(p.porque, /no muestra/);
});

// The OCR read must render the CropBox: a viewer shows the CropBox, and a row that lies outside it is not what the person sees.
test("the OCR read of a statement renders the CropBox, so a row outside it is not read", { skip: SIN_TESSERACT }, () => {
  const palabras = extraerPaginas(pdfs["B-fuera-del-recorte"], { ocr: true, dpi: 300 }).flatMap((p) => p.palabras.map((w) => w.texto));
  assert.ok(palabras.length > 20, "the OCR read returned almost nothing: the test proves nothing");
  assert.ok(!palabras.some((t) => /OCULTO/i.test(t)), "the OCR read the row outside the CropBox");
});

test("the OCR read passes -cropbox to pdftoppm", { skip: SIN_TESSERACT }, () => {
  const dir = join(work, "pdftoppm-espia");
  mkdirSync(dir);
  const registro = join(dir, "args.txt");
  for (const r of ["pdftotext", "tesseract"]) symlinkSync(execFileSync("which", [r], { encoding: "utf8" }).trim(), join(dir, r));
  writeFileSync(join(dir, "pdftoppm"), `#!/bin/sh\ncase "$1" in -v) exit 0 ;; esac\necho "$@" > "${registro}"\nexit 1\n`);
  chmodSync(join(dir, "pdftoppm"), 0o755);
  const antes = process.env.PATH;
  process.env.PATH = `${dir}${delimiter}${antes}`;
  try {
    assert.throws(() => extraerPaginas(pdfs["B-control"], { ocr: true }), (e) => e.codigo === "ocr-fallo");
  } finally { process.env.PATH = antes; }
  assert.match(readFileSync(registro, "utf8"), /(^| )-cropbox( |$)/);
});
