import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditarCajas, cajasDePdfinfo, inspeccionarCajas } from "./cajas-pdf.mjs";
import { pdfConCajasDistintas } from "../../tests/fixtures/pdf-cajas-distintas.mjs";

test("pdfinfo -box: la fixture con cajas distintas hace saltar la guarda", () => {
  const dir = mkdtempSync(join(tmpdir(), "cajas-pdf-"));
  try {
    const ruta = join(dir, "sintetico.pdf");
    writeFileSync(ruta, pdfConCajasDistintas());
    assert.deepEqual(auditarCajas([ruta], inspeccionarCajas), {
      total: 1, iguales: 0, distintas: 1, sinCaja: 0, ilegibles: 0, ok: false,
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("la salida pública se reduce a conteos y veredicto", () => {
  const cajas = cajasDePdfinfo("MediaBox: 0 0 612 792\nCropBox: 0 0 612 792\n");
  assert.deepEqual(auditarCajas(["ruta-que-no-sale"], () => cajas), {
    total: 1, iguales: 1, distintas: 0, sinCaja: 0, ilegibles: 0, ok: true,
  });
});

test("self-audit cablea la guarda al árbol real y propaga su rojo", () => {
  const codigo = readFileSync(new URL("../self-audit.mjs", import.meta.url), "utf8");
  assert.match(codigo, /auditarCajas\(pdfsBajo\(dirEstados\)\)/);
  assert.match(codigo, /cajasPdf == null \|\| cajasPdf\.ok/);
  assert.match(codigo, /ALARMA \[cropbox-distinta\]/);
});
