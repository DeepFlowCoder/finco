// pdf-estado/tokens — vocabulario de tokens: qué es un importe, un día, un porcentaje.


export const RE_IMPORTE = /^\$?\s?-?\d{1,3}(?:,\d{3})*\.\d{2}-?$|^\$?\s?-?\d+\.\d{2}-?$/;
const RE_DD = /^\d{1,2}$/;
// Un porcentaje NO es un importe. Sin esta forma, `53.97%` quedaba invisible (TXT) y
// `53.97` a secas se hacía pasar por monto — pudiendo colarse en la búsqueda de la
// ecuación de totales y bendecir un perfil con una cuádrupla falsa (riesgo A5).
const RE_PORCENTAJE = /^\d{1,3}(?:[.,]\d{1,4})?\s?%$/;

/** Forma de un token: vocabulario cerrado, apto para diagnóstico leak-safe. */
export function formaToken(t) {
  if (RE_PORCENTAJE.test(t)) return "PORCENTAJE";
  if (RE_IMPORTE.test(t)) return "IMPORTE";
  if (RE_DD.test(t)) return "DD";
  if (/^\d+$/.test(t)) return "NUM";
  return "TXT";
}

/** Firma de una fila = formas, colapsando TXT consecutivos. NUNCA contiene contenido. */
export function firmaFila(tokens) {
  const out = [];
  for (const t of tokens.map(formaToken)) {
    if (out.length && out[out.length - 1] === t && t === "TXT") continue;
    out.push(t);
  }
  return out.join("|");
}

/** Porcentaje textual → número, o null. Acepta `53.97%`, `53,97 %`, `75%`. */
export function parsePorcentaje(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!RE_PORCENTAJE.test(s)) return null;
  const n = Number(s.replace("%", "").replace(",", ".").trim());
  return Number.isFinite(n) ? n : null;
}

/** Importe textual → centavos enteros, o null. Acepta `$1,234.56`, `1234.56-`, `-1,234.56`. */
export function parseImporteACentavos(raw) {
  if (raw == null) return null;
  let s = String(raw).trim().replace(/\s/g, "");
  if (!RE_IMPORTE.test(s)) return null;
  let neg = false;
  if (s.endsWith("-")) { neg = true; s = s.slice(0, -1); }
  s = s.replace(/^\$/, "");
  if (s.startsWith("-")) { neg = true; s = s.slice(1); }
  s = s.replace(/^\$/, "").replace(/,/g, "");
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const c = Math.round(n * 100);
  return neg ? -c : c;
}

/**
 * Bloque de totales declarado por el propio estado (saldo anterior / cargos / pagos / saldo).
 * Sin etiquetas en el perfil NO se inventa nada: NO-VERIFICABLE explícito, como el D1 de
 * `reconciliar` — `verificable:false` no es un verde.
 */
// Normalización local (sin acentos, minúsculas, espacios colapsados). No se importa de
// pdf-anclas para no crear ciclo (pdf-anclas ya importa de este módulo).
export function normalizarTexto(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
