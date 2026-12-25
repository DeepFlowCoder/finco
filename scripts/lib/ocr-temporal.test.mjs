// Tests of ocr-temporal, from the task's intent: the OCR folder is made inside a parent that is 0700 and ours,
// its files are 0600, and a later start removes what a process that did not finish left. The kill is real
// (SIGKILL of a child that is rendering).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { barrerTemporalesOcr, crearTemporalOcr } from "./ocr-temporal.mjs";
import { raizOcrDePrueba as raizTemporalOcr } from "../../tests/herramientas/ocr-temporal-ayuda.mjs";
import { binarioPresente } from "./extraer-paginas.mjs";
import { pdfDeForma } from "../../tests/herramientas/pdf-de-forma.mjs";

const modo = (p) => statSync(p).mode & 0o777;
const base = () => mkdtempSync(join(tmpdir(), "fc-temporal-"));
const quitar = (b) => rmSync(b, { recursive: true, force: true });
const MUERTO = 2_000_000_000; // above any pid a kernel hands out

test("the folder lives inside a parent that is 0700 and the user's, even if a looser one was left", () => {
  const b = base();
  try {
    mkdirSync(raizTemporalOcr(b), { mode: 0o755 });
    chmodSync(raizTemporalOcr(b), 0o755);
    const dir = crearTemporalOcr("leer", b);
    assert.equal(modo(raizTemporalOcr(b)), 0o700);
    assert.equal(modo(dir), 0o700);
    assert.match(dir, new RegExp(`/leer-${process.pid}-`));
    assert.equal(dirname(dir), raizTemporalOcr(b), "the module makes its folders where the tests look");
  } finally { quitar(b); }
});

test("a parent that is a symlink is refused, never followed", () => {
  const b = base();
  try {
    const otro = join(b, "ajena");
    mkdirSync(otro);
    symlinkSync(otro, raizTemporalOcr(b));
    assert.throws(() => crearTemporalOcr("leer", b), (e) => e.codigo === "ocr-temporal-ajeno");
    assert.deepEqual(readdirSync(otro), [], "nothing was created behind the link");
  } finally { quitar(b); }
});

test("the sweep removes the folder of a dead process, keeps a live one and keeps an unknown recent one", () => {
  const b = base();
  try {
    const raiz = raizTemporalOcr(b);
    mkdirSync(raiz, { mode: 0o700 });
    const muerto = join(raiz, `leer-${MUERTO}-abc123`);
    const vivo = join(raiz, `leer-${process.pid}-abc123`);
    const ajeno = join(raiz, "otra-cosa");
    for (const d of [muerto, vivo, ajeno]) { mkdirSync(d); writeFileSync(join(d, "p-1.png"), "x"); }
    assert.equal(barrerTemporalesOcr({ base: b }), 1);
    assert.deepEqual(readdirSync(raiz).sort(), ["leer-" + process.pid + "-abc123", "otra-cosa"].sort());
  } finally { quitar(b); }
});

test("a folder older than a day goes even when its pid is alive (a pid can be reused)", () => {
  const b = base();
  try {
    const raiz = raizTemporalOcr(b);
    mkdirSync(raiz, { mode: 0o700 });
    const viejo = join(raiz, `leer-${process.pid}-old000`);
    mkdirSync(viejo);
    const hace2dias = new Date(Date.now() - 2 * 86_400_000);
    utimesSync(viejo, hace2dias, hace2dias);
    assert.equal(barrerTemporalesOcr({ base: b }), 1);
    assert.equal(existsSync(viejo), false);
  } finally { quitar(b); }
});

test("a parent that is not ours is not swept", () => {
  const b = base();
  try {
    symlinkSync(b, raizTemporalOcr(b));
    mkdirSync(join(b, `leer-${MUERTO}-zzzzzz`));
    assert.equal(barrerTemporalesOcr({ base: b }), 0);
    assert.ok(existsSync(join(b, `leer-${MUERTO}-zzzzzz`)), "a dead process's folder behind a link is not removed: the sweep does not follow it");
  } finally { quitar(b); }
});

const hay = ["pdfinfo", "pdftoppm", "tesseract"].every((x) => binarioPresente(x));
test("a read killed with SIGKILL leaves a 0700 folder with 0600 images, and the next sweep removes it",
  { skip: hay ? false : "needs poppler and tesseract" }, async () => {
    const b = base();
    try {
      const pdf = join(b, "pesado.pdf");
      writeFileSync(pdf, pdfDeForma({ paginas: 40, imagen: { w: 1200, h: 1600 } }));
      const lib = fileURLToPath(new URL("./extraer-paginas.mjs", import.meta.url));
      const hijo = spawn(process.execPath, ["--input-type=module", "-e",
        `const { extraerPaginas } = await import(${JSON.stringify(lib)}); extraerPaginas(${JSON.stringify(pdf)}, { ocr: true, dpi: 200 });`],
      { env: { ...process.env, TMPDIR: b }, stdio: "ignore", detached: true });
      const raiz = raizTemporalOcr(b);
      const hasta = Date.now() + 60_000;
      let carpeta = null;
      while (Date.now() < hasta && !carpeta) {
        await new Promise((r) => setTimeout(r, 50));
        if (!existsSync(raiz)) continue;
        for (const d of readdirSync(raiz)) if (readdirSync(join(raiz, d)).some((f) => f.endsWith(".png"))) carpeta = join(raiz, d);
      }
      assert.ok(carpeta, "the child started rendering");
      process.kill(hijo.pid, "SIGKILL");
      await new Promise((r) => hijo.on("exit", r));
      assert.equal(modo(raiz), 0o700);
      assert.equal(modo(carpeta), 0o700);
      const imagenes = readdirSync(carpeta).filter((f) => f.endsWith(".png"));
      assert.ok(imagenes.length > 0);
      for (const f of imagenes) assert.equal(modo(join(carpeta, f)), 0o600, `${f} is private`);
      // The reader's own watcher ends an orphaned reader within a second; the sweep may meet a file still
      // being written, so it runs again until the folder is gone.
      const limite = Date.now() + 15_000;
      while (existsSync(carpeta) && Date.now() < limite) { barrerTemporalesOcr({ base: b }); await new Promise((r) => setTimeout(r, 200)); }
      assert.equal(existsSync(carpeta), false, "the dead child's folder was removed");
    } finally { quitar(b); }
  });
