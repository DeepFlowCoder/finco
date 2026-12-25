// texto-que-no-se-ve — a statement's text layer may hold words the page does not draw. `pdftotext` reads
// them and the cuadre judge balances them, so a person who looks at the page and the ledger would not agree.
// This runs on the text lane only, right after `pdftotext -bbox-layout` and before any bank parser, and asks
// three questions of poppler, each with a different blind spot:
//
//   1. INVISIBLE   `pdftohtml -xml -i -stdout`, with and without `-hidden`: text drawn in an invisible render
//                  mode (3 Tr, 7 Tr, also inside a form) is read only with `-hidden`. More words with it is a hit.
//   2. NO INK      `pdftoppm -gray -r 100` of each page: a word whose box holds no contrast (white on white, covered,
//                  clipped, transparent) or is under 2 pt tall leaves no mark a person could read.
//   3. OUTSIDE     a word whose centre lies outside the page's CropBox (the box a viewer shows; pdftotext reads
//                  the MediaBox).
//
// Thresholds: no invented fixture statement showed less contrast than 92 of 255 or a word under 2.96 pt, and the
// checks below leave a wide margin on both. A check that finds nothing is not proof that the page and the text agree.
//
// LEAK-SAFE: the verdict is a count. No word, amount or path leaves this module.

import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { READER_LIMITS, readerPresent, runReader } from "./bounded-reader.mjs";
import { cajasPorPagina } from "./cajas-pdf.mjs";

export const CONTRASTE_MINIMO = 8;
export const ALTO_MINIMO_PT = 2;
export const DPI_DE_TINTA = 100;
const ESCALA = DPI_DE_TINTA / 72;

/** The readers this check needs besides pdftotext. */
export const LECTORES_DEL_TEXTO_OCULTO = Object.freeze(["pdftohtml", "pdftoppm", "pdfinfo"]);

function fallo(codigo, mensaje) {
  return Object.assign(new Error(mensaje), { codigo });
}

/** Words of `pdftotext -bbox-layout`, per page, in points from the MediaBox's top-left corner. */
export function palabrasPorPagina(xhtml) {
  const paginas = [];
  for (const p of String(xhtml).matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)) {
    const palabras = [];
    for (const w of p[3].matchAll(/<word xMin="(-?[\d.]+)" yMin="(-?[\d.]+)" xMax="(-?[\d.]+)" yMax="(-?[\d.]+)">/g)) {
      palabras.push({ x0: +w[1], y0: +w[2], x1: +w[3], y1: +w[4] });
    }
    paginas.push({ ancho: +p[1], alto: +p[2], palabras });
  }
  return paginas;
}

function palabrasDeXml(xml) {
  let n = 0;
  for (const m of xml.matchAll(/<text [^>]*>([\s\S]*?)<\/text>/g)) {
    const limpio = m[1].replace(/<[^>]+>/g, " ").trim();
    if (limpio) n += limpio.split(/\s+/).length;
  }
  return n;
}

/** Probe 1: how many more words `pdftohtml` reads when told to keep hidden text. */
export function palabrasInvisibles(archivo) {
  const leer = (extra) => runReader("pdftohtml", ["-xml", "-i", "-stdout", "-q", "-zoom", "1", ...extra, archivo],
    { limit: READER_LIMITS.html, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return Math.max(0, palabrasDeXml(leer(["-hidden"])) - palabrasDeXml(leer([])));
}

/** Probe 3: words whose centre is outside the CropBox of their page. */
export function palabrasFueraDelRecorte(archivo, paginas) {
  if (!paginas.length) return 0;
  const info = runReader("pdfinfo", ["-box", "-f", "1", "-l", String(paginas.length), archivo],
    { limit: READER_LIMITS.info, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const cajas = cajasPorPagina(info);
  // A rotated page swaps pdftotext's axes, so its words cannot be set against a box written unrotated.
  const girada = new Set([...info.matchAll(/^Page\s+(\d+)\s+rot:\s+(\d+)/gm)].filter((m) => Number(m[2]) % 360 !== 0).map((m) => Number(m[1]) - 1));
  let fuera = 0;
  paginas.forEach((pg, i) => {
    const { media, crop } = cajas[i] ?? {};
    if (!media || !crop || girada.has(i)) return;
    const x0 = crop[0] - media[0], x1 = crop[2] - media[0], y0 = media[3] - crop[3], y1 = media[3] - crop[1];
    for (const w of pg.palabras) {
      const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
      if (cx < x0 || cx > x1 || cy < y0 || cy > y1) fuera++;
    }
  });
  return fuera;
}

/** A PGM (P5) read from the start of `buf`: its width, height and the pixels. */
export function leerPgm(buf) {
  if (buf.length < 11 || buf[0] !== 0x50 || buf[1] !== 0x35) throw fallo("pdftoppm-fallo", "pdftoppm no devolvió una imagen en escala de grises");
  const campos = [];
  let i = 2;
  while (campos.length < 3) {
    while (i < buf.length && /\s/.test(String.fromCharCode(buf[i]))) i++;
    let t = "";
    while (i < buf.length && !/\s/.test(String.fromCharCode(buf[i]))) t += String.fromCharCode(buf[i++]);
    campos.push(Number(t));
  }
  const [w, h] = campos;
  if (!(w > 0 && h > 0) || buf.length < i + 1 + w * h) throw fallo("pdftoppm-fallo", "pdftoppm devolvió una imagen incompleta");
  return { w, h, datos: buf.subarray(i + 1, i + 1 + w * h) };
}

/**
 * ONE page rendered to gray at 100 dpi, from pdftoppm's stdout. A pdftoppm that does not write to stdout
 * (the `-` root is a newer feature) leaves `-.pgm` in its working folder instead: that folder is a fresh 0700
 * temporary one, removed here whatever happens.
 */
function renderizarPagina(archivo, numero) {
  const dir = mkdtempSync(join(tmpdir(), "fc-tinta-"));
  try {
    const salida = runReader("pdftoppm", ["-gray", "-r", String(DPI_DE_TINTA), "-f", String(numero), "-l", String(numero), "-singlefile", resolve(archivo), "-"],
      { limit: READER_LIMITS.render, cwd: dir, stdio: ["ignore", "pipe", "ignore"] });
    if (salida.length) return leerPgm(salida);
    const enDisco = join(dir, "-.pgm");
    if (existsSync(enDisco)) return leerPgm(readFileSync(enDisco));
    throw fallo("pdftoppm-fallo", "pdftoppm no devolvió la página");
  } catch (e) {
    if (e.codigo === "pdftoppm-fallo") throw e;
    throw fallo(e.code === "ETIMEDOUT" ? "texto-oculto-tiempo-agotado" : "pdftoppm-fallo", "pdftoppm no pudo dibujar una página para revisar su texto");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Probe 2: words whose box shows no ink on the rendered page, or is too small to read. */
export function palabrasSinTinta(archivo, paginas) {
  let sin = 0;
  paginas.forEach((pg, i) => {
    if (!pg.palabras.length) return;
    const img = renderizarPagina(archivo, i + 1);
    for (const w of pg.palabras) {
      if (w.y1 - w.y0 < ALTO_MINIMO_PT) { sin++; continue; }
      const X0 = Math.max(0, Math.floor(w.x0 * ESCALA)), X1 = Math.min(img.w - 1, Math.ceil(w.x1 * ESCALA));
      const Y0 = Math.max(0, Math.floor(w.y0 * ESCALA)), Y1 = Math.min(img.h - 1, Math.ceil(w.y1 * ESCALA));
      if (X1 < X0 || Y1 < Y0) { sin++; continue; }
      let lo = 255, hi = 0;
      for (let y = Y0; y <= Y1; y++) {
        const fila = y * img.w;
        for (let x = X0; x <= X1; x++) { const v = img.datos[fila + x]; if (v < lo) lo = v; if (v > hi) hi = v; }
      }
      if (hi - lo < CONTRASTE_MINIMO) sin++;
    }
  });
  return sin;
}

/**
 * @param {string} archivo  the PDF
 * @param {string} xhtml    what `pdftotext -bbox-layout` printed for it (the text the parsers will read)
 * @returns {{palabras:number, invisibles:number, sinTinta:number, fuera:number}} `palabras` is the largest of the
 *   three probes' counts: they can name the same word, so a sum would overstate.
 */
export function textoQueNoSeVe(archivo, xhtml) {
  for (const lector of LECTORES_DEL_TEXTO_OCULTO) {
    if (!readerPresent(lector)) throw fallo("lector-de-pdf-ausente", `falta el programa \`${lector}\` que revisa el texto del PDF`);
  }
  const paginas = palabrasPorPagina(xhtml);
  let invisibles, fuera, sinTinta;
  try {
    invisibles = palabrasInvisibles(archivo);
    fuera = palabrasFueraDelRecorte(archivo, paginas);
    sinTinta = palabrasSinTinta(archivo, paginas);
  } catch (e) {
    if (e.codigo?.startsWith("pdftoppm-") || e.codigo?.startsWith("texto-oculto-")) throw e;
    throw fallo(e.code === "ETIMEDOUT" ? "texto-oculto-tiempo-agotado" : "texto-oculto-fallo", "no se pudo revisar si el texto del PDF se ve en la página");
  }
  return { palabras: Math.max(invisibles, sinTinta, fuera), invisibles, sinTinta, fuera };
}
