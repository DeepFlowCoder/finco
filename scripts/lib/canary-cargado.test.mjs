// Tests de canary-cargado — node:test, sin deps. Puros (el `launchctl print` de I/O vive en el
// CLI, no acá). Los tres desenlaces del veredicto: cargado, no-cargado, sin-launchd.
//
// Correr: node --test scripts/lib/canary-cargado.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { veredictoCanaryCargado, LABEL_CANARY, hechosDelFlujoCanary, veredictoFlujoCanary } from "./canary-cargado.mjs";

// Fixture sintética del flujo: la forma que el veredicto juzga, sin nada de la copia real.
const FLUJO_COMPLETO = `name: canary\n\non:\n  schedule:\n    - cron: '0 15 * * *'\n  workflow_dispatch:\n\njobs:\n  self-audit:\n    steps:\n      - uses: actions/setup-node@v7\n        with:\n          node-version: '26'\n`;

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

test("flujo completo (horario, manual, Node 26, sin secretos) ⇒ OK", () => {
  const hechos = hechosDelFlujoCanary(FLUJO_COMPLETO);
  assert.deepEqual(veredictoFlujoCanary(hechos), { estado: "ok", rompe: false, faltan: [] });
});

test("flujo sin archivo ⇒ ALARMA, y lo nombra", () => {
  assert.deepEqual(
    veredictoFlujoCanary(hechosDelFlujoCanary(null)),
    { estado: "alarma", rompe: true, faltan: ["archivo", "horario", "workflow_dispatch", "node-26", "sin-secretos"] },
  );
});

test("flujo sin horario ⇒ ALARMA: un canary sólo manual no vigila el día", () => {
  const sinHorario = FLUJO_COMPLETO.replace("  schedule:\n    - cron: '0 15 * * *'\n", "");
  assert.deepEqual(veredictoFlujoCanary(hechosDelFlujoCanary(sinHorario)).faltan, ["horario"]);
});

test("Node sin fijar (latest) ⇒ ALARMA: un runner que se mueve solo rompe el verde de mañana", () => {
  const latest = FLUJO_COMPLETO.replace("node-version: '26'", "node-version: 'latest'");
  assert.deepEqual(veredictoFlujoCanary(hechosDelFlujoCanary(latest)).faltan, ["node-26"]);
});

test("un flujo que lee un secreto ⇒ ALARMA: el canary corre sin secretos", () => {
  const conSecreto = FLUJO_COMPLETO.replace("node-version: '26'", "node-version: '26'\n        env:\n          TOKEN: ${{ secrets.TOKEN }}");
  assert.deepEqual(veredictoFlujoCanary(hechosDelFlujoCanary(conSecreto)).faltan, ["sin-secretos"]);
});
