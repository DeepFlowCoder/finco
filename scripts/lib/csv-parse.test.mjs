// Tests de csv-parse (RFC-4180) — node:test, sin deps, valores SINTÉTICOS.
// Correr: node --test scripts/lib/csv-parse.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "./csv-parse.mjs";

test("caso simple: 1 header + 2 filas", () => {
  const recs = parseCsv("a,b,c\n1,2,3\n4,5,6\n");
  assert.deepEqual(recs, [["a", "b", "c"], ["1", "2", "3"], ["4", "5", "6"]]);
});

test("coma embebida en campo citado NO separa", () => {
  const recs = parseCsv('fecha,desc\n2026-07-19,"OXXO, sucursal centro"\n');
  assert.equal(recs.length, 2);
  assert.deepEqual(recs[1], ["2026-07-19", "OXXO, sucursal centro"]);
});

test("ROJO del split viejo: newline embebido en campo citado → UN registro, no dos", () => {
  // El fixture: la 'direccion' trae un \n embebido (como el CSV real de comercios).
  const csv = 'fecha,direccion\n2026-07-19,"Av. Reforma 1\nCol. Juarez"\n';
  // Prueba de contraste: el splitter VIEJO (por línea) parte esto en 3 pedazos.
  const viejo = csv.split(/\r?\n/).filter((l) => l !== "");
  assert.equal(viejo.length, 3, "el split por-línea corrompe: 3 pedazos");
  // El parser RFC-4180 lo mantiene como 1 registro de datos con el \n preservado.
  const recs = parseCsv(csv);
  assert.equal(recs.length, 2, "header + 1 registro");
  assert.deepEqual(recs[1], ["2026-07-19", "Av. Reforma 1\nCol. Juarez"]);
});

test('comilla escapada "" → comilla literal', () => {
  const recs = parseCsv('a\n"dice ""hola"" y ya"\n');
  assert.deepEqual(recs[1], ['dice "hola" y ya']);
});

test("\\r\\n como terminador (CRLF) fuera de comillas", () => {
  const recs = parseCsv("a,b\r\n1,2\r\n");
  assert.deepEqual(recs, [["a", "b"], ["1", "2"]]);
});

test("\\r\\n DENTRO de comillas es dato (no termina registro)", () => {
  const recs = parseCsv('a\n"linea1\r\nlinea2"\n');
  assert.equal(recs.length, 2);
  assert.deepEqual(recs[1], ["linea1\r\nlinea2"]);
});

test("campo citado vacío se preserva", () => {
  const recs = parseCsv('a,b,c\n1,"",3\n');
  assert.deepEqual(recs[1], ["1", "", "3"]);
});

test("sin newline final: último registro se emite", () => {
  const recs = parseCsv("a,b\n1,2");
  assert.deepEqual(recs, [["a", "b"], ["1", "2"]]);
});

test("registro con 715 fragmentos simulados: N campos citados con \\n embebido → 1 registro", () => {
  // Simula el patrón real: un registro de 4 campos donde 2 traen \n embebido.
  const csv = 'f1,f2,f3,f4\n"a\nb","c,d","e\nf\ng","h"\n';
  const recs = parseCsv(csv);
  assert.equal(recs.length, 2);
  assert.equal(recs[1].length, 4, "4 campos pese a los \\n y comas embebidos");
  assert.deepEqual(recs[1], ["a\nb", "c,d", "e\nf\ng", "h"]);
});
