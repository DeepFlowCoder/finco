// Tests of the bank-CSV reference (FINC-321). Intent source: the captain's request on FINC-154 —
// attach the bank's CSV as a reference to resolve a statement's difference; if it does not resolve,
// write nothing. Fixtures are the synthetic Santander debit statements (one misread, one clean).
// Sabotage verified: letting `proponerDesdeCsv` pair a date with two leftovers on a side turns the
// "ambiguous day" test red; skipping the arbiter turns the "does not reconcile" test red.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas, extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES } from "./pdf-estado.mjs";
import { arbitrarPorElCuadre } from "./doble-lectura.mjs";
import { proponerDesdeCsv, POR_CSV } from "./csv-de-referencia.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const DEB = PERFILES["santander-débito"];
const leer = (n) => parsePaginas(readFileSync(join(FIX, n), "utf8"));

const mal = leer("estado-santander-debito-mal-leido.xhtml");
const sano = leer("estado-santander-debito-sintetico.xhtml");
const leidoMal = extraerMovimientos(mal, { periodo: "2026-01", perfil: DEB });
const leidoSano = extraerMovimientos(sano, { periodo: "2026-01", perfil: DEB });
const totales = extraerTotales(mal, DEB);

/** The bank's export for the clean month: charges positive, credits negative, ISO dates. */
const csvDelBanco = (filas) => [["Fecha", "Descripción", "Importe"],
  ...filas.map((f) => [f.fecha, "x", (-f.monto_centavos / 100).toFixed(2)])];

test("precondition — the misread month does not reconcile and the clean one does", () => {
  assert.equal(verificarContraTotales(leidoMal.filas, totales, 0).ok, false);
  assert.equal(verificarContraTotales(leidoSano.filas, totales, 0).ok, true);
});

test("the CSV proposes the one row read differently and the arbiter reconciles it exactly", () => {
  const prop = proponerDesdeCsv(leidoMal.filas, csvDelBanco(leidoSano.filas));
  assert.equal(prop.ok, true);
  assert.deepEqual(prop.acusadas, ["p2:4"]);
  assert.equal(prop.propuestas[0].por, POR_CSV);
  const arb = arbitrarPorElCuadre({ filas: leidoMal.filas, propuestas: prop.propuestas, acusadas: prop.acusadas, totales });
  assert.equal(arb.resuelto, true);
  assert.equal(arb.cuadre.delta_centavos, 0);
});

test("a CSV that agrees with what was read proposes nothing", () => {
  const prop = proponerDesdeCsv(leidoMal.filas, csvDelBanco(leidoMal.filas));
  assert.deepEqual([prop.ok, prop.motivo], [false, "csv-no-explica-la-diferencia"]);
});

test("a CSV with the wrong amount on that day proposes it but the totals refuse it and nothing is corrected", () => {
  const falso = csvDelBanco(leidoSano.filas).map((r) => (r[2] === (-leidoSano.filas.find((f) => f.ref === "p2:4").monto_centavos / 100).toFixed(2) ? [r[0], r[1], "1.00"] : r));
  const prop = proponerDesdeCsv(leidoMal.filas, falso);
  assert.equal(prop.ok, true);
  const arb = arbitrarPorElCuadre({ filas: leidoMal.filas, propuestas: prop.propuestas, acusadas: prop.acusadas, totales });
  assert.deepEqual([arb.resuelto, arb.motivo, arb.filas], [false, "sigue-sin-cuadrar", undefined]);
});

test("a day with two leftover rows on one side is ambiguous: nothing is proposed", () => {
  const dia = leidoMal.filas.find((f) => f.ref === "p2:4").fecha;
  const filas = [...leidoMal.filas, { ref: "p9:9", fecha: dia, monto_centavos: -777 }];
  const prop = proponerDesdeCsv(filas, csvDelBanco(leidoSano.filas));
  assert.deepEqual([prop.ok, prop.motivo], [false, "csv-sin-pareja-unica"]);
});

test("a CSV without the Fecha and Importe columns is refused by name", () => {
  assert.deepEqual(proponerDesdeCsv(leidoMal.filas, [["a", "b"], ["1", "2"]]), { ok: false, motivo: "csv-sin-columnas" });
});

test("a CSV from another month (no row on the statement's dates) is refused by name", () => {
  const prop = proponerDesdeCsv(leidoMal.filas, [["Fecha", "Importe"], ["2020-01-02", "5.00"]]);
  assert.deepEqual([prop.ok, prop.motivo], [false, "csv-sin-filas-del-mes"]);
});
