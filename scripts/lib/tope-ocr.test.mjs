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
Page    1 MediaBox:      0.00     0.00   612.00   792.00
Page    1 CropBox:       0.00     0.00   612.00   792.00
Page    2 size:  595.276 x 841.89 pts (A4)
Page    2 rot:   0
Page    2 MediaBox:      0.00     0.00   595.28   841.89
Page    2 CropBox:       0.00     0.00   595.28   841.89
`;

test("pdfinfo's own text gives the page count and every page box", () => {
  assert.equal(paginasDeInfo(INFO_REAL), 2);
  assert.deepEqual(tamanosDeInfo(INFO_REAL, 2), [LETTER, { ancho: 595.28, alto: 841.89 }]);
});

test("the size line is not what is judged: a small crop box over a huge media box reads as the media box", () => {
  const texto = "Page    1 size:  612 x 792 pts (letter)\nPage    1 MediaBox:      0.00     0.00  5000.00  5000.00\nPage    1 CropBox:       0.00     0.00   612.00   792.00\n";
  assert.deepEqual(tamanosDeInfo(texto, 1), [{ ancho: 5000, alto: 5000 }]);
});

test("text that does not say the count or a page's box measures nothing", () => {
  assert.equal(paginasDeInfo("Title: x\n"), null);
  assert.equal(tamanosDeInfo(INFO_REAL, 3), null, "page 3 has no size: unmeasured is not rendered");
});

test("a box at the pixel cap passes and one just over it is refused", () => {
  // pixelesPorPagina is not a parameter: a square box is scaled to the cap and then pushed 2 pt over it.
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
  // Ten worst-case (noise) Letter pages at 600 dpi are 50.5 MB each, measured with pdftoppm: the budget must hold them.
  assert.ok(TOPES_OCR.bytesEscritos >= 10 * 50_541_994 && TOPES_OCR.bytesEscritos <= 1024 * 1024 * 1024);
});
