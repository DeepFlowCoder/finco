// Tests del oráculo CSV — SPEC-F2§B6. Fixtures sintéticas (registros a mano). Correr:
//   node --test scripts/lib/oraculo-csv.test.mjs
//
// SABOTAJE (verificado en disco, recibo 0071): quitar la exigencia de unicidad (la rama
// `a>=1 && b>=1 ⇒ colisiones`) hace que el fixture §B6.3 cuente `matches_unicos` ⇒ test ROJO.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCsv } from "./csv-parse.mjs";
import { verificarContraTotales } from "./pdf-estado.mjs";
import { cruzarConOraculo, localizarResiduoContraPie, fechaCsvISO, importeCsvCentavos, cicloDelPeriodo, parseAllowlistCuentas, cargarAllowlistCuentas } from "./oraculo-csv.mjs";

const HEADER = ["Fecha", "Descripción", "Importe"];
const csv = (rows) => [HEADER, ...rows]; // rows: [fecha, desc, importe]
const ext = (filas) => ({ filas });

test("§B6 parser — fecha 'DD Mon YYYY' inglés → ISO; el orden lexicográfico MIENTE, se parsea", () => {
  assert.equal(fechaCsvISO("03 Jan 2026"), "2026-01-03");
  assert.equal(fechaCsvISO("5 Apr 2026"), "2026-04-05");
  assert.equal(fechaCsvISO("19 Aug 2026"), "2026-08-19");
  assert.equal(fechaCsvISO("10 Jun. 2026"), "2026-06-10"); // con punto
  assert.equal(fechaCsvISO("2026-06-10"), null);            // no es el formato del CSV
  // la trampa: "Apr" < "Jan" como texto, pero abril > enero como fecha
  assert.ok(fechaCsvISO("01 Apr 2026") > fechaCsvISO("28 Jan 2026"));
});

test("§B6 parser — Importe → centavos con signo (cargo + / crédito −, convención medida)", () => {
  assert.equal(importeCsvCentavos("1,234.56"), 123456);
  assert.equal(importeCsvCentavos("-500.00"), -50000);
  assert.equal(importeCsvCentavos("$300"), 30000);
  assert.equal(importeCsvCentavos("x"), null);
});

test("§B6 ciclo — corte 19: día 20 del mes anterior → día 19 del periodo", () => {
  assert.deepEqual(cicloDelPeriodo("2026-06", 19), { desde: "2026-05-20", hasta: "2026-06-19" });
});

test("§B6.1 — ciclo cubierto + crédito en ambos lados con match único ⇒ matches_unicos +1", () => {
  const filasCSV = csv([["10 Jun 2026", "ABONO", "-500.00"]]);
  const extract = ext([{ fecha: "2026-06-10", monto_centavos: 50000 }]); // crédito +1, |50000|
  const r = cruzarConOraculo(extract, filasCSV, { periodo: "2026-06", corte: 19 });
  assert.equal(r.verificable, true);
  assert.equal(r.matches_unicos, 1);
  assert.equal(r.csv_creditos, 1);
  assert.equal(r.colisiones, 0);
});

test("§B6.2 — crédito del CSV SIN contraparte capturada ⇒ sin_contraparte_extract +1 (el crédito perdido de Jun)", () => {
  const filasCSV = csv([["12 Jun 2026", "ABONO", "-300.00"]]);
  const extract = ext([]); // el extract no lo capturó (pre-§B8)
  const r = cruzarConOraculo(extract, filasCSV, { periodo: "2026-06", corte: 19 });
  assert.equal(r.verificable, true);
  assert.equal(r.sin_contraparte_extract, 1);
  assert.equal(r.matches_unicos, 0);
});

test("§B6.3 — dos candidatos al mismo monto+fecha ⇒ colisiones +1 y CERO matches de ese par", () => {
  const filasCSV = csv([["15 Jun 2026", "A", "200.00"], ["15 Jun 2026", "B", "200.00"]]);
  const extract = ext([{ fecha: "2026-06-15", monto_centavos: -20000 }]);
  const r = cruzarConOraculo(extract, filasCSV, { periodo: "2026-06", corte: 19 });
  assert.equal(r.colisiones, 1);
  assert.equal(r.matches_unicos, 0, "un candidato con >1 contraparte NUNCA es match");
});

test("§B6.4 — ciclo NO cubierto (2025-12, fuera del CSV) ⇒ NO-VERIFICABLE, sin conteos inventados", () => {
  const r = cruzarConOraculo(ext([]), csv([["10 Dec 2025", "X", "100.00"]]), { periodo: "2025-12", corte: 19 });
  assert.equal(r.verificable, false);
  assert.equal(r.motivo, "ciclo-no-cubierto");
  assert.equal(r.matches_unicos, undefined, "no-verificable no inventa conteos");
});

test("§B6.5 — LEAK-SAFE: la salida serializada del cruce no lleva monto, fecha-de-fila ni descripción", () => {
  const filasCSV = csv([["10 Jun 2026", "COMERCIO SECRETO", "9,876.54"]]);
  const extract = ext([{ fecha: "2026-06-10", monto_centavos: -987654, descripcion: "COMERCIO SECRETO" }]);
  const r = cruzarConOraculo(extract, filasCSV, { periodo: "2026-06", corte: 19 });
  const s = JSON.stringify(r);
  assert.ok(!/9876|987654|COMERCIO|SECRETO/.test(s), "ni monto ni descripción pueden filtrarse");
  assert.ok(!/2026-06-10/.test(s), "ninguna fecha de fila; sólo el ciclo (frontera) es admisible");
});

// --- SPEC-F2§B6 (enmienda) — ALLOWLIST de cuentas: el export es multi-tarjeta de UNA cuenta ---
// header con columna Cuenta; valores sintéticos (jamás los reales, que son opacos y locales).
const csvCta = (rows) => [["Fecha", "Descripción", "Cuenta", "Importe"], ...rows];

test("§B6-allow.1 — todos los valores de Cuenta en la allowlist ⇒ verificable + cuentas_en_csv", () => {
  const filasCSV = csvCta([["10 Jun 2026", "ABONO", "TITULAR", "-500.00"], ["11 Jun 2026", "COMPRA", "ADIC1", "200.00"]]);
  const r = cruzarConOraculo(ext([{ fecha: "2026-06-10", monto_centavos: 50000 }]), filasCSV, { periodo: "2026-06", corte: 19, allowlist: ["TITULAR", "ADIC1"] });
  assert.equal(r.verificable, true);
  assert.equal(r.cuentas_en_csv, 2, "titular + adicional, misma cuenta");
  assert.equal(r.matches_unicos, 1);
});

test("§B6-allow.2 — un valor de Cuenta FUERA de la allowlist (otra cuenta) ⇒ NO-VERIFICABLE", () => {
  const filasCSV = csvCta([["10 Jun 2026", "ABONO", "TITULAR", "-500.00"], ["11 Jun 2026", "COMPRA", "AMEX2_AJENA", "200.00"]]);
  const r = cruzarConOraculo(ext([]), filasCSV, { periodo: "2026-06", corte: 19, allowlist: ["TITULAR"] });
  assert.equal(r.verificable, false);
  assert.equal(r.motivo, "cuentas-desconocidas");
  assert.equal(r.cuentas_desconocidas, 1, "la cuenta ajena no entra en silencio");
  assert.equal(r.matches_unicos, undefined);
});

test("§B6-allow.3 — FAIL-CLOSED: columna Cuenta con valores + SIN allowlist ⇒ NO-VERIFICABLE (todo desconocido)", () => {
  const filasCSV = csvCta([["10 Jun 2026", "X", "TITULAR", "-500.00"]]);
  const r = cruzarConOraculo(ext([]), filasCSV, { periodo: "2026-06", corte: 19 }); // sin allowlist
  assert.equal(r.verificable, false);
  assert.equal(r.motivo, "cuentas-desconocidas");
});

test("§B6-allow loader — parseAllowlistCuentas: acepta array pelón y {cuentas:[]}; FAIL-CLOSED en el resto", () => {
  assert.deepEqual(parseAllowlistCuentas('["a","b"]'), { ok: true, cuentas: ["a", "b"] });
  assert.deepEqual(parseAllowlistCuentas('{"cuentas":["a"]}'), { ok: true, cuentas: ["a"] });
  assert.equal(parseAllowlistCuentas("['a','b']").ok, false, "comillas simples = JSON inválido");
  assert.equal(parseAllowlistCuentas("['a','b']").motivo, "json-malformado");
  assert.equal(parseAllowlistCuentas("[]").motivo, "allowlist-vacia");
  assert.equal(parseAllowlistCuentas('{"cuentas":[1,2]}').motivo, "valores-no-string-o-vacios");
  assert.equal(parseAllowlistCuentas('{"otra":["a"]}').motivo, "forma-inesperada");
  // MAPA cuenta→carpeta (actividad provisional con varias tarjetas): las cuentas siguen siendo las llaves
  assert.deepEqual(parseAllowlistCuentas('{"cuentas":{"a":"amex","b":"amex/Amex2"}}'),
    { ok: true, cuentas: ["a", "b"], institucionDe: { a: "amex", b: "amex/Amex2" } });
  assert.equal(parseAllowlistCuentas('{"cuentas":{"a":""}}').motivo, "carpeta-no-string-o-vacia");
  assert.equal(parseAllowlistCuentas('{"cuentas":{"a":1}}').motivo, "carpeta-no-string-o-vacia");
  assert.equal(parseAllowlistCuentas('{"cuentas":{}}').motivo, "allowlist-vacia");
  // LEAK-SAFE: el resultado de un error nunca lleva los valores (centinelas distintivos)
  assert.ok(!/CENTINELA/.test(JSON.stringify(parseAllowlistCuentas("['CENTINELA_UNO','CENTINELA_DOS']"))), "el error no filtra valores");
});

test("§B6-allow loader — cargarAllowlistCuentas: archivo ausente ⇒ fail-closed (no explota)", () => {
  const r = cargarAllowlistCuentas("/ruta/que/no/existe/oraculo-cuentas.json");
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "archivo-ausente");
});

test("§B6-BBVA — el oráculo localiza el residuo exacto contra el pie sin mover CUADRE", () => {
  const filasCSV = parseCsv(readFileSync("tests/fixtures/pdf-estado/oraculo-bbva-residuo.csv", "utf8"));
  const extract = ext([
    { fecha: "2026-04-03", monto_centavos: -4000 },
    { fecha: "2026-04-08", monto_centavos: -6000 },
    { fecha: "2026-04-12", monto_centavos: -1500 },
  ]);
  const totales = { verificable: true, cargos: 1500, pagos: 0 };
  const cuadre = verificarContraTotales(extract.filas, totales, 0);
  assert.equal(cuadre.ok, false, "el juez real ve el descuadre antes del oráculo");

  const antes = localizarResiduoContraPie(extract, [], cuadre);
  assert.equal(antes.verificable, false, "sin fuente independiente se NIEGA: un subconjunto que suma no identifica nada");

  const despues = localizarResiduoContraPie(extract, filasCSV, cuadre);
  assert.deepEqual(despues, {
    verificable: true,
    localizado: true,
    veredicto: "cuadra",
    filas_localizadas: 2,
    posiciones: [1, 2],
    candidatos_unicos: 3,
  });
  assert.equal(JSON.stringify(despues).match(/4000|6000|10000|CARGO|2026-04/g), null,
    "leak-safe: publica conteos y posiciones, nunca importes, descripciones ni fechas");
});
