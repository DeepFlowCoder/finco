// pesos.test — the one money formatter: its formats, its sign, fractional centavos, and the copy of
// it that runs in the browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { FORMATOS_DE_PESOS, PESOS_PARA_EL_NAVEGADOR, pesos } from "./pesos.mjs";

test("pesos writes whole centavos with thousands and a U+2212 minus", () => {
  assert.equal(pesos(0), "$0.00");
  assert.equal(pesos(5), "$0.05");
  assert.equal(pesos(123456), "$1,234.56");
  assert.equal(pesos(123456789), "$1,234,567.89");
  assert.equal(pesos(-150), "−$1.50");
});

test("pesos formats of D1 = a: redondo to read, pago with its cents when they are not zero (receipt 0358)", () => {
  assert.equal(pesos(123456, { formato: "exacto" }), pesos(123456), "exacto is the default");
  assert.equal(pesos(123456, { formato: "redondo" }), "$1,235", "half rounds up");
  assert.equal(pesos(123449, { formato: "redondo" }), "$1,234");
  assert.equal(pesos(-123450, { formato: "redondo" }), "−$1,235");
  assert.equal(pesos(-49, { formato: "redondo" }), "$0", "a negative written as zero has no sign");
  assert.equal(pesos(95276, { formato: "pago" }), "$952.76", "what is paid is not rounded");
  assert.equal(pesos(45000, { formato: "pago" }), "$450");
  assert.equal(pesos(-150, { formato: "pago" }), "−$1.50");
  assert.throws(() => pesos(100, { formato: "aprox" }), /unknown format/);
});

test("a fractional centavo amount is written to its nearest centavo, half away from zero", () => {
  assert.equal(pesos(12345.6), "$123.46");
  assert.equal(pesos(12345.4), "$123.45");
  assert.equal(pesos(12345.5), "$123.46");
  assert.equal(pesos(-12345.5), "−$123.46");
  assert.equal(pesos(99999.7), "$1,000.00", "the carry reaches the pesos");
  assert.equal(pesos(-0.4), "$0.00", "an amount written as zero has no sign");
  assert.equal(pesos(44999.6, { formato: "pago" }), "$450");
  assert.equal(pesos(12349.6, { formato: "redondo" }), "$123", "redondo rounds the raw amount once, not the centavo first");
});

test("the browser copy is the same formatter: run alone in an empty context it writes the same text", () => {
  const navegador = runInNewContext(`${PESOS_PARA_EL_NAVEGADOR}\n({ pesos, FORMATOS_DE_PESOS });`, {});
  assert.deepEqual([...navegador.FORMATOS_DE_PESOS], [...FORMATOS_DE_PESOS]);
  const montos = [0, 5, -5, 100, -150, 123456, -123456, 123456789, 12345.6, -12345.5, 99999.7, -0.4, 45000, -49];
  for (const formato of FORMATOS_DE_PESOS) {
    for (const c of montos) assert.equal(navegador.pesos(c, { formato }), pesos(c, { formato }), `${c} ${formato}`);
  }
  assert.throws(() => navegador.pesos(1, { formato: "aprox" }), /unknown format/);
});
