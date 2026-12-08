// Tests de custodia — node:test, sin deps.
//
// Los fixtures son SINTÉTICOS y viven trackeados en `tests/fixtures/custodia/`
// (auditables de forma independiente, cero dependencia de estado de sesión). Los
// hashes se computan en runtime — ningún digest queda como literal en el árbol.
//
// Correr: node --test scripts/lib/custodia.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  detectFormato,
  detectPeriodo,
  periodoValido,
  sha256,
  parseRegistro,
  esDuplicado,
  verificarIngreso,
  formatRegistroLine,
} from "./custodia.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "custodia");
const NOMBRE_BIEN = "BANCO-SYNTHETIC_2026-07_estado.csv";
const contenidoBien = readFileSync(join(FIX, NOMBRE_BIEN));

test("detectFormato reconoce pdf/csv y rechaza lo demás", () => {
  assert.equal(detectFormato("x.csv"), "csv");
  assert.equal(detectFormato("x.PDF"), "pdf");
  assert.equal(detectFormato("x.txt"), null);
  assert.equal(detectFormato("sin-extension"), null);
});

test("periodoValido exige YYYY-MM con mes 01–12", () => {
  assert.ok(periodoValido("2026-07"));
  assert.ok(!periodoValido("2026-13"));
  assert.ok(!periodoValido("2026/07"));
  assert.ok(!periodoValido(""));
});

test("detectPeriodo lee el periodo del NOMBRE (metadato), null si no hay señal", () => {
  assert.equal(detectPeriodo(NOMBRE_BIEN), "2026-07");
  assert.equal(detectPeriodo("BANCO_202608_estado.csv"), "2026-08");
  assert.equal(detectPeriodo("estado-sin-fecha.csv"), null);
});

test("sha256 es determinista para el mismo contenido", () => {
  assert.equal(sha256(contenidoBien), sha256(contenidoBien));
  assert.match(sha256(contenidoBien), /^[0-9a-f]{64}$/);
});

test("VERDE: ingreso sintético bien formado pasa y el record es sólo metadatos", () => {
  const v = verificarIngreso({
    filename: NOMBRE_BIEN,
    contenido: contenidoBien,
    institucion: "BANCO-SYNTHETIC",
    periodo: "2026-07",
    registro: [],
  });
  assert.ok(v.ok);
  assert.deepEqual(v.motivos, []);
  // El record NO contiene montos ni contenido: sólo estas 5 llaves de metadato.
  assert.deepEqual(Object.keys(v.record).sort(), ["archivo", "formato", "institucion", "periodo", "sha256"]);
});

test("ROJO: institución ausente ⇒ RECHAZADO [institucion-ausente]", () => {
  const v = verificarIngreso({ filename: NOMBRE_BIEN, contenido: contenidoBien, institucion: "", periodo: "2026-07" });
  assert.ok(!v.ok);
  assert.ok(v.motivos.includes("institucion-ausente"));
  assert.equal(v.record, null);
});

test("ROJO: periodo ausente ⇒ RECHAZADO [periodo-ausente]", () => {
  const v = verificarIngreso({ filename: NOMBRE_BIEN, contenido: contenidoBien, institucion: "BANCO-SYNTHETIC", periodo: "" });
  assert.ok(!v.ok);
  assert.ok(v.motivos.includes("periodo-ausente"));
});

test("ROJO: periodo declarado contradice al detectado en el nombre", () => {
  const v = verificarIngreso({
    filename: NOMBRE_BIEN, // trae 2026-07
    contenido: contenidoBien,
    institucion: "BANCO-SYNTHETIC",
    periodo: "2026-08", // declarado distinto
  });
  assert.ok(!v.ok);
  assert.ok(v.motivos.includes("periodo-declarado-vs-detectado"));
});

test("ROJO: formato no soportado ⇒ RECHAZADO [formato-no-soportado]", () => {
  const v = verificarIngreso({
    filename: "nota-SYNTHETIC.txt",
    contenido: "no soy un estado de cuenta",
    institucion: "BANCO-SYNTHETIC",
    periodo: "2026-07",
  });
  assert.ok(!v.ok);
  assert.ok(v.motivos.includes("formato-no-soportado"));
});

test("ROJO: duplicado por hash ⇒ RECHAZADO [duplicado-por-hash]", () => {
  // Primer ingreso pasa; se registra su línea y se re-parsea como bitácora previa.
  const primero = verificarIngreso({ filename: NOMBRE_BIEN, contenido: contenidoBien, institucion: "BANCO-SYNTHETIC", periodo: "2026-07", registro: [] });
  const linea = formatRegistroLine(primero.record, "2026-08-03T00:00:00Z");
  const registroPrevio = parseRegistro(`${linea}\n`);
  assert.equal(registroPrevio.length, 1);
  // Segundo ingreso del MISMO contenido contra esa bitácora → duplicado.
  const segundo = verificarIngreso({ filename: NOMBRE_BIEN, contenido: contenidoBien, institucion: "BANCO-SYNTHETIC", periodo: "2026-07", registro: registroPrevio });
  assert.ok(!segundo.ok);
  assert.ok(segundo.motivos.includes("duplicado-por-hash"));
  assert.ok(esDuplicado(primero.sha, registroPrevio));
});

test("parseRegistro salta header/separador y sólo levanta filas con sha256", () => {
  const primero = verificarIngreso({ filename: NOMBRE_BIEN, contenido: contenidoBien, institucion: "BANCO-SYNTHETIC", periodo: "2026-07" });
  const doc = [
    "| fecha_ingreso | institucion | periodo | sha256 | archivo | formato |",
    "|---|---|---|---|---|---|",
    formatRegistroLine(primero.record, "2026-08-03T00:00:00Z"),
  ].join("\n");
  const recs = parseRegistro(doc);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].institucion, "BANCO-SYNTHETIC");
});

test("LEAK-SAFE: el veredicto no expone ningún byte del contenido", () => {
  const v = verificarIngreso({ filename: NOMBRE_BIEN, contenido: contenidoBien, institucion: "BANCO-SYNTHETIC", periodo: "2026-07" });
  const blob = JSON.stringify(v);
  // "PAGO SERVICIO" y "SALDO INICIAL" existen SÓLO en el cuerpo del CSV.
  assert.ok(!blob.includes("PAGO SERVICIO"));
  assert.ok(!blob.includes("SALDO INICIAL"));
  assert.ok(!blob.includes("1129.50"));
});
