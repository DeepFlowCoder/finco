// Tests de canary-cargado — node:test, sin deps. Puros (el `launchctl print` de I/O vive en el
// CLI, no acá). Los tres desenlaces del veredicto: cargado, no-cargado, sin-launchd.
//
// Correr: node --test scripts/lib/canary-cargado.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { veredictoCanaryCargado, LABEL_CANARY, RUTA_FLUJO_CANARY, RUTA_FLUJO_SUITE, hechosDelFlujoCanary, veredictoFlujoCanary } from "./canary-cargado.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// Synthetic fixtures of the flows: the shape the verdict judges, with nothing from the real copy.
const INSTALAR = "      - run: |\n          sudo apt-get update -qq\n          sudo apt-get install -y -qq poppler-utils tesseract-ocr\n";
const FLUJO_COMPLETO = `name: canary\n\non:\n  schedule:\n    - cron: '0 15 * * *'\n  workflow_dispatch:\n\njobs:\n  self-audit:\n    steps:\n      - uses: actions/setup-node@v7\n        with:\n          node-version: '26'\n${INSTALAR}`;
const SUITE = "jobs:\n  rapidas:\n    steps:\n      - run: sudo apt-get install -y -qq poppler-utils\n  lentas:\n    steps:\n      - run: sudo apt-get install -y -qq poppler-utils tesseract-ocr\n";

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

test("complete flow (schedule, manual, Node 26, no secrets, the suite's packages) is OK", () => {
  const hechos = hechosDelFlujoCanary(FLUJO_COMPLETO, SUITE);
  assert.deepEqual(hechos.paquetesQueFaltan, []);
  assert.deepEqual(veredictoFlujoCanary(hechos), { estado: "ok", rompe: false, faltan: [] });
});

test("a flow with no file is ALARM and names every missing part", () => {
  assert.deepEqual(
    veredictoFlujoCanary(hechosDelFlujoCanary(null)),
    { estado: "alarma", rompe: true, faltan: ["archivo", "horario", "workflow_dispatch", "node-26", "sin-secretos"] },
  );
});

test("a flow with no schedule is ALARM: a manual-only canary does not watch the day", () => {
  const sinHorario = FLUJO_COMPLETO.replace("  schedule:\n    - cron: '0 15 * * *'\n", "");
  assert.deepEqual(veredictoFlujoCanary(hechosDelFlujoCanary(sinHorario)).faltan, ["horario"]);
});

test("an unpinned Node (latest) is ALARM: a runner that moves by itself breaks tomorrow's green", () => {
  const latest = FLUJO_COMPLETO.replace("node-version: '26'", "node-version: 'latest'");
  assert.deepEqual(veredictoFlujoCanary(hechosDelFlujoCanary(latest)).faltan, ["node-26"]);
});

test("a flow that reads a secret is ALARM: the canary runs without secrets", () => {
  const conSecreto = FLUJO_COMPLETO.replace("node-version: '26'", "node-version: '26'\n        env:\n          TOKEN: ${{ secrets.TOKEN }}");
  assert.deepEqual(veredictoFlujoCanary(hechosDelFlujoCanary(conSecreto)).faltan, ["sin-secretos"]);
});

test("a canary that installs fewer system packages than the suite is ALARM: the suite tests it re-runs need them", () => {
  const sinTesseract = FLUJO_COMPLETO.replace(" tesseract-ocr", "");
  const hechos = hechosDelFlujoCanary(sinTesseract, SUITE);
  assert.deepEqual(hechos.paquetesQueFaltan, ["tesseract-ocr"]);
  assert.deepEqual(veredictoFlujoCanary(hechos).faltan, ["suite-packages"]);
  const sinPaso = FLUJO_COMPLETO.replace(INSTALAR, "");
  assert.deepEqual(hechosDelFlujoCanary(sinPaso, SUITE).paquetesQueFaltan, ["poppler-utils", "tesseract-ocr"]);
});

test("the suite's packages are the words after apt-get install, without flags, across lines and continuations", () => {
  const deLaSuite = (suite) => hechosDelFlujoCanary(null, suite).paquetesQueFaltan;
  assert.deepEqual(deLaSuite(SUITE), ["poppler-utils", "tesseract-ocr"]);
  assert.deepEqual(deLaSuite("run: sudo apt-get install -y \\\n            qpdf tesseract-ocr-spa && echo listo # comentario\n"), ["qpdf", "tesseract-ocr-spa"]);
  assert.deepEqual(deLaSuite("run: sudo apt-get update -qq\n"), []);
  assert.deepEqual(deLaSuite(null), []);
});

test("the real canary flow installs every system package the real suite installs", () => {
  const leer = (ruta) => readFileSync(join(RAIZ, ruta), "utf8");
  const hechos = hechosDelFlujoCanary(leer(RUTA_FLUJO_CANARY), leer(RUTA_FLUJO_SUITE));
  assert.ok(hechosDelFlujoCanary(null, leer(RUTA_FLUJO_SUITE)).paquetesQueFaltan.includes("poppler-utils"), "the suite still installs poppler");
  assert.deepEqual(hechos.paquetesQueFaltan, []);
  assert.deepEqual(veredictoFlujoCanary(hechos), { estado: "ok", rompe: false, faltan: [] });
});
