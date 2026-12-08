// Tests de canary-cargado — node:test, sin deps. Puros (el `launchctl print` de I/O vive en el
// CLI, no acá). Los tres desenlaces del veredicto: cargado, no-cargado, sin-launchd.
//
// Correr: node --test scripts/lib/canary-cargado.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { veredictoCanaryCargado, LABEL_CANARY } from "./canary-cargado.mjs";

test("launchd existe + job cargado ⇒ OK (no rompe)", () => {
  assert.deepEqual(
    veredictoCanaryCargado({ launchctlDisponible: true, cargado: true }),
    { estado: "ok", rompe: false },
  );
});

test("launchd existe + job NO cargado ⇒ ALARMA (rompe): el silencio no es salud", () => {
  assert.deepEqual(
    veredictoCanaryCargado({ launchctlDisponible: true, cargado: false }),
    { estado: "alarma", rompe: true },
  );
});

test("sin launchd (no-macOS) ⇒ omitido, NO verde (omitido ≠ verde)", () => {
  assert.deepEqual(
    veredictoCanaryCargado({ launchctlDisponible: false, cargado: false }),
    { estado: "omitido", rompe: false },
  );
});

test("el label coincide con el plist trackeado", () => {
  assert.equal(LABEL_CANARY, "com.finanzas-control.self-audit");
});
