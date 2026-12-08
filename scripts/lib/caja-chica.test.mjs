// Tests de caja-chica — node:test, sin deps.
//
// Fixtures SINTÉTICOS (montos ficticios) en `tests/fixtures/caja-chica/`. El monto
// real del titular nunca toca los tests. El test FRONTERA DURA hornea el punto de la
// cláusula: el fail-open NUNCA aplica a privacidad.
//
// Correr: node --test scripts/lib/caja-chica.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { aplicaExencion, validarCajaChica, declararCajaChica, estadoCajaChica, parseMontoMXN } from "./caja-chica.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "caja-chica");
const config = JSON.parse(readFileSync(join(FIX, "config-sintetica.json"), "utf8"));

test("FRONTERA DURA: el fail-open aplica a presupuesto/tracking — NUNCA a privacidad", () => {
  assert.equal(aplicaExencion("presupuesto"), true);
  assert.equal(aplicaExencion("tracking"), true);
  // El punto de la cláusula: privacidad JAMÁS es exentable. Si esto cambia, falla.
  assert.equal(aplicaExencion("privacidad"), false);
  assert.equal(aplicaExencion("cualquier-otro"), false);
});

test("ROJO: monto ausente / no entero / no positivo se ataja", () => {
  assert.ok(!validarCajaChica({}).ok);
  assert.ok(validarCajaChica({ monto_centavos: 12.5 }).errores.includes("monto-ausente-o-no-entero"));
  assert.ok(validarCajaChica({ monto_centavos: 0 }).errores.includes("monto-no-positivo"));
  assert.ok(validarCajaChica({ monto_centavos: -100 }).errores.includes("monto-no-positivo"));
});

test("VERDE: config válida pasa; declararCajaChica normaliza y lanza si inválida", () => {
  assert.ok(validarCajaChica({ monto_centavos: 150000 }).ok);
  const c = declararCajaChica({ monto_centavos: 150000, nota: "" }, "2026-08-03T00:00:00Z");
  assert.equal(c.monto_centavos, 150000);
  assert.equal(c.periodicidad, "mensual");
  assert.equal(c.nota, null);
  assert.throws(() => declararCajaChica({ monto_centavos: 0 }, "x"), /caja-chica-invalida/);
});

test("parseMontoMXN convierte MXN a centavos", () => {
  assert.equal(parseMontoMXN("1500.00"), 150000);
  assert.equal(parseMontoMXN("1,500.50"), 150050);
  assert.equal(parseMontoMXN("abc"), null);
});

test("estadoCajaChica: EXENTA es un ESTADO explícito, no una ausencia", () => {
  const e = estadoCajaChica(config);
  assert.equal(e.declarada, true);
  assert.equal(e.estado, "exento-por-decision-explicita");
  assert.equal(e.monto_centavos, 150000);
});

test("estadoCajaChica: sin config → 'no-declarada' (distinta de exenta)", () => {
  const e = estadoCajaChica(null);
  assert.equal(e.declarada, false);
  assert.equal(e.estado, "no-declarada");
  assert.equal(e.monto_centavos, undefined);
});

test("LEAK-SAFE: validar/errores solo llevan categorías, nunca el valor", () => {
  const v = validarCajaChica({ monto_centavos: -99999 });
  const blob = JSON.stringify(v);
  assert.ok(!blob.includes("99999"));
  assert.ok(v.errores.every((x) => typeof x === "string"));
});
