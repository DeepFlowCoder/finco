// tanda: rapida
// Source: FINC-61 — dates are read in words («9 oct», «octubre 2026»); a file name keeps its form.
import test from "node:test";
import assert from "node:assert/strict";
import { fechaCorta, fechaLarga, mesCorto, mesLargo, nombreDelMes } from "./fecha-palabras.mjs";

test("a day is read as «9 oct» and, in full, as «9 de octubre de 2026»", () => {
  assert.equal(fechaCorta("2026-10-09"), "9 oct");
  assert.equal(fechaLarga("2026-10-09"), "9 de octubre de 2026");
  assert.equal(fechaCorta("2026-03-01T14:00:00Z"), "1 mar");
});

test("a month is read as «octubre 2026», «oct 2026» or just «octubre»", () => {
  assert.equal(mesLargo("2026-10"), "octubre 2026");
  assert.equal(mesCorto("2026-10"), "oct 2026");
  assert.equal(nombreDelMes("2026-10"), "octubre");
});

test("what is not a date comes back as it was, never blank and never an invented day", () => {
  for (const f of [fechaCorta, fechaLarga, mesCorto, mesLargo, nombreDelMes]) {
    assert.equal(f("2026-13-40"), "2026-13-40");
    assert.equal(f("2026-03.pdf"), "2026-03.pdf");
    assert.equal(f(null), "");
  }
});
