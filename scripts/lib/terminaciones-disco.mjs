// terminaciones-disco — el armado IMPURO de `terminaciones.mjs`: leer la capa de texto de un PDF
// (SÓLO LECTURA) y caminar el árbol de estados para el relleno. Una sola definición de «qué texto
// se lee», compartida por la ingesta y el relleno: si cada uno leyera a su manera, un estado
// ingerido hoy y uno rellenado mañana podrían declarar tarjetas distintas del mismo documento.
//
// SÓLO LA CAPA DE TEXTO, a propósito: un PDF de imagen leído por OCR puede leer mal un dígito, y
// una terminación mal leída ata una cuenta a la carpeta equivocada con cara de dato. Ahí no se
// declara ninguna tarjeta y la cuenta se ata por historial (o no se ata).

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { terminacionesDeTexto } from "./terminaciones.mjs";
import { READER_LIMITS, runReader } from "./bounded-reader.mjs";
import { textoQueNoSeVe } from "./texto-que-no-se-ve.mjs";

/** La capa de texto entera del PDF (`pdftotext`, que sólo lee). "" si no hay o no se pudo. */
export function textoDePdf(ruta) {
  try {
    return runReader("pdftotext", ["-q", ruta, "-"], { limit: READER_LIMITS.text, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}

/**
 * Las tarjetas que el PDF imprime (terminación + rol). [] si no tiene capa de texto, o si esa capa trae
 * palabras que la página no dibuja o no se pudo revisar: una terminación leída de ahí ataría una cuenta a
 * la carpeta equivocada con cara de dato. Cubre a la ingesta y al relleno por igual.
 */
export function terminacionesDelPdf(ruta) {
  try {
    const xhtml = runReader("pdftotext", ["-bbox-layout", ruta, "-"], { limit: READER_LIMITS.text, encoding: "utf8", maxBuffer: 128 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    if (textoQueNoSeVe(ruta, xhtml).palabras > 0) return [];
  } catch {
    return [];
  }
  return terminacionesDeTexto(textoDePdf(ruta));
}

/** Todos los PDF bajo `raiz`, con su sha256 (la llave que el libro guarda en `estado_cuenta`). */
export function pdfsPorHuella(raiz) {
  const out = new Map();
  const caminar = (dir) => {
    let entradas;
    try { entradas = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entradas) {
      if (e.name.startsWith(".")) continue;
      const ruta = join(dir, e.name);
      if (e.isDirectory()) { caminar(ruta); continue; }
      if (!e.isFile() || !e.name.toLowerCase().endsWith(".pdf")) continue;
      try { out.set(createHash("sha256").update(readFileSync(ruta)).digest("hex"), ruta); } catch { /* ilegible: no hay huella */ }
    }
  };
  caminar(raiz);
  return out;
}
