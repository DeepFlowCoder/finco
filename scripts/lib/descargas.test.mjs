// Tests de descargas — el join de cobertura + calendario que produce la vista de descargas.
// Fixtures SINTÉTICOS: etiquetas de cuenta, meses y días de corte inventados. Ni un monto,
// ni un número de cuenta, ni un PDF real.
//
// Se fija:
//   1. `cortesPorInstitucion` arma el mapa carpeta → corte y es fail-closed ante la colisión
//      de dos tarjetas del mismo folder con cortes distintos (no elige una).
//   2. `estaVencido` respeta el margen de gracia y NO inventa un vencido sin corte o con un
//      corte inválido.
//   3. La vista marca lo vencido PRIMERO, no predice fecha sin corte, y cuenta lo que debe.

import { test } from "node:test";
import assert from "node:assert/strict";
import { GRACIA_DIAS, cortesPorInstitucion, estaVencido, vistaDeDescargas } from "./descargas.mjs";

const C = (cuenta, filas) => ({ cuenta, filas });

test("cortesPorInstitucion arma el mapa y descarta lo que no es un corte real", () => {
  const m = cortesPorInstitucion([
    { etiqueta: "hsbc", institucion: "hsbc", corte: 11 },
    { etiqueta: "amex", institucion: "amex", corte: 19 },
    { etiqueta: "sin-institucion", institucion: null, corte: 5 },
    { etiqueta: "corte-invalido", institucion: "bbva", corte: 0 },
    { etiqueta: "corte-ausente", institucion: "santander/likeu", corte: null },
  ]);
  assert.equal(m.get("hsbc").corte, 11);
  assert.equal(m.get("amex").corte, 19);
  assert.ok(!m.has(""), "institucion vacía no es una clave de join");
  assert.equal(m.get("bbva").corte, null, "un corte 0 no es un día real");
  assert.equal(m.get("santander/likeu").corte, null, "un corte ausente queda null, no cero");
});

test("cortesPorInstitucion NO elige entre dos cortes del mismo folder", () => {
  const m = cortesPorInstitucion([
    { etiqueta: "a", institucion: "amex", corte: 19 },
    { etiqueta: "b", institucion: "amex", corte: 11 },
  ]);
  assert.equal(m.get("amex").corte, null);
  assert.equal(m.get("amex").ambiguo, true);
});

test("estaVencido: corte pasó hace ≥ gracia ⇒ vencido; recién cortado ⇒ no", () => {
  // corte 19 de 2026-08 = 2026-08-19; el 2026-09-15 pasaron 27 días.
  assert.equal(estaVencido("2026-08", 19, "2026-09-15", 7), true);
  // el corte fue ayer: dentro del margen, no es "atrasado".
  assert.equal(estaVencido("2026-09", 14, "2026-09-15", 7), false);
  // el corte todavía no pasó.
  assert.equal(estaVencido("2026-09", 19, "2026-09-15", 7), false);
  // justo en el borde: 7 días exactos ⇒ vencido (≥, no >).
  assert.equal(estaVencido("2026-08", 8, "2026-08-15", 7), true);
});

test("estaVencido NO inventa un vencido sin corte o con corte inválido", () => {
  assert.equal(estaVencido("2026-08", null, "2026-09-15", 7), false);
  assert.equal(estaVencido("2026-08", 0, "2026-09-15", 7), false);
  assert.equal(estaVencido("2026-08", 32, "2026-09-15", 7), false);
});

test("estaVencido: día 31 en un mes de 30 se ancla al último día real", () => {
  // 2026-02 tiene 28 días; corte 31 ⇒ 2026-02-28. El 2026-03-07 pasaron 7 días.
  assert.equal(estaVencido("2026-02", 31, "2026-03-07", 7), true);
  assert.equal(estaVencido("2026-02", 31, "2026-03-06", 7), false);
});

test("la vista marca lo vencido primero y lo dice sin adivinar", () => {
  const cortes = cortesPorInstitucion([
    { etiqueta: "hsbc", institucion: "hsbc", corte: 11 },
    { etiqueta: "amex", institucion: "amex", corte: 19 },
  ]);
  const v = vistaDeDescargas({
    hoy: "2026-09-15",
    cortes,
    cuentas: [
      // al día: nada que bajar
      C("hsbc", [{ periodo: "2026-07", estado: "cargado" }, { periodo: "2026-08", estado: "cargado" }]),
      // vencido: 2026-08 sin bajar, corte 19 (pasaron 27 días)
      C("amex", [{ periodo: "2026-07", estado: "cargado" }, { periodo: "2026-08", estado: "falta" }]),
      // sin corte: falta 2026-08 pero no se puede predecir
      C("_cuentas/santander/captacion", [{ periodo: "2026-08", estado: "falta" }]),
    ],
  });

  assert.equal(v.graciaDias, GRACIA_DIAS);

  // Lo vencido primero.
  assert.equal(v.filas[0].cuenta, "amex");
  assert.equal(v.filas[0].nVencidos, 1);
  assert.equal(v.filas[0].vencidos[0].periodo, "2026-08");
  assert.equal(v.filas[0].vencidos[0].corte, "2026-08-19");
  assert.equal(v.filas[0].vencidos[0].diasDesdeCorte, 27);
  assert.deepEqual(v.filas[0].faltan, ["2026-08"]);
  assert.equal(v.filas[0].proximo, "2026-09-19"); // el próximo corte de amex

  // La cuenta sin corte: dice "no establecido", sin fecha y sin vencido.
  const sinCorte = v.filas.find((f) => f.cuenta === "_cuentas/santander/captacion");
  assert.equal(sinCorte.corte, null);
  assert.equal(sinCorte.proximo, null);
  assert.equal(sinCorte.nVencidos, 0);
  assert.equal(sinCorte.nFaltan, 1);

  // Totales.
  assert.equal(v.total.nFaltan, 2);
  assert.equal(v.total.nVencidos, 1);
  assert.equal(v.total.nCuentasVencidas, 1);
  assert.equal(v.total.nCuentasSinCorte, 1);
});

test("el próximo corte mira hacia delante y cruza el año", () => {
  const cortes = cortesPorInstitucion([{ etiqueta: "hsbc", institucion: "hsbc", corte: 11 }]);
  // corte 11, hoy 2026-09-15: el corte de septiembre ya pasó ⇒ el próximo es octubre.
  const v = vistaDeDescargas({ hoy: "2026-09-15", cortes, cuentas: [C("hsbc", [])] });
  assert.equal(v.filas[0].proximo, "2026-10-11");
  // hoy 2026-12-20 ⇒ cruza a enero.
  const v2 = vistaDeDescargas({ hoy: "2026-12-20", cortes, cuentas: [C("hsbc", [])] });
  assert.equal(v2.filas[0].proximo, "2027-01-11");
});

test("sin corte en el mapa, la cuenta queda 'no establecida' aunque falten meses", () => {
  const v = vistaDeDescargas({
    hoy: "2026-09-15",
    cortes: new Map(),
    cuentas: [C("bbva", [{ periodo: "2026-08", estado: "falta" }])],
  });
  assert.equal(v.filas[0].corte, null);
  assert.equal(v.filas[0].proximo, null);
  assert.equal(v.filas[0].nVencidos, 0);
  assert.equal(v.total.nCuentasSinCorte, 1);
});

test("hoy inválido se rechaza en vez de producir una vista sin ancla temporal", () => {
  assert.throws(() => vistaDeDescargas({ hoy: "ayer", cuentas: [] }), /hoy debe ser YYYY-MM-DD/);
});
