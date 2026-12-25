// Tests of tope-ocr (the OCR lane's caps), from the task's intent: the lane must refuse by page count, page box
// and dpi before rendering, with caps set from the largest fixture statements with margin.
// The fixture facts below were measured with pdfinfo over every tests/fixtures/pdf-estado fixture rendered by
// fixture-a-pdf: at most 3 pages, all Letter (612 x 792 pts).
// tanda: rapida
import { test } from "node:test";
import assert from "node:assert/strict";
import { TOPES_OCR, juzgarLecturaOcr, paginasDeInfo, tamanosDeInfo } from "./tope-ocr.mjs";

const LETTER = { ancho: 612, alto: 792 };
const INFO_REAL = `Producer:        invented
Pages:           2
Encrypted:       no
Page    1 size:  612 x 792 pts (letter)
Page    1 rot:   0
Page    2 size:  595.276 x 841.89 pts (A4)
Page    2 rot:   0
`;

test("pdfinfo's own text gives the page count and every page box", () => {
  assert.equal(paginasDeInfo(INFO_REAL), 2);
  assert.deepEqual(tamanosDeInfo(INFO_REAL, 2), [LETTER, { ancho: 595.276, alto: 841.89 }]);
});

test("text that does not say the count or a page's box measures nothing", () => {
  assert.equal(paginasDeInfo("Title: x\n"), null);
  assert.equal(tamanosDeInfo(INFO_REAL, 3), null, "page 3 has no size: unmeasured is not rendered");
});

test("a Letter page is judged by its 2550 x 3300 pixels at 300 dpi: a cap one pixel under it refuses, at it passes", () => {
  // pixelesPorPagina is not a parameter; this proves the count through the judge with a box scaled to the cap.
  const justo = Math.floor(Math.sqrt(TOPES_OCR.pixelesPorPagina) * 72 / 300);
  assert.deepEqual(juzgarLecturaOcr({ paginas: 1, tamanos: [{ ancho: justo, alto: justo }], dpi: 300 }), { ok: true });
  assert.equal(juzgarLecturaOcr({ paginas: 1, tamanos: [{ ancho: justo + 2, alto: justo + 2 }], dpi: 300 }).codigo, "ocr-pagina-demasiado-grande");
});

test("the largest fixture statement passes at the dpi the lane reads at, 300 and the 600 of the reinforcement", () => {
  const tamanos = [LETTER, LETTER, LETTER];
  for (const dpi of [300, 450, 600]) assert.deepEqual(juzgarLecturaOcr({ paginas: 3, tamanos, dpi }), { ok: true });
});

test("a PDF at the page cap passes and one page over is refused by name", () => {
  const de = (n) => ({ paginas: n, tamanos: Array(n).fill(LETTER), dpi: 300 });
  assert.deepEqual(juzgarLecturaOcr(de(TOPES_OCR.paginas)), { ok: true });
  const r = juzgarLecturaOcr(de(TOPES_OCR.paginas + 1));
  assert.equal(r.ok, false);
  assert.equal(r.codigo, "ocr-demasiadas-paginas");
});

test("a PDF with thousands of pages is refused", () => {
  assert.equal(juzgarLecturaOcr({ paginas: 2000, tamanos: [], dpi: 300 }).codigo, "ocr-demasiadas-paginas");
});

test("one page far above the pixel cap is refused, in whichever page it sits", () => {
  const r = juzgarLecturaOcr({ paginas: 2, tamanos: [LETTER, { ancho: 5000, alto: 5000 }], dpi: 300 });
  assert.equal(r.codigo, "ocr-pagina-demasiado-grande");
  assert.match(r.detalle, /página 2/);
});

test("a dpi above the cap, a fractional dpi and a zero dpi are refused before the page is looked at", () => {
  for (const dpi of [601, 72.5, 0, NaN]) {
    assert.equal(juzgarLecturaOcr({ paginas: 1, tamanos: [LETTER], dpi }).codigo, "ocr-dpi-excesivo", String(dpi));
  }
});

test("a PDF whose pages were not all measured is refused, not rendered", () => {
  assert.equal(juzgarLecturaOcr({ paginas: 2, tamanos: [LETTER], dpi: 300 }).codigo, "ocr-sin-medidas");
  assert.equal(juzgarLecturaOcr({ paginas: null, tamanos: [], dpi: 300 }).codigo, "ocr-sin-medidas");
});

test("the caps keep margin over the largest fixture and stay finite", () => {
  // Largest fixture: 3 Letter pages, read at up to 600 dpi (the reinforcement's). Each cap must hold that with room
  // and be small enough to be a cap: a page count in the hundreds or a bitmap over 100 Mpx is not.
  assert.ok(TOPES_OCR.paginas >= 3 * 10 && TOPES_OCR.paginas <= 100);
  assert.ok(TOPES_OCR.pixelesPorPagina >= 5100 * 6600 && TOPES_OCR.pixelesPorPagina <= 100_000_000);
  assert.ok(TOPES_OCR.dpiMax >= 600 && TOPES_OCR.dpiMax <= 1200);
  assert.ok(TOPES_OCR.bytesEscritos <= 1024 * 1024 * 1024);
});
