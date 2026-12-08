// Tests de identidad-entidad — el cotejo de identidad de entidades por ETIQUETA. Sin valores
// financieros: sólo etiquetas sintéticas. Correr: node --test scripts/lib/identidad-entidad.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarEtiqueta, etiquetasEquivalentes, duplicadosDeEtiquetas } from "./identidad-entidad.mjs";

test("normalizarEtiqueta: minúsculas + trim + colapso de espacios + NFC", () => {
  assert.equal(normalizarEtiqueta("Terreno"), "terreno");
  assert.equal(normalizarEtiqueta("  Terreno "), "terreno");
  assert.equal(normalizarEtiqueta("Renta   doble  espacio"), "renta doble espacio");
  assert.equal(normalizarEtiqueta(null), "");
  assert.equal(normalizarEtiqueta(""), "");
  // NFC: misma palabra, dos composiciones Unicode → misma clave. NO pliega acentos.
  assert.equal(normalizarEtiqueta("caf\u00e9"), normalizarEtiqueta("cafe\u0301"), "é precompuesto vs e+combining son la MISMA clave");
  assert.notEqual(normalizarEtiqueta("caf\u00e9"), normalizarEtiqueta("cafe"), "el acento NO se pliega: café ≠ cafe");
});

test("etiquetasEquivalentes: mayúsculas y espacios no separan entidades", () => {
  assert.equal(etiquetasEquivalentes("Terreno", "terreno"), true);
  assert.equal(etiquetasEquivalentes("  Renta ", "renta"), true);
  assert.equal(etiquetasEquivalentes("Terreno", "Tiki"), false);
});

test("duplicadosDeEtiquetas: sólo los grupos con más de UNA etiqueta cruda distinta", () => {
  assert.deepEqual(duplicadosDeEtiquetas(["Renta", "Terreno", "Tiki", "terreno"]), [
    { clave: "terreno", etiquetas: ["Terreno", "terreno"] },
  ]);
  assert.deepEqual(duplicadosDeEtiquetas(["Renta", "Tiki"]), []);
  assert.deepEqual(duplicadosDeEtiquetas([]), []);
});
