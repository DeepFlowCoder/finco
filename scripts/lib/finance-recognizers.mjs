// finance-recognizers — recognizers of MX financial PII, credentials and identity (e-mail addresses,
// home-folder paths, private-network host names) for the privacy gate.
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
// FAIL-CLOSED: clabe / rfc / curp / card / account / credential / email / home-path / private-host
// are a hard block, without waiting for a legal opinion. El costo de un falso positivo es
// fricción local; el de una fuga, alto. Funciones puras → node-testables.
//
// PLACEHOLDER EXEMPTION, bounded to the matched token. It prevents accidents and is no defense against
// evasion (the origin's threat model: a deliberate leaker has simpler channels). `isPlaceholder`
// exempts a run of six or more equal characters or the markers EXAMPLE / REDACTED / SYNTHETIC /
// PLACEHOLDER. A CLABE, account or card number is made of digits, and a real one can hold six equal
// digits (zero padding), so it is exempt only when one digit fills it except for at most two places,
// the form that examples in specs and fixtures use (`000…0`, `000…01`, the test card `4111…1`). A
// card number qualifies only when written without separators: one typed in groups, such as the
// spaced test card in a question to the CFO, stays reported. An RFC or CURP holds a date, and the run
// exempts it only when that date has an impossible month.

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

// A UUID is not an RFC, an account or a card number. GitHub names each attachment of a pull request
// or an issue with a random UUID. About one in 320 has a last group of three letters a-f, six digits
// and three more characters (the shape of an RFC), one in 80 holds ten or eleven digits in a row in
// its last group (an account), and one in 2400 holds a run of digits across its groups that passes
// Luhn (a card). The exemption needs the whole match inside a whole UUID, `8-4-4-4-12` hex digits not
// glued to another letter or digit, so a value typed beside a UUID or after part of one, or one
// running past its end, is still reported.
const UUID_RE = /(?<![0-9A-Za-z])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9A-Za-z])/gi;

// A commit ID is not an RFC, an account or a card number either. Release notes cite a commit whole
// (40 lowercase hex digits, in their header and in each declared line) and by its declared line's
// name, `releases/lineas/<first 12 hex digits>.md`. Over 200000 random commit IDs, about one name in
// 65 held ten or eleven digits in a row (an account) or the shape of an RFC, and about one whole ID
// in 1600 held a run of digits that passes Luhn (a card); either one refused the notes. The card rule
// skips only the whole 40-digit form, not every digest length `isFullHexDigest` allows: a card written
// without spaces is itself a 16-digit hex token. Twelve hex digits outside a declared line's path are
// still judged.
const COMMIT_ID_RE = /(?<![0-9A-Za-z])[0-9a-f]{40}(?![0-9A-Za-z])/g;
const DECLARED_LINE_PREFIX = "releases/lineas/";
const DECLARED_LINE_RE = /(?<![0-9A-Za-z_.-])releases\/lineas\/[0-9a-f]{12}\.md(?![0-9A-Za-z])/g;

// `scanLine` finds a line's identifiers once and hands their spans down, so a line holding thousands
// of numbers is searched for identifiers once, not once per number.
function identifierSpansInLine(line) {
  const spans = Array.from(line.matchAll(UUID_RE), (m) => [m.index, m.index + m[0].length]);
  for (const m of line.matchAll(COMMIT_ID_RE)) spans.push([m.index, m.index + m[0].length]);
  for (const m of line.matchAll(DECLARED_LINE_RE)) {
    const start = m.index + DECLARED_LINE_PREFIX.length;
    spans.push([start, start + 12]);
  }
  return spans;
}

function isInsideIdentifier(identifierSpans, start, end) {
  return identifierSpans.some(([from, to]) => from <= start && end <= to);
}

// RFC and CURP: both carry a birth or founding date as YYMMDD right after their leading letters, so a
// real one always holds a month from 01 to 12. Six equal characters exempt one only when that month is
// impossible, as in the fixtures' `XAXX000000XXX`: 111111 (11 November 1911 or 2011) is a real date,
// and a run can also cross from a real date into the RFC homoclave.
const DATED_ID_RECOGNIZERS = [
  ["rfc", /\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\b/gi],
  ["curp", /\b[A-Z][AEIOUX][A-Z]{2}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/gi],
];

function hasPossibleMonth(token) {
  const month = Number(token.match(/\d{6}/)[0].slice(2, 4));
  return month >= 1 && month <= 12;
}

function datedIdCategoriesInLine(line, identifierSpans) {
  const cats = [];
  for (const [name, re] of DATED_ID_RECOGNIZERS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      if (isPlaceholder(m[0]) && !hasPossibleMonth(m[0])) continue;
      if (name === "rfc" && isInsideIdentifier(identifierSpans, m.index, m.index + m[0].length)) continue;
      cats.push(name);
    }
  }
  return cats;
}

// CLABE and account: the boundary is numeric, not hexadecimal. Exempting every a-f neighbor would let
// anyone wrap a number in letters and slip past the gate. The false-positive exemptions cover only the
// whole form of a common hex digest, a whole UUID and a declared line's name, never an arbitrary hex
// token. They prevent accidents and are no defense against evasion.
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

const NUMBER_PLACEHOLDER_SLACK = 2;

function isNumberPlaceholder(digits) {
  const longestRun = Math.max(...digits.match(/(\d)\1*/g).map((run) => run.length));
  return longestRun >= digits.length - NUMBER_PLACEHOLDER_SLACK;
}

function financialNumberCategoriesInLine(line, identifierSpans) {
  const cats = [];
  for (const [name, re] of FINANCIAL_NUMBER_RECOGNIZERS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      if (isNumberPlaceholder(m[0])) continue;
      if (isFullHexDigest(line, m.index, m.index + m[0].length)) continue;
      if (isInsideIdentifier(identifierSpans, m.index, m.index + m[0].length)) continue;
      cats.push(name);
    }
  }
  return cats;
}

// Card: 15-16 digits, optionally separated by spaces, hyphens or dots, checked with Luhn, which
// discards most digit runs that are not cards and keeps false positives low.
const CARD_RE = /(?<![\d-])(?:\d[ .-]?){15,16}(?![\d-])/g;

function cardCategoriesInLine(line, identifierSpans) {
  const cats = [];
  for (const m of line.matchAll(CARD_RE)) {
    const written = m[0].replace(/[ .-]$/, "");
    const digits = written.replace(/[ .-]/g, "");
    if (digits.length < 15 || digits.length > 16) continue;
    if (written === digits && isNumberPlaceholder(digits)) continue;
    if (isInsideIdentifier(identifierSpans, m.index, m.index + written.length)) continue;
    if (luhnValid(digits)) cats.push("card");
  }
  return cats;
}

// --- Identity: what points at a person or at a machine ------------------------
// What only the private marker list caught before (and the public CI does not have it). Each class
// is judged against a list of what is INVENTED: anything outside it is reported. A legitimate new
// string joins a list on purpose. The only exemptions by pattern are the three named below:
// reserved TLDs, the image-name suffix `@2x.png`, and every account under `users.noreply.github.com`.

// E-mail. The last label must start with a letter: a TLD is never numeric, and this keeps version
// pins such as `actions/checkout@v4.2.2` or `typescript@5.6.3` from reading as addresses.
// `git@github.com` and `noreply@github.com` are exempt only in full: another user at github.com
// is an address.
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z][A-Za-z0-9-]*)/g;
const INVENTED_TLDS = new Set(["invalid", "example", "test", "localhost"]); // RFC 2606 / 6761
const INVENTED_DOMAINS = new Set([
  "example.com", "example.org", "example.net", "ejemplo.com", "ejemplo.org", "ejemplo.mx", "users.noreply.github.com",
  // The spoofed-suffix address that `origen-local.test.mjs` proves is NOT accepted as the login.
  "ejemplo.invalid.evil",
]);
// Full addresses: the two GitHub service ones and the two FreeType lists that its license text
// names, vendored as is under `instalador/`.
const SERVICE_EMAILS = new Set(["git@github.com", "noreply@github.com", "freetype@nongnu.org", "freetype-devel@nongnu.org"]);
// `icon_16x16@2x.png`: the high-density image naming convention, not an address.
const IMAGE_SUFFIX_RE = /^\d+x\.(?:png|jpe?g|gif|webp|svg)$/i;

function inventedEmail(email, domain) {
  const d = domain.toLowerCase();
  if (SERVICE_EMAILS.has(email.toLowerCase())) return true;
  if (IMAGE_SUFFIX_RE.test(d)) return true;
  if (INVENTED_DOMAINS.has(d)) return true;
  return INVENTED_TLDS.has(d.slice(d.lastIndexOf(".") + 1));
}

// Home-folder path: `/Users/<name>`, `/home/<name>` and `C:\Users\<name>`. `runner` (GitHub's CI),
// `linuxbrew`, `shared`, `public` and `default` are not a person.
const HOME_PATH_RES = [
  /(?<![A-Za-z0-9_.-])\/(?:Users|home)\/([A-Za-z0-9._-]+)/g,
  /(?<![A-Za-z0-9_])[A-Za-z]:\\Users\\([A-Za-z0-9._ -]+)/g,
];
const INVENTED_NAMES = new Set([
  "x", "sint", "sintetico", "sintetica", "alguien", "usuario", "ejemplo", "example", "user", "runner", "linuxbrew", "shared", "public", "default",
]);

// Private-network host: Tailscale names a machine `<machine>.<tailnet>.ts.net`, and the tailnet
// label identifies a real network. The fixtures use the invented tailnets `tail0000` and
// `tailnet-sint`. Only the label before `.ts.net` is judged, so the pattern has no prefix to
// retry from every dot (a prefix made it quadratic on a long dotted line).
const PRIVATE_HOST_RE = /(?<![A-Za-z0-9-])([A-Za-z0-9-]+)\.ts\.net(?![A-Za-z0-9-])/gi;
const INVENTED_TAILNETS = new Set(["tail0000", "tailnet-sint"]);

function identityInLine(line) {
  const cats = [];
  EMAIL_RE.lastIndex = 0;
  for (const m of line.matchAll(EMAIL_RE)) {
    if (!inventedEmail(m[0], m[1])) cats.push("email");
  }
  for (const re of HOME_PATH_RES) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      if (!INVENTED_NAMES.has(m[1].toLowerCase())) cats.push("home-path");
    }
  }
  PRIVATE_HOST_RE.lastIndex = 0;
  for (const m of line.matchAll(PRIVATE_HOST_RE)) {
    if (!INVENTED_TAILNETS.has(m[1].toLowerCase())) cats.push("private-host");
  }
  return cats;
}

/**
 * Categorías presentes en UNA línea. Devuelve nombres de categoría (con
 * repetición por cada hit), NUNCA el match. Base del reporte por-línea del gate.
 * @returns {string[]}
 */
export function scanLine(line) {
  const identifierSpans = identifierSpansInLine(line);
  const cats = datedIdCategoriesInLine(line, identifierSpans);
  for (const [name, re] of REGEX_RECOGNIZERS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      if (!isPlaceholder(m[0])) cats.push(name);
    }
  }
  cats.push(...financialNumberCategoriesInLine(line, identifierSpans));
  cats.push(...cardCategoriesInLine(line, identifierSpans));
  cats.push(...identityInLine(line));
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
