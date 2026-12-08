// Tests de regresion-estados — SPEC-F2§B1. El extract canónico se bendice y se defiende.
// Fixtures sintéticas, sin PDFs, sin leer data/. Correr: node --test scripts/lib/regresion-estados.test.mjs
//
// SABOTAJES (verificados en disco):
//  - Sacar `monto_centavos` de CAMPOS_COMPARADOS (la comparación ignora el monto) ⇒ §B1.2 ROJO.
//  - Sacar 'sin-bendecir' de exitDeCorrida (cuenta como verde) ⇒ §B1.3 ROJO.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  construirExtracto, serializar, comparar, reporteDivergencia,
  rutaEsperado, validarBendicion, entradaBendicion, exitDeCorrida,
} from "./regresion-estados.mjs";

// filas al estilo de extraerMovimientos (fecha, descripcion, monto_centavos, saldo_centavos)
const FILAS = [
  { fecha: "2026-01-05", descripcion: "compra a", monto_centavos: -12345, saldo_centavos: null },
  { fecha: "2026-01-06", descripcion: "compra b", monto_centavos: -67890, saldo_centavos: null },
  { fecha: "2026-01-20", descripcion: "pago", monto_centavos: 50000, saldo_centavos: null },
];
const META = { institucion: "amex", periodo: "2026-01", formato: "pdf", origen_sha256: "abc123" };

test("§B1.1 — bendecido + re-extracción idéntica ⇒ verde", () => {
  const esperado = construirExtracto(META, FILAS);
  const obtenido = construirExtracto(META, FILAS);
  const cmp = comparar(esperado, obtenido);
  assert.equal(cmp.ok, true);
  assert.equal(exitDeCorrida([{ estado: "verde" }]), 0);
});

test("§B1 — construirExtracto asigna ordinales 1..N y serializar es determinista", () => {
  const ex = construirExtracto(META, FILAS);
  assert.deepEqual(ex.filas.map((f) => f.ordinal), [1, 2, 3]);
  // mismo insumo ⇒ mismos bytes; el orden de las claves de entrada no altera la salida
  const a = serializar(ex);
  const b = serializar(construirExtracto({ origen_sha256: "abc123", periodo: "2026-01", formato: "pdf", institucion: "amex" }, FILAS));
  assert.equal(a, b);
  // round-trip: parsear el serializado y re-comparar ⇒ verde
  assert.equal(comparar(ex, JSON.parse(a)).ok, true);
});

test("§B1.2 — una fila con monto alterado ⇒ divergencia que nombra ordinal y campo, sin el valor", () => {
  const esperado = construirExtracto(META, FILAS);
  const alteradas = FILAS.map((f, i) => (i === 1 ? { ...f, monto_centavos: -99999 } : f));
  const obtenido = construirExtracto(META, alteradas);
  const cmp = comparar(esperado, obtenido);
  assert.equal(cmp.ok, false);
  assert.equal(cmp.divergencias.length, 1);
  assert.equal(cmp.divergencias[0].ordinal, 2);
  assert.ok(cmp.divergencias[0].campos.includes("monto_centavos"));
  assert.equal(exitDeCorrida([{ estado: "divergencia" }]), 1);
  // el reporte no filtra ningún monto
  const salida = reporteDivergencia(cmp, { archivo: "estado.pdf", institucion: "amex", periodo: "2026-01" }).join("\n");
  assert.ok(!salida.includes("99999"));
  assert.ok(!salida.includes("67890"));
});

test("§B1.3 — archivo sin esperado ⇒ sin-bendecir, exit 1 (ciego ≠ verde)", () => {
  assert.equal(exitDeCorrida([{ estado: "verde" }, { estado: "sin-bendecir" }]), 1);
  // y sigue siendo 1 aunque todo lo demás esté verde
  assert.equal(exitDeCorrida([{ estado: "sin-bendecir" }]), 1);
});

test("§B1.4 — bendecir no se pisa; rebendecir exige --file y --motivo", () => {
  // --bendecir sobre archivo YA bendecido ⇒ RECHAZADO
  assert.equal(validarBendicion({ existeEsperado: true }).ok, false);
  assert.equal(validarBendicion({ existeEsperado: true }).motivo, "ya-bendecido");
  // --bendecir sobre archivo sin esperado ⇒ OK
  assert.equal(validarBendicion({ existeEsperado: false }).ok, true);
  // --rebendecir sin --motivo ⇒ RECHAZADO
  assert.equal(validarBendicion({ existeEsperado: true, rebendecir: true, file: "x.pdf" }).ok, false);
  assert.equal(validarBendicion({ existeEsperado: true, rebendecir: true, file: "x.pdf" }).motivo, "rebendecir-sin-motivo");
  // --rebendecir sin --file ⇒ RECHAZADO
  assert.equal(validarBendicion({ existeEsperado: true, rebendecir: true, motivo: "reformateo" }).motivo, "rebendecir-sin-file");
  // --rebendecir con ambos ⇒ OK
  assert.equal(validarBendicion({ existeEsperado: true, rebendecir: true, file: "x.pdf", motivo: "reformateo" }).ok, true);
});

test("§B1.5 — fuga adversarial: monto distintivo $9,876.54 no aparece en la salida de divergencia", () => {
  const esperado = construirExtracto(META, FILAS);
  // 9876.54 → 987654 centavos; el bendecido tiene otro valor en esa fila
  const alteradas = FILAS.map((f, i) => (i === 0 ? { ...f, monto_centavos: -987654 } : f));
  const obtenido = construirExtracto(META, alteradas);
  const cmp = comparar(esperado, obtenido);
  const salida = reporteDivergencia(cmp, { archivo: "estado.pdf", institucion: "amex", periodo: "2026-01" }).join("\n");
  assert.ok(!salida.includes("9,876"), "no debe filtrar el monto formateado");
  assert.ok(!salida.includes("987654"), "no debe filtrar el monto en centavos");
  // pero SÍ nombra la fila divergente
  assert.ok(salida.includes("1["));
});

test("§B1 — I/O de bendición: escribe donde no hay esperado, deja huella; no lee data/", () => {
  const dir = mkdtempSync(join(tmpdir(), "b1-"));
  try {
    const ruta = rutaEsperado(dir, "amex", "2026-01");
    assert.equal(existsSync(ruta), false);
    // primera bendición: se permite y se escribe
    assert.equal(validarBendicion({ existeEsperado: existsSync(ruta) }).ok, true);
    mkdirSync(dirname(ruta), { recursive: true });
    writeFileSync(ruta, serializar(construirExtracto(META, FILAS)));
    assert.equal(existsSync(ruta), true);
    // segunda bendición sobre el mismo: RECHAZADA
    assert.equal(validarBendicion({ existeEsperado: existsSync(ruta) }).ok, false);
    // rebendición deja huella append-only con sha viejo→nuevo + motivo
    const log = join(dir, "bendiciones.log");
    writeFileSync(log, entradaBendicion({ fecha: "2026-08-11", archivo: "estado.pdf", shaViejo: "abc123", shaNuevo: "def456", motivo: "reformateo del emisor" }));
    const linea = JSON.parse(readFileSync(log, "utf8").trim());
    assert.equal(linea.sha_viejo, "abc123");
    assert.equal(linea.sha_nuevo, "def456");
    assert.equal(linea.motivo, "reformateo del emisor");
    // round-trip del esperado escrito
    assert.equal(comparar(JSON.parse(readFileSync(ruta, "utf8")), construirExtracto(META, FILAS)).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§B1 — filas de más / de menos se nombran como sobrante / faltante", () => {
  const esperado = construirExtracto(META, FILAS);
  const obtenido = construirExtracto(META, FILAS.slice(0, 2)); // falta la 3
  const cmp = comparar(esperado, obtenido);
  assert.equal(cmp.ok, false);
  assert.equal(cmp.filasEsperadas, 3);
  assert.equal(cmp.filasObtenidas, 2);
  assert.deepEqual(cmp.divergencias, [{ ordinal: 3, campos: ["fila-faltante"] }]);
});
