// tickets — normalizador puro de tickets/recibos → líneas de ítem de despensa
// (SPEC-finanzas§ingesta-tickets). Funciones puras → node-testables.
//
// REDACCIÓN ESTRUCTURAL, FAIL-CLOSED (no denylist de PII). El extractor es un
// ALLOWLIST: solo entran líneas que matchean la gramática de ítem
// (`descripcion + [cantidad] + precio.dd`) y NO están en la denylist de totales.
// El header del comercio, el NOMBRE/DIRECCIÓN del comprador, subtotales, totales y
// footer NO matchean → se descartan, nunca se parsean ni se almacenan. 0 ítems ⇒
// el ticket se RECHAZA.
//
// LÍMITE DOCUMENTADO (la brecha de la cláusula, surfaceada no enterrada): esto es
// redacción ESTRUCTURAL (gramática + posición), NO detección SEMÁNTICA. Un
// nombre/dirección que IMITE una línea de ítem (texto + un `precio.dd` al final) NO
// se ataja — eso exige NER / LLM local, fuera de alcance de esta fase por la propia
// cláusula. El gate §1 sigue siendo el piso (forma, no semántica).
//
// LEAK RULE (regla de hierro): errores/omitidas cargan FILA + CATEGORÍA, nunca el
// texto de la línea ni el valor. `comercio`/`fecha` los declara el titular al ingreso.

import { createHash } from "node:crypto";
import { parseAmountToCentavos } from "./ingesta.mjs";

// Denylist de líneas que matchean la gramática pero NO son ítems de despensa.
const DENY = /^(total|subtotal|sub[\s-]?total|iva|impuestos?|cambio|efectivo|tarjeta|propina|redondeo|saldo|pago|cuenta|folio|caja|cajero)\b/i;

// Precio al final de la línea: decimal con 2 posiciones (con o sin miles).
const PRECIO_FIN = /(-?\d{1,3}(?:,\d{3})*\.\d{2})\s*$/;

// Cantidad opcional pegada antes del precio: "<desc> <entero>".
const QTY_TRAIL = /^(.*\S)\s+(\d{1,3})$/;

/**
 * Extrae líneas de ítem de un ticket en TEXTO. Allowlist fail-closed.
 * @returns {{ok:boolean, items:Array, errores:Array<{fila,motivo}>, omitidas:Array<{fila,motivo}>}}
 */
export function normalizeTicketTexto(text) {
  const items = [];
  const omitidas = [];
  const lineas = String(text).split(/\r?\n/).map((l) => l.trim());

  for (let i = 0; i < lineas.length; i++) {
    const fila = i + 1;
    const l = lineas[i];
    if (l === "") continue;

    const m = PRECIO_FIN.exec(l);
    if (!m) {
      // Sin precio al final: header, nombre, dirección, footer → descartado.
      omitidas.push({ fila, motivo: "no-item" });
      continue;
    }
    let resto = l.slice(0, m.index).trim();
    if (resto === "" || !/[a-záéíóúñ]/i.test(resto)) {
      omitidas.push({ fila, motivo: "sin-descripcion" });
      continue;
    }
    if (DENY.test(resto)) {
      omitidas.push({ fila, motivo: "linea-de-total" });
      continue;
    }
    let cantidad = 1;
    const q = QTY_TRAIL.exec(resto);
    if (q) {
      resto = q[1].trim();
      cantidad = parseInt(q[2], 10);
    }
    const importe = parseAmountToCentavos(m[1]);
    if (importe == null) {
      omitidas.push({ fila, motivo: "precio-no-parseable" });
      continue;
    }
    items.push({ descripcion: resto, cantidad, importe_centavos: importe, moneda: "MXN" });
  }

  const ok = items.length > 0;
  const errores = ok ? [] : [{ fila: 0, motivo: "sin-lineas-de-item" }];
  return { ok, items, errores, omitidas };
}

/** Hash de idempotencia de una línea de ítem (dedup dentro del ticket). */
export function ticketItemHash(origenSha, item) {
  return createHash("sha256")
    .update(`${origenSha}|${item.descripcion}|${item.cantidad}|${item.importe_centavos}`)
    .digest("hex");
}

/** Hash de deduplicación del ticket (re-foto del mismo ticket → mismo hash). */
export function ticketHash(comercio, fecha, items) {
  const norm = items
    .map((it) => `${it.descripcion}:${it.cantidad}:${it.importe_centavos}`)
    .sort()
    .join("|");
  return createHash("sha256").update(`${comercio}|${fecha}|${norm}`).digest("hex");
}

/**
 * Contrato del extractor. `texto` (implementado) lee el buffer como UTF-8. `vision`
 * (OCR nativo macOS) es Fase 2+: el core determinista se prueba sobre texto; la
 * salida de OCR es dependiente de versión del modelo (no determinista) → no se
 * unit-testea acá. Ver decisión D1 en receipts/0005.
 */
export function extractTexto(buffer) {
  return buffer.toString("utf8");
}
