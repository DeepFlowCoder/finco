// tanda: rapida
// Source: the daily acts' change (dates in words on every page): a date is read as «9 oct» or «octubre 2026»;
// a file name or any other text keeps its form.
import test from "node:test";
import assert from "node:assert/strict";
import { fechaCorta, fechaConAnio, fechaLarga, fechaYHora, fechaOMes, mesCorto, mesLargo, nombreDelMes, nombreCortoDelMes } from "./fecha-palabras.mjs";

test("a day is read as «9 oct», «9 oct 2026» and, in full, «9 de octubre de 2026»", () => {
  assert.equal(fechaCorta("2026-10-09"), "9 oct");
  assert.equal(fechaConAnio("2026-10-09"), "9 oct 2026");
  assert.equal(fechaLarga("2026-10-09"), "9 de octubre de 2026");
});

test("a day with its time keeps the day, and shows the hour only where asked", () => {
  assert.equal(fechaCorta("2026-03-01T14:00:00Z"), "1 mar");
  assert.equal(fechaCorta("2026-03-01 14:05"), "1 mar");
  assert.equal(fechaYHora("2026-04-16 01:30"), "16 abr 2026, 01:30");
  assert.equal(fechaYHora("2026-04-16"), "16 abr 2026");
});

test("a month is read as «octubre 2026», «oct 2026», «octubre» or «oct»", () => {
  assert.equal(mesLargo("2026-10"), "octubre 2026");
  assert.equal(mesCorto("2026-10"), "oct 2026");
  assert.equal(nombreDelMes("2026-10"), "octubre");
  assert.equal(nombreCortoDelMes("2026-10"), "oct");
});

test("a value that may be a day or a month is worded; anything else is left alone", () => {
  assert.equal(fechaOMes("2027-03"), "marzo 2027");
  assert.equal(fechaOMes("2027-03-15"), "15 mar 2027");
  assert.equal(fechaOMes("12.5"), "12.5");
});

test("a file name that starts with a date is never cut to a date", () => {
  for (const nombre of ["2026-03-01.pdf", "2026-03.pdf", "2026-03-01-estado.pdf", "2026-03-01 estado"]) {
    for (const f of [fechaCorta, fechaConAnio, fechaLarga, fechaYHora, fechaOMes, mesCorto, mesLargo, nombreDelMes, nombreCortoDelMes]) assert.equal(f(nombre), nombre, `${f.name}(${nombre})`);
  }
});

test("an impossible day or month is not invented: it comes back as it was", () => {
  for (const f of ["2026-02-30", "2026-13-01", "2026-00-10", "2026-04-31", "2026-10-00", "2026-13"]) {
    assert.equal(fechaCorta(f), f);
  }
  for (const m of ["2026-13", "2026-00"]) assert.equal(mesLargo(m), m);
  assert.equal(fechaCorta("2028-02-29"), "29 feb", "a leap day is a day");
  assert.equal(fechaCorta("2026-02-29"), "2026-02-29", "and 2026 has none");
});

test("nothing is blank: null and undefined read as empty text", () => {
  for (const f of [fechaCorta, fechaConAnio, fechaLarga, fechaYHora, fechaOMes, mesCorto, mesLargo, nombreDelMes, nombreCortoDelMes]) {
    assert.equal(f(null), "");
    assert.equal(f(undefined), "");
  }
});
