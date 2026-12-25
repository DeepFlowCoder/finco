// cajas-pdf — guarda barata del único caso donde CropBox y MediaBox rompen la geometría.
// Sólo abre metadatos con `pdfinfo -box`; la salida pública son conteos y veredicto, nunca rutas
// ni contenido. No cambia coordenadas; `texto-que-no-se-ve.mjs` usa `cajasPorPagina` para saber qué palabras
// quedan fuera de la caja que un visor muestra.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { READER_LIMITS, runReader } from "./bounded-reader.mjs";

export function cajasDePdfinfo(texto) {
  const cajas = { media: null, crop: null };
  for (const linea of String(texto).split(/\r?\n/)) {
    const m = /(?:^|\s)(MediaBox|CropBox):\s+(-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?)/.exec(linea);
    if (!m) continue;
    cajas[m[1] === "MediaBox" ? "media" : "crop"] = m[2].trim();
  }
  return cajas;
}

/** Las cajas de CADA página que imprime `pdfinfo -box -f 1 -l N`: `[ {media:[x0,y0,x1,y1], crop:[…]}, … ]`. */
export function cajasPorPagina(texto) {
  const paginas = [];
  for (const m of String(texto).matchAll(/^Page\s+(\d+)\s+(MediaBox|CropBox):\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/gm)) {
    const pg = (paginas[Number(m[1]) - 1] ??= { media: null, crop: null });
    pg[m[2] === "MediaBox" ? "media" : "crop"] = m.slice(3, 7).map(Number);
  }
  return paginas;
}

export function pdfsBajo(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) pdfsBajo(ruta, acc);
    else if (e.isFile() && e.name.toLowerCase().endsWith(".pdf")) acc.push(ruta);
  }
  return acc;
}

export function inspeccionarCajas(ruta) {
  return cajasDePdfinfo(runReader("pdfinfo", ["-box", ruta], {
    limit: READER_LIMITS.info, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1024 * 1024,
  }));
}

export function auditarCajas(archivos, inspeccionar = inspeccionarCajas) {
  const r = { total: archivos.length, iguales: 0, distintas: 0, sinCaja: 0, ilegibles: 0 };
  for (const ruta of archivos) {
    try {
      const { media, crop } = inspeccionar(ruta);
      if (!media || !crop) r.sinCaja++;
      else if (media === crop) r.iguales++;
      else r.distintas++;
    } catch { r.ilegibles++; }
  }
  r.ok = r.distintas === 0 && r.sinCaja === 0 && r.ilegibles === 0;
  return r;
}
