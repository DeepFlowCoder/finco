// tope-ocr — what the OCR lane may render, judged BEFORE a page is rendered. PURE: no fs, no processes.
//
// Why a judge of its own: `juzgarLote` sees the bytes of the file, and the size of a file does not tell how
// much a rasterizer will write or hold: that depends on the page count and the page boxes, which `pdfinfo`
// prints, so the caps are on those.
//
// The numbers come from the largest fixture statements (3 pages, Letter, read at 300 dpi and at the 600 dpi
// the HSBC reinforcement uses) with margin: a real statement is far under each cap, and a cap that a
// legitimate statement reaches would turn a refusal into a lost statement.

const MIB = 1024 * 1024;

export const TOPES_OCR = Object.freeze({
  /** Pages in a PDF the lane will render. Largest fixture: 3. */
  paginas: 50,
  /** Pixels of one rendered page. Letter at 600 dpi is 33.7 Mpx; the cap leaves 40% over it. */
  pixelesPorPagina: 48_000_000,
  /** Highest dpi a read may ask for (the reinforcement reads at 600). */
  dpiMax: 600,
  /**
   * Bytes of page images one read may leave in its folder. Measured with pdftoppm on a Letter page: a fixture
   * statement page is 0.11 MB at 300 dpi and 0.30 MB at 600; a page of incompressible noise, the worst case, is
   * 18 MB at 300 dpi and 50.5 MB at 600. So the budget holds about 28 worst-case pages at 300 dpi and 10 at 600,
   * and every page of a real statement many times over.
   */
  bytesEscritos: 512 * MIB,
  /** One page's render: far above the seconds a Letter page takes, far below the lane's own deadline. */
  esperaPorPaginaMs: 60_000,
});


/** Pixels `pdftoppm` allocates for a page of `ancho` x `alto` points at `dpi`. */
function pixelesDePagina(ancho, alto, dpi) {
  // Multiply before dividing: 612 * (300 / 72) is 2550.0000000000005 and would round up a pixel.
  return Math.ceil((ancho * dpi) / 72) * Math.ceil((alto * dpi) / 72);
}

/**
 * Reads the page count out of `pdfinfo` output; null when it does not say.
 * @param {string} texto
 */
export function paginasDeInfo(texto) {
  const m = /^Pages:\s+(\d+)\s*$/m.exec(String(texto ?? ""));
  return m ? Number(m[1]) : null;
}

/**
 * Reads every `Page N MediaBox: x0 y0 x1 y1` line of `pdfinfo -box -f 1 -l N`. Returns the pages in order, or
 * null when a page is missing or has no usable box: a page whose size is unknown is not rendered.
 *
 * It is the MEDIA box and not the `Page N size` line: that line follows the crop box, while poppler clips the crop
 * box to the media box, so the media box bounds what `pdftoppm` draws even with `-cropbox`: a small crop box
 * over a huge media box would pass a judge of the size line.
 * @param {string} texto
 * @param {number} paginas
 */
export function tamanosDeInfo(texto, paginas) {
  const out = new Array(paginas).fill(null);
  const n4 = "\\s+(-?[\\d.]+)".repeat(4);
  for (const m of String(texto ?? "").matchAll(new RegExp(`^Page\\s+(\\d+)\\s+MediaBox:${n4}`, "gm"))) {
    const n = Number(m[1]);
    if (n >= 1 && n <= paginas) out[n - 1] = { ancho: Math.abs(Number(m[4]) - Number(m[2])), alto: Math.abs(Number(m[5]) - Number(m[3])) };
  }
  return out.every((t) => t && t.ancho > 0 && t.alto > 0 && Number.isFinite(t.ancho * t.alto)) ? out : null;
}

const dpiPermitido = (dpi) => Number.isInteger(dpi) && dpi >= 1 && dpi <= TOPES_OCR.dpiMax;

/**
 * The refusal codes (`ocr-demasiadas-paginas`, `ocr-pagina-demasiado-grande`, `ocr-dpi-excesivo`, `ocr-sin-medidas`)
 * go in the CLI line; the inbox words for them, and for `ocr-demasiado-disco`, come from `nombres-del-hogar`.
 * @param {{paginas: number, tamanos: Array<{ancho:number, alto:number}>, dpi: number}} x
 * @returns {{ok:true} | {ok:false, codigo:string, detalle:string}}
 */
export function juzgarLecturaOcr({ paginas, tamanos, dpi }) {
  if (!dpiPermitido(dpi)) return { ok: false, codigo: "ocr-dpi-excesivo", detalle: `${dpi} dpi; el tope es ${TOPES_OCR.dpiMax}` };
  if (!Number.isInteger(paginas) || paginas < 1) return { ok: false, codigo: "ocr-sin-medidas", detalle: "el PDF no dice cuántas páginas tiene" };
  if (paginas > TOPES_OCR.paginas) return { ok: false, codigo: "ocr-demasiadas-paginas", detalle: `${paginas} páginas; el tope es ${TOPES_OCR.paginas}` };
  if (!Array.isArray(tamanos) || tamanos.length !== paginas) return { ok: false, codigo: "ocr-sin-medidas", detalle: "el PDF no dice el tamaño de sus páginas" };
  for (const [i, t] of tamanos.entries()) {
    const px = pixelesDePagina(t.ancho, t.alto, dpi);
    if (!(px <= TOPES_OCR.pixelesPorPagina)) {
      return { ok: false, codigo: "ocr-pagina-demasiado-grande", detalle: `la página ${i + 1} pasaría de ${Math.round(TOPES_OCR.pixelesPorPagina / 1e6)} millones de píxeles a ${dpi} dpi` };
    }
  }
  return { ok: true };
}
