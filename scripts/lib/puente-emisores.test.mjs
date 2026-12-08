// Fixtures 100% sintéticos: jamás lee data/ ni el mapa local del capitán.
// Correr: node --test scripts/lib/puente-emisores.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mapaDeEmisores, planDeInstituciones } from "./puente-emisores.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const fixture = readFileSync(join(RAIZ, "tests", "fixtures", "onboarding", "emisores-sinteticos.json"), "utf8");

test("mapa sintético: ignora el comentario y conserva coincidencias exactas", () => {
  const r = mapaDeEmisores(fixture);
  assert.equal(r.ok, true);
  assert.deepEqual(r.mapa, {
    "Tarjeta Sol": "banco-sol",
    "Tarjeta Nube": "banco-nube",
  });
});

test("plan: propone la cubierta, reporta la no cubierta y no pisa la ya declarada", () => {
  const mapa = mapaDeEmisores(fixture).mapa;
  const plan = planDeInstituciones([
    { etiqueta: "Tarjeta Sol", institucion: null },
    { etiqueta: "Tarjeta Luna", institucion: "" },
    { etiqueta: "Tarjeta Nube", institucion: "banco-previo" },
  ], mapa);

  assert.deepEqual(plan.propuestas, [{ etiqueta: "Tarjeta Sol", institucion: "banco-sol" }]);
  assert.deepEqual(plan.sinCobertura, [{ etiqueta: "Tarjeta Luna", motivo: "sin-cobertura-en-mapa" }]);
  assert.deepEqual(plan.yaDeclaradas, [{ etiqueta: "Tarjeta Nube", institucion: "banco-previo" }]);
});

test("plan: no adivina por parecido de nombre", () => {
  const plan = planDeInstituciones([{ etiqueta: "Tarjeta So1", institucion: null }], { "Tarjeta Sol": "banco-sol" });
  assert.equal(plan.propuestas.length, 0);
  assert.equal(plan.sinCobertura[0].motivo, "sin-cobertura-en-mapa");
});

test("mapa ausente o ilegible se distingue antes de planear", () => {
  assert.deepEqual(mapaDeEmisores("{"), { ok: false, motivo: "mapa-ilegible", mapa: null });
  assert.deepEqual(mapaDeEmisores("[]"), { ok: false, motivo: "mapa-malformado", mapa: null });
  assert.deepEqual(mapaDeEmisores('{"Tarjeta Sol": 7}'), {
    ok: false, motivo: "mapa-malformado", mapa: null, etiqueta: "Tarjeta Sol",
  });
});
