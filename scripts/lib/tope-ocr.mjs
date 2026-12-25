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
  /** Bytes of page images one read may leave in its folder. A 300 dpi Letter page of noise is ~25 MB. */
  bytesEscritos: 512 * MIB,
  /** One page's render: far above the seconds a Letter page takes, far below the lane's own deadline. */
  esperaPorPaginaMs: 60_000,
});

/** Closed vocabulary of refusals: the code goes in the CLI line, the inbox words come from `nombres-del-hogar`. */
export const CODIGOS_DE_TOPE_OCR = Object.freeze([
  "ocr-demasiadas-paginas", "ocr-pagina-demasiado-grande", "ocr-dpi-excesivo", "ocr-demasiado-disco", "ocr-sin-medidas",
]);

/** Pixels `pdftoppm` allocates for a page of `ancho` x `alto` points at `dpi`. */
export function pixelesDePagina(ancho, alto, dpi) {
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
 * Reads every `Page N size: W x H pts` line of `pdfinfo -f 1 -l N`. Returns the pages in order, or null
 * when a page is missing or has no usable size: a page whose size is unknown is not rendered.
 * @param {string} texto
 * @param {number} paginas
 */
export function tamanosDeInfo(texto, paginas) {
  const out = new Array(paginas).fill(null);
  for (const m of String(texto ?? "").matchAll(/^Page\s+(\d+)\s+size:\s+([\d.]+)\s+x\s+([\d.]+)\s+pts/gm)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= paginas) out[n - 1] = { ancho: Number(m[2]), alto: Number(m[3]) };
  }
  return out.every((t) => t && t.ancho > 0 && t.alto > 0 && Number.isFinite(t.ancho * t.alto)) ? out : null;
}

/** The dpi check alone, for callers that have no PDF yet (the request that asks for a dpi). */
export const dpiPermitido = (dpi) => Number.isInteger(dpi) && dpi >= 1 && dpi <= TOPES_OCR.dpiMax;

/**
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
