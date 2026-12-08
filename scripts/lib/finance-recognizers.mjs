// finance-recognizers — recognizers de PII financiera MX + credenciales para el
// gate de privacidad de finanzas-control.
//
// PROVENIENCIA (FC-Entry 001 / condición C5). El contrato leak-safe (conteo +
// categorías, NUNCA el match), la exención NARROW `isPlaceholder`, y toda la
// clase CREDENCIAL se PORTAN del proyecto hermano `scripts/lib/privacy-recognizers.mjs`
// @ 9f49a01 (verificado byte-idéntico también @ a123a05). Las clases MX
// financieras (clabe / rfc / curp / card / account) son NUEVAS de este sistema.
//
// LEAK RULE (regla de hierro, heredada del origen): la salida carga CONTEO +
// CATEGORÍA (el gate agrega archivo + línea), NUNCA el match, nunca el patrón,
// nunca el valor. Un recognizer de finanzas jamás imprime la cifra que ataja.
//
// FAIL-CLOSED (FC decisión 6): clabe / rfc / curp / card / account / credencial
// son bloqueo duro, sin esperar dictamen legal. El costo de un falso positivo es
// fricción local; el de una fuga, alto. Funciones puras → node-testables.
//
// EXENCIÓN (`isPlaceholder`) — accident-prevention, acotada al TOKEN matcheado:
// un run de ≥6 chars idénticos (`000000…`), o los marcadores
// EXAMPLE / REDACTED / SYNTHETIC / PLACEHOLDER. Los ejemplos en specs usan forma
// placeholder (p.ej. una CLABE de 18 ceros) para no disparar. NO es garantía
// anti-evasión (mismo threat-model que el origen: previene el accidente, no al
// leaker deliberado, que tiene canales más simples).

// --- Exención NARROW (acotada al token) --------------------------------------
const PLACEHOLDER_RE = /(.)\1{5,}|EXAMPLE|REDACTED|SYNTHETIC|PLACEHOLDER/i;

export function isPlaceholder(match) {
  return PLACEHOLDER_RE.test(match);
}

// --- Luhn (para tarjetas; baja el FP de un run de 15-16 dígitos) -------------
function luhnValid(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (alt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    alt = !alt;
  }
  return sum % 10 === 0;
}

// --- Recognizers de forma pura por regex -------------------------------------
// Cada credencial exige un CUERPO de longitud mínima tras el prefijo: baja el FP
// y permite construir tokens en tests por concatenación sin que el literal del
// archivo auto-dispare (un prefijo pelado sin cuerpo no matchea).
const REGEX_RECOGNIZERS = [
  // MX financiero (nuevo)
  ["rfc", /\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\b/g],
  ["curp", /\b[A-Z][AEIOUX][A-Z]{2}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/g],
  // Credenciales (portadas verbatim de privacy-recognizers.mjs @ 9f49a01)
  ["anthropic-key", /\bsk-ant-[A-Za-z0-9]{2,}-[A-Za-z0-9_-]{80,}/g],
  ["openai-key", /\bsk-(?!ant-)(?:proj-)?[A-Za-z0-9_]{40,}/g],
  ["stripe-key", /\b[sr]k_live_[A-Za-z0-9]{20,}/g],
  ["github-token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g],
  ["slack-token", /\bxox[baprs]-[A-Za-z0-9-]{20,}/g],
  ["aws-access-key-id", /\bAKIA[0-9A-Z]{16}\b/g],
  ["google-api-key", /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ["npm-token", /\bnpm_[A-Za-z0-9]{36}\b/g],
  ["jwt", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  ["db-url-inline-credential", /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^:@/\s]+:[^@/\s]+@/gi],
  ["private-key-block", /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g],
];

// CLABE/cuenta: la frontera es numérica, no hexadecimal. Eximir toda adyacencia
// a-f permite envolver el número y evadir el gate. La excepción de FP queda
// acotada a la forma completa de digests hex comunes; no exime tokens hex
// arbitrarios. Sigue siendo accident-prevention, no defensa ante un evasor.
const FINANCIAL_NUMBER_RECOGNIZERS = [
  ["clabe", /(?<!\d)\d{18}(?!\d)/g],
  ["account", /(?<!\d)\d{10,11}(?!\d)/g],
];
const HEX_DIGEST_LENGTHS = new Set([16, 32, 40, 64]);
const HEX_CHAR_RE = /[0-9a-fA-F]/;

function isFullHexDigest(line, start, end) {
  let left = start;
  let right = end;
  while (left > 0 && HEX_CHAR_RE.test(line[left - 1])) left--;
  while (right < line.length && HEX_CHAR_RE.test(line[right])) right++;
  return HEX_DIGEST_LENGTHS.has(right - left);
}

function financialNumberCategoriesInLine(line) {
  const cats = [];
  for (const [name, re] of FINANCIAL_NUMBER_RECOGNIZERS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      if (isPlaceholder(m[0])) continue;
      if (isFullHexDigest(line, m.index, m.index + m[0].length)) continue;
      cats.push(name);
    }
  }
  return cats;
}

// Tarjeta: 15-16 dígitos con separadores opcionales, validada por Luhn (el Luhn
// descarta la mayoría de los runs numéricos que no son tarjetas → FP bajo).
const CARD_RE = /(?<![\d-])(?:\d[ -]?){15,16}(?![\d-])/g;

function cardCategoriesInLine(line) {
  const cats = [];
  for (const m of line.matchAll(CARD_RE)) {
    const token = m[0];
    if (isPlaceholder(token)) continue;
    const digits = token.replace(/[ -]/g, "");
    if (digits.length < 15 || digits.length > 16) continue;
    if (luhnValid(digits)) cats.push("card");
  }
  return cats;
}

/**
 * Categorías presentes en UNA línea. Devuelve nombres de categoría (con
 * repetición por cada hit), NUNCA el match. Base del reporte por-línea del gate.
 * @returns {string[]}
 */
export function scanLine(line) {
  const cats = [];
  for (const [name, re] of REGEX_RECOGNIZERS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      if (!isPlaceholder(m[0])) cats.push(name);
    }
  }
  cats.push(...financialNumberCategoriesInLine(line));
  cats.push(...cardCategoriesInLine(line));
  return cats;
}

/**
 * Cuenta hits en `text` (multilínea). Devuelve SOLO conteo + categorías únicas,
 * nunca el match (regla de hierro). Misma forma que countCredentialHits del
 * origen para compatibilidad de contrato.
 * @returns {{ total: number, categories: string[] }}
 */
export function countHits(text) {
  const seen = new Set();
  let total = 0;
  for (const line of text.split("\n")) {
    for (const cat of scanLine(line)) {
      total++;
      seen.add(cat);
    }
  }
  return { total, categories: [...seen] };
}

export function hasSensitive(text) {
  return countHits(text).total > 0;
}
