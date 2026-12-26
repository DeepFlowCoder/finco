// month-helpers — an invented month-helpers module and a rewrite of it, for the tests of each privacy reader that
// checks the added lines it read against git's `--numstat`. The module is shaped like finco's own: a table, then
// documented functions apart by a blank line. Rewriting both halves of the first body around the blank line it
// keeps, above a long unchanged tail, is a change git pairs one way at zero context (`-U0`) and another at its
// default context: at zero context git first drops the files' shared tail in 1024-byte blocks, and with fewer lines
// left xdiff treats the repeated blank line another way. Its text is the case: edit a line and it may be gone.

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const rowFunction = (i, body) => [`/** Row ${i} of the board: a month number turned into its row. */`, `export function fila${i}(mes) {`, ...body, "}", ""];
const body = (i) => [
  `  const nombre = MESES[(mes + ${i}) % 12];`, "  const corto = nombre.slice(0, 3);", "  const largo = nombre.length;", "  const par = mes % 2 === 0;",
  "",
  "  const fila = { mes, nombre, corto };", "  fila.largo = largo;", "  fila.par = par;", `  return { ...fila, orden: ${i} };`,
];
const REWRITTEN = [
  "  const indice = (mes + 12) % 12;", "  const nombre = MESES[indice];", "  const corto = nombre.slice(0, 3).toUpperCase();", "  const par = indice % 2 === 0;",
  "",
  "  const fila = { mes, indice, nombre, corto, par };", "  fila.largo = nombre.length;", "  fila.orden = 0;", "  return fila;",
];
const module = (first) => [
  "// Month helpers for the board.", "", "export const MESES = [", ...MONTHS.map((m) => `  "${m}",`), "];", "",
  ...rowFunction(0, first), ...Array.from({ length: 10 }, (_, i) => rowFunction(i + 1, body(i + 1))).flat(),
].join("\n");

/** `before` and `after` are the module's text; `added` is how many lines git counts as added between them. */
export const monthHelpers = { before: module(body(0)), after: module(REWRITTEN), added: REWRITTEN.length };
