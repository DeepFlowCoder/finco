// fill-rate.test — el fill rate por lado como INSTRUMENTO (recibo 0224), por su interfaz pública.
//
// Todo corre sobre fixtures 100% SINTÉTICOS que ya viven en el árbol, leídos con las MISMAS
// funciones de la ingesta (`parsePaginas` + `estadoDeLectura`). Las expectativas van LITERALES y
// derivadas a mano de los totales de cada fixture: una expectativa armada con la función bajo
// prueba no mide nada (lección del recibo 0175).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas, PERFILES } from "./pdf-estado.mjs";
import { estadoDeLectura } from "./reforzar-lectura.mjs";
import { sumasPorLado, subChequeoComposicion } from "./movimientos-composicion.mjs";
import {
  pctHonesto, ladoDeFill, medicionDeLectura, medicionDelMes, lineasDeMedicion, textoDeLado,
  GLOSA_FILL, COMANDO_MEDIR, ESTADOS_DE_LADO, VERSION_MEDICION,
} from "./fill-rate.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const leer = (f, perfil) => estadoDeLectura(parsePaginas(readFileSync(join(FIX, f), "utf8")), PERFILES[perfil], "2026-01");
const medir = (f, perfil) => medicionDeLectura(leer(f, perfil), { lectura: "produccion", motor: "tesseract", dpi: undefined });

// ── 1. el porcentaje no redondea hacia el verde ─────────────────────────────────────────────

test("pctHonesto: 100% SÓLO al centavo; por debajo trunca, por encima sube", () => {
  assert.equal(pctHonesto(5000, 5000), 100);
  assert.equal(pctHonesto(9996, 10000), 99, "99.96% no se rinde como 100%");
  assert.equal(pctHonesto(10004, 10000), 101, "100.04% no se rinde como 100%");
  assert.equal(pctHonesto(9950, 10000), 99);
  assert.equal(pctHonesto(15000, 10000), 150);
  assert.equal(pctHonesto(1, 1000), 0);
  assert.equal(pctHonesto(0, 1000), 0);
});

test("pctHonesto: sin un total positivo NO hay cociente (null, jamás 0% ni 100%)", () => {
  assert.equal(pctHonesto(0, 0), null);
  assert.equal(pctHonesto(500, 0), null);
  assert.equal(pctHonesto(500, null), null);
  assert.equal(pctHonesto(500, undefined), null);
  assert.equal(pctHonesto(NaN, 100), null);
});

test("ladoDeFill: los tres estados cerrados, con dirección", () => {
  assert.deepEqual(ladoDeFill(900, 1000, 3), { estado: "medido", pct: 90, filas: 3, direccion: "falta" });
  assert.deepEqual(ladoDeFill(1000, 1000, 2), { estado: "medido", pct: 100, filas: 2, direccion: "cuadra" });
  assert.deepEqual(ladoDeFill(0, 0, 0), { estado: "cero-declarado", pct: null, filas: 0, direccion: "cuadra" });
  assert.deepEqual(ladoDeFill(300, 0, 1), { estado: "cero-declarado", pct: null, filas: 1, direccion: "sobra" });
  assert.deepEqual(ladoDeFill(300, null, 1), { estado: "sin-total", pct: null, filas: 1, direccion: null });
  for (const l of [ladoDeFill(1, 2, 1), ladoDeFill(0, 0, 0), ladoDeFill(1, null, 1)]) {
    assert.ok(ESTADOS_DE_LADO.includes(l.estado));
  }
});

test("textoDeLado: <1% cuando hay filas y el cociente trunca a cero; los ceros se dicen como ceros", () => {
  assert.equal(textoDeLado(ladoDeFill(1, 1000, 1)), "<1%");
  assert.equal(textoDeLado(ladoDeFill(0, 1000, 0)), "0%");
  assert.equal(textoDeLado(ladoDeFill(0, 0, 0)), "0 de 0");
  assert.equal(textoDeLado(ladoDeFill(5, 0, 1)), ">0 sobre 0");
  assert.equal(textoDeLado(ladoDeFill(5, null, 1)), "sin total");
});

// ── 2. por LADO, sobre lecturas sintéticas reales ───────────────────────────────────────────

test("los porcentajes POR LADO salen de los totales que el estado declara (cuatro formas)", () => {
  // bbva sintético: el detalle cierra los dos lados ⇒ 100 / 100.
  let m = medir("estado-bbva-sintetico.xhtml", "bbva");
  assert.equal(m.totales.legibles, true);
  assert.deepEqual([m.cargos.pct, m.abonos.pct], [100, 100]);
  // Pie y resumen no concuerdan: los abonos del detalle suman 6000 contra 5000 del pie ⇒ 120.
  m = medir("estado-bbva-pie-y-resumen-no-concuerdan.xhtml", "bbva");
  assert.deepEqual([m.cargos.pct, m.abonos.pct], [100, 120]);
  assert.equal(m.abonos.direccion, "sobra");
  // Débito con un importe inflado: retiros 400000 contra 350000 (114.3%) ⇒ 115, depósitos 100.
  m = medir("estado-santander-debito-mal-leido.xhtml", "santander-débito");
  assert.deepEqual([m.cargos.pct, m.abonos.pct], [115, 100]);
  // Los dos lados cortos: 500000/550000 (90.9%) ⇒ 90 y 650000/750000 (86.7%) ⇒ 86.
  m = medir("estado-santander-debito-dos-lados-cortos.xhtml", "santander-débito");
  assert.deepEqual([m.cargos.pct, m.abonos.pct], [90, 86]);
  assert.deepEqual([m.cargos.filas, m.abonos.filas], [3, 3]);
});

test("un pie ilegible NO produce porcentajes: se nombra el motivo y no hay número que leer", () => {
  const m = medir("estado-santander-credito-pie-importe-ilegible.xhtml", "santander-crédito");
  assert.deepEqual(m.totales, { legibles: false, motivo: "importe-del-pie-ilegible" });
  assert.equal(m.cargos, null);
  assert.equal(m.abonos, null);
  const [l] = lineasDeMedicion(medicionDelMes({ sha: "x", firma: "y", produccion: m }));
  assert.match(l.texto, /totales ilegibles \[importe-del-pie-ilegible\]/);
});

test("un detalle declarado vacío sale «0 de 0», no 100% ni 0%", () => {
  const m = medir("estado-santander-debito-detalle-vacio.xhtml", "santander-débito");
  assert.equal(m.cargos.estado, "cero-declarado");
  assert.equal(m.abonos.estado, "cero-declarado");
  assert.match(lineasDeMedicion(medicionDelMes({ produccion: m }))[0].texto, /cargos 0 de 0 · abonos 0 de 0/);
});

test("la dirección por lado coincide con el sub-chequeo de la ingesta (una sola suma por lado)", () => {
  for (const [f, p] of [
    ["estado-bbva-pie-y-resumen-no-concuerdan.xhtml", "bbva"],
    ["estado-santander-debito-mal-leido.xhtml", "santander-débito"],
    ["estado-santander-debito-dos-lados-cortos.xhtml", "santander-débito"],
  ]) {
    const e = leer(f, p);
    const m = medicionDeLectura(e, { lectura: "produccion" });
    const sub = subChequeoComposicion(e.extraccion.filas, e.totales);
    assert.equal(m.cargos.direccion, sub.cargosDetalle_vs_nuevosCargos, f);
    assert.equal(m.abonos.direccion, sub.pagosDetalle_vs_pagosResumen, f);
  }
  assert.deepEqual(sumasPorLado([{ monto_centavos: -300 }, { monto_centavos: 200 }, { monto_centavos: 0 }]),
    { cargos: 300, pagos: 200, nCargos: 1, nPagos: 1 });
});

// ── 3. es una MEDICIÓN, y lo dice ────────────────────────────────────────────────────────────

test("la glosa dice que es una medición, no una verificación, y que no carga ni cambia veredictos", () => {
  assert.match(GLOSA_FILL, /MEDICIÓN/);
  assert.match(GLOSA_FILL, /no una verificación/);
  assert.match(GLOSA_FILL, /100% puede esconder filas mal leídas/);
  assert.match(GLOSA_FILL, /Nada de esto carga un mes ni cambia un veredicto/);
  assert.equal(COMANDO_MEDIR, "sh ops/cargar.sh medir");
  assert.ok(COMANDO_MEDIR.length <= 40, "la línea pegable entra en la terminal");
});

test("lineasDeMedicion: sin medir ofrece la puerta; el refuerzo lleva motor/dpi y la palabra de la compuerta", () => {
  assert.deepEqual(lineasDeMedicion(null), [{ rotulo: "sin medir", texto: COMANDO_MEDIR }]);
  const prod = medir("estado-santander-credito-mal-leido.xhtml", "santander-crédito");
  const ref = { ...medicionDeLectura(leer("estado-santander-credito-sintetico.xhtml", "santander-crédito"),
    { lectura: "refuerzo", motor: "vision", dpi: 600 }), adoptaria: true, motivo: null };
  const ls = lineasDeMedicion(medicionDelMes({ produccion: prod, refuerzo: ref }));
  assert.deepEqual(ls.map((l) => l.rotulo), ["producción", "refuerzo (vision 600)"]);
  assert.equal(ls[0].texto, "cargos 108% · abonos 100%");
  assert.equal(ls[1].texto, "cargos 100% · abonos 100% · la compuerta del refuerzo lo adoptaría");
  // Ninguna línea dice que el mes entra, está verificado o es cargable: eso lo decide la ingesta.
  for (const l of ls) assert.doesNotMatch(l.texto, /verificad|entra\b|cargable/i);
  const caido = lineasDeMedicion(medicionDelMes({ produccion: prod, refuerzo: { lectura: "refuerzo", no_corrio: "vision-ausente" } }));
  assert.equal(caido[1].texto, "no corrió [vision-ausente]");
});

test("LEAK-SAFE: la medición no lleva ni un importe, ni un total, ni una descripción", () => {
  for (const [f, p] of [
    ["estado-bbva-sintetico.xhtml", "bbva"],
    ["estado-santander-debito-mal-leido.xhtml", "santander-débito"],
    ["estado-santander-credito-mal-leido.xhtml", "santander-crédito"],
  ]) {
    const e = leer(f, p);
    const json = JSON.stringify(medicionDelMes({ sha: "s", firma: "f", produccion: medicionDeLectura(e, { lectura: "produccion" }) }));
    const centinelas = new Set([e.totales.cargos, e.totales.pagos, ...e.extraccion.filas.map((x) => Math.abs(x.monto_centavos))]
      .filter((n) => n > 999).map(String));
    for (const c of centinelas) assert.ok(!json.includes(c), `${f}: la medición filtra la cifra ${c}`);
    for (const x of e.extraccion.filas) {
      if (x.descripcion && x.descripcion.length > 3) assert.ok(!json.includes(x.descripcion), `${f}: filtra una descripción`);
    }
  }
});

test("medicionDelMes lleva su versión, su fecha y por qué no hay refuerzo", () => {
  const m = medicionDelMes({ sha: "s", firma: "f", perfil: "bbva", ocr: false, medidoEn: "2026-10-04", produccion: {}, sinRefuerzo: "sin-ocr" });
  assert.equal(m.version, VERSION_MEDICION);
  assert.equal(m.medido_en, "2026-10-04");
  assert.equal(m.refuerzo, null);
  assert.equal(m.sin_refuerzo, "sin-ocr");
});
