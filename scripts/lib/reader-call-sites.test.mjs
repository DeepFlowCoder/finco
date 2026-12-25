// Every place finco starts a PDF reader stops on a statement the reader never finishes, and a statement load the
// app kills takes its reader with it.
// Intent: the maintainer's approved plan for the PDF readers asks that every reader call go through one helper with a
// deadline, SIGKILL and an output cap, that a reader not outlive its parent, and that a test show each call
// stopping on a PDF that never finishes, failing once the bound is removed.
// SYNTHETIC: the household is a temporary folder of invented files, and the readers are stand-ins on PATH that
// answer their version probe and then never finish, the way a reader stuck on a damaged statement behaves. A call
// that only starts once an earlier reader has answered gets that earlier reader as a stand-in that answers with what
// the call needs to go on (a one-page statement's page count and boxes, its page image, or nothing at all), and its test names the reader that must be the one stopped.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CWD_DE_PRUEBA } from "../../tests/herramientas/hogar-de-prueba.mjs";
import { binarioPresente, extraerPaginas, idiomasTesseract, leerRecortes } from "./extraer-paginas.mjs";
import { medirPdf } from "./documentos-disco.mjs";
import { terminacionesDelPdf, textoDePdf } from "./terminaciones-disco.mjs";
import { auditarCajas, inspeccionarCajas } from "./cajas-pdf.mjs";
import { textoQueNoSeVe } from "./texto-que-no-se-ve.mjs";
import { insumosDeCobertura } from "./cobertura-disco.mjs";
import { pngDeRenglon } from "./acciones/recorte.mjs";
import { cancelarEjecuciones, correr } from "./verificar-receptor.mjs";
import { migrate, openLedger } from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const READERS = ["pdftotext", "pdftohtml", "pdfinfo", "pdftoppm", "tesseract"];
// The deadline is all the time a stand-in has to start and then answer a probe, write its page or record its pid. On a
// loaded machine a stand-in killed before that sends the call down another path or leaves no proof that it ran, and
// no wait in the test can reach into a synchronous call to prevent it. Each stand-in that hangs costs the file this long.
const DEADLINE_MS = 2_000;
// Far under the stand-ins' 600 s sleep, and far over the few deadlines one call meets, CLIs starting under load included.
const STOPPED_WITHIN_MS = 60_000;
const LIMIT = { timeout: 3 * STOPPED_WITHIN_MS };

let work;
let pids;
const saved = {};

/** What a stand-in that answers prints or writes: a one-page Letter statement's measures and page image, or nothing. */
const ANSWERS = {
  // Prints nothing and succeeds: the check of a statement's text counts no words or boxes and goes on to its next reader.
  quiet: [],
  // `pdfinfo <file>` prints the page count and `pdfinfo -box -f 1 -l N <file>` each page's boxes; the OCR lane measures
  // with both before it renders a page.
  measures: [
    'case "$1" in',
    '  -box) echo "Page    1 MediaBox:     0.00     0.00   612.00   792.00" ;;',
    '  *) echo "Pages:          1" ;;',
    "esac",
  ],
  // pdftoppm's last argument is the prefix of the pages it writes: `<prefix>.png` with `-singlefile`, the way the OCR
  // lane renders one page per call, and `<prefix>-1.png` for page 1 without it, the way identification renders.
  page: [
    "for last; do :; done",
    'case " $* " in *" -singlefile "*) : > "$last.png" ;; *) : > "$last-1.png" ;; esac',
  ],
};

/**
 * A stand-in reader: answers the probes finco sends, then answers the call when told to, or else records its pid and
 * name and never finishes.
 */
function standIn(dir, name, { probes = true, answer = null } = {}) {
  const lines = ["#!/bin/sh"];
  if (probes) lines.push('case "$1" in -v|--version) echo "stand-in" >&2; exit 0 ;; --list-langs) printf \'List of available languages (1):\\nspa\\n\'; exit 0 ;; esac');
  if (answer) lines.push(...ANSWERS[answer], "exit 0");
  lines.push(`echo "$$ ${name}" >> "$FC_STANDIN_PIDS"`, "exec /bin/sleep 600");
  const path = join(dir, name);
  writeFileSync(path, `${lines.join("\n")}\n`);
  chmodSync(path, 0o755);
  return path;
}

function folderOfStandIns(name, options = {}) {
  const dir = join(work, name);
  mkdirSync(dir);
  for (const r of READERS) standIn(dir, r, options[r] ?? options.all ?? {});
  return dir;
}

const standInsThatHung = () => existsSync(pids) ? readFileSync(pids, "utf8").split("\n").filter(Boolean).map((l) => l.split(" ")) : [];
const recorded = () => standInsThatHung().map(([pid]) => Number(pid));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function waitUntil(holds, withinMs) {
  const t = Date.now();
  while (!holds() && Date.now() - t < withinMs) await new Promise((ok) => setTimeout(ok, 25));
}

function useReaders(dir) {
  rmSync(pids, { force: true });
  process.env.PATH = `${dir}${delimiter}${saved.PATH}`;
}

/**
 * Runs `call`, and checks it returned in time, that a stand-in really ran, and that none is left running. With
 * `reader`, the stand-in that was stopped must be that one alone: a call that stopped at an earlier reader never
 * reached the one the test is about, and would stay green with that reader's bound removed.
 */
function stopsInTime(call, reader) {
  const t = Date.now();
  const out = call();
  const ms = Date.now() - t;
  assert.ok(ms < STOPPED_WITHIN_MS, `the call took ${ms} ms`);
  assert.ok(recorded().length > 0, "no stand-in reader ran: the test proves nothing");
  if (reader) assert.deepEqual(standInsThatHung().map(([, name]) => name), [reader], `the call did not stop at ${reader}`);
  assert.deepEqual(recorded().filter(alive), [], "a reader is still running");
  return out;
}

function invented(dir, name = "estado-inventado.pdf") {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, "%PDF-1.4\n% invented statement for a reader that never finishes\n");
  return path;
}

let hanging;
let rasterHangs;
let rasterThenHang;
let mute;
let visionBin;
let statement;

before(() => {
  work = mkdtempSync(join(tmpdir(), "fc-reader-call-sites-"));
  pids = join(work, "pids");
  for (const k of ["PATH", "FC_READER_TIMEOUT_MS", "FC_STANDIN_PIDS", "FC_VISION_BIN"]) saved[k] = process.env[k];
  process.env.FC_READER_TIMEOUT_MS = String(DEADLINE_MS);
  process.env.FC_STANDIN_PIDS = pids;
  hanging = folderOfStandIns("hanging");
  rasterHangs = folderOfStandIns("raster-hangs", { pdfinfo: { answer: "measures" } });
  rasterThenHang = folderOfStandIns("raster-then-hang", { pdfinfo: { answer: "measures" }, pdftoppm: { answer: "page" } });
  mute = folderOfStandIns("mute", { all: { probes: false } });
  visionBin = standIn(work, "vision-ocr");
  statement = invented(join(work, "documentos"));
});

after(() => {
  for (const pid of recorded().filter(alive)) process.kill(pid, "SIGKILL");
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  rmSync(work, { recursive: true, force: true });
});

test("the text layer of a statement (pdftotext -bbox-layout) stops with its own reason", LIMIT, () => {
  useReaders(hanging);
  const e = stopsInTime(() => { try { extraerPaginas(statement); } catch (err) { return err; } });
  assert.equal(e?.codigo, "pdftotext-tiempo-agotado");
  assert.ok(!e.message.includes(statement), "the message names the statement's path");
});

test("the OCR raster (pdftoppm) of a whole statement stops", LIMIT, () => {
  useReaders(rasterHangs);
  const e = stopsInTime(() => { try { extraerPaginas(statement, { ocr: true }); } catch (err) { return err; } }, "pdftoppm");
  assert.equal(e?.codigo, "ocr-tiempo-agotado");
});

test("the OCR of a page (tesseract) stops", LIMIT, () => {
  useReaders(rasterThenHang);
  const e = stopsInTime(() => { try { extraerPaginas(statement, { ocr: true }); } catch (err) { return err; } }, "tesseract");
  assert.equal(e?.codigo, "ocr-tiempo-agotado");
});

test("the identification raster (pdftoppm) of a statement's first page stops", LIMIT, () => {
  // Identification renders without measuring the PDF with pdfinfo first, so stand-ins that all hang reach its pdftoppm.
  useReaders(hanging);
  const e = stopsInTime(() => { try { extraerPaginas(statement, { ocr: true, identificacion: true }); } catch (err) { return err; } }, "pdftoppm");
  assert.equal(e?.codigo, "ocr-tiempo-agotado");
});

test("the identification OCR of a statement's first page stops", LIMIT, () => {
  useReaders(rasterThenHang);
  const e = stopsInTime(() => { try { extraerPaginas(statement, { ocr: true, identificacion: true }); } catch (err) { return err; } });
  assert.equal(e?.codigo, "ocr-tiempo-agotado");
});

test("the Vision reader of a statement's pages stops", LIMIT, () => {
  useReaders(rasterThenHang);
  process.env.FC_VISION_BIN = visionBin;
  try {
    const e = stopsInTime(() => { try { extraerPaginas(statement, { ocr: true, motor: "vision" }); } catch (err) { return err; } }, "vision-ocr");
    assert.equal(e?.codigo, "ocr-tiempo-agotado");
  } finally {
    if (saved.FC_VISION_BIN === undefined) delete process.env.FC_VISION_BIN; else process.env.FC_VISION_BIN = saved.FC_VISION_BIN;
  }
});

// The three probes of the check of a statement's text against its page, each reached by letting the readers before it
// answer at once, and the test names the reader that must be the one stopped.
const PAGE_WITH_A_WORD = '<page width="612" height="792"><word xMin="10" yMin="10" xMax="60" yMax="22">x</word></page>';
const OTHERS_ANSWER = (hang) => Object.fromEntries(["pdftohtml", "pdfinfo", "pdftoppm"].filter((r) => r !== hang).map((r) => [r, { answer: "quiet" }]));

for (const reader of ["pdftohtml", "pdfinfo", "pdftoppm"]) {
  test(`the ${reader} call that checks a statement's text against its page stops`, LIMIT, () => {
    useReaders(folderOfStandIns(`texto-que-no-se-ve-${reader}`, OTHERS_ANSWER(reader)));
    const e = stopsInTime(() => { try { textoQueNoSeVe(statement, PAGE_WITH_A_WORD); } catch (err) { return err; } }, reader);
    assert.equal(e?.codigo, "texto-oculto-tiempo-agotado");
    assert.ok(!e.message.includes(statement), "the message names the statement's path");
  });
}

test("the raster of a crop to reread stops", LIMIT, () => {
  useReaders(hanging);
  const e = stopsInTime(() => {
    try { leerRecortes(statement, { recortes: [{ numero: 1, x0: 10, y0: 10, x1: 100, y1: 40 }] }); } catch (err) { return err; }
  });
  assert.equal(e?.codigo, "ocr-tiempo-agotado");
});

test("the raster of one row for «Corregir» stops", LIMIT, () => {
  useReaders(hanging);
  const e = stopsInTime(() => { try { pngDeRenglon(statement, { pagina: 1 }); } catch (err) { return err; } });
  assert.equal(e?.code, "ETIMEDOUT");
});

test("a reader that does not even answer its version probe reads as absent", LIMIT, () => {
  useReaders(mute);
  assert.equal(stopsInTime(() => binarioPresente("pdftotext")), false);
  rmSync(pids, { force: true });
  assert.deepEqual(stopsInTime(() => idiomasTesseract()), []);
});

test("a document's legibility and page count (pdftotext, pdfinfo) come back unknown", LIMIT, () => {
  useReaders(hanging);
  const m = stopsInTime(() => medirPdf(statement));
  assert.equal(m.legible, "?");
  assert.equal(m.paginas, null);
});

test("the card endings a statement prints (pdftotext -q) come back empty", LIMIT, () => {
  useReaders(hanging);
  assert.equal(stopsInTime(() => textoDePdf(statement)), "");
});

test("the card endings of a statement (pdftotext -bbox-layout, then the text-versus-page check) come back empty", LIMIT, () => {
  useReaders(hanging);
  assert.deepEqual(stopsInTime(() => terminacionesDelPdf(statement), "pdftotext"), []);
  useReaders(folderOfStandIns("endings-check-hangs", { pdftotext: { answer: "quiet" } }));
  assert.deepEqual(stopsInTime(() => terminacionesDelPdf(statement), "pdftohtml"), []);
});

test("the page boxes of the self-audit (pdfinfo -box) count the statement as unreadable", LIMIT, () => {
  useReaders(hanging);
  assert.throws(() => inspeccionarCajas(statement), { code: "ETIMEDOUT" });
  rmSync(pids, { force: true });
  assert.equal(stopsInTime(() => auditarCajas([statement])).ilegibles, 1);
});

/** An invented household with one statement on disk and an empty ledger. */
function household() {
  const raiz = mkdtempSync(join(work, "hogar-"));
  invented(join(raiz, "data", "estados_cuenta", "banco-inventado"), "2026-08.pdf");
  const db = join(raiz, "base.sqlite");
  const h = openLedger(db);
  migrate(h, join(ROOT, "db", "migrations"));
  h.close();
  return { raiz, db };
}

test("the coverage map's legibility of each statement comes back unknown", LIMIT, () => {
  useReaders(hanging);
  const { raiz } = household();
  const r = stopsInTime(() => insumosDeCobertura({ raiz }));
  assert.deepEqual(r.archivos.map((a) => a.legible), ["?"]);
});

test("`cargar.mjs` finishes its coverage report", LIMIT, () => {
  useReaders(hanging);
  const { raiz, db } = household();
  const r = stopsInTime(() => spawnSync(process.execPath, [join(ROOT, "scripts", "cargar.mjs"), "--raiz", raiz, "--db", db, "--hoy", "2026-10-05"],
    { cwd: CWD_DE_PRUEBA, encoding: "utf8", timeout: STOPPED_WITHIN_MS }));
  assert.equal(r.signal, null, "the CLI was stopped from outside");
  assert.equal(r.status, 0, r.stderr);
});

test("`ordenar-estados.mjs` leaves the statement it could not read in the tray", LIMIT, () => {
  useReaders(rasterThenHang);
  const estados = join(work, "ordenar", "estados_cuenta");
  invented(join(estados, "_bandeja"), "sin-nombre.pdf");
  const r = stopsInTime(() => spawnSync(process.execPath, [join(ROOT, "scripts", "ordenar-estados.mjs"), "--json", "--dry-run", "--raiz", estados],
    { cwd: CWD_DE_PRUEBA, encoding: "utf8", timeout: STOPPED_WITHIN_MS }));
  assert.equal(r.signal, null, "the CLI was stopped from outside");
  assert.deepEqual(JSON.parse(r.stdout).pendientes.map((p) => p.archivo), ["sin-nombre.pdf"]);
});

// A chokepoint stops being one as soon as one call goes around it (AGENTS.md, the ledger's own rule): a new reader
// call outside the helper would have no deadline and no parent guard, and no test above would know it exists.
test("no production code starts a reader except through the bounded helper", () => {
  const files = spawnSync("git", ["ls-files", "-z", "scripts/*.mjs", "ops/*.mjs"], { cwd: ROOT, encoding: "utf8" })
    .stdout.split("\0").filter((f) => f && !f.endsWith(".test.mjs"));
  assert.ok(files.includes("scripts/lib/extraer-paginas.mjs"), "git ls-files did not list the code");
  const direct = /\b(?:execFileSync|execFile|spawnSync|spawn|execSync|exec)\(\s*["'`](?:[^"'`]*\/)?(?:pdftotext|pdftohtml|pdfinfo|pdftoppm|tesseract|vision-ocr)["'`]/;
  assert.deepEqual(files.filter((f) => direct.test(readFileSync(join(ROOT, f), "utf8"))), []);
});

test("a statement load the app SIGKILLs takes its reader with it", LIMIT, async () => {
  useReaders(hanging);
  // Without the test deadline the stand-in would outlast the run, like a reader stuck for minutes.
  delete process.env.FC_READER_TIMEOUT_MS;
  try {
    const { raiz, db } = household();
    let ended = false;
    const args = [join(ROOT, "scripts", "cargar.mjs"), "--raiz", raiz, "--db", db, "--hoy", "2026-10-05"];
    const run = correr(args, { esperaMs: STOPPED_WITHIN_MS, cwd: CWD_DE_PRUEBA }).finally(() => { ended = true; });
    // The app's cancel sends the load the same SIGKILL as its deadline, and here it comes once the reader runs: a
    // deadline fixed at the start can pass before a loaded machine starts the reader, and then proves nothing about it.
    await waitUntil(() => ended || recorded().length > 0, STOPPED_WITHIN_MS);
    cancelarEjecuciones();
    const r = await run;
    const [reader] = recorded();
    assert.ok(reader, "no stand-in reader ran: the test proves nothing");
    assert.equal(r.motivo, "tiempo-agotado", "the app did not read the run as killed");
    await waitUntil(() => !alive(reader), STOPPED_WITHIN_MS);
    assert.equal(alive(reader), false, "the reader kept running after its parent was killed");
  } finally {
    process.env.FC_READER_TIMEOUT_MS = String(DEADLINE_MS);
  }
});
