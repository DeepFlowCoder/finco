// Tests de frescura-html — node:test, sin deps, fixtures SINTÉTICAS (SPEC-DP§P5).
//
// El bug del 2026-08-11: HTML en disco STALE contra el motor, cazado a mano por mtime. El
// canario tiene que cazarlo solo. Los tres sabotajes de la spec: lib tocada sin regenerar ⇒
// ⚠ · meta borrado ⇒ ? (no ✓) · meta con hash correcto pero lib saboteada ⇒ ⚠ (el hash se
// deriva del disco, no se confía en el guardado).

import { test } from "node:test";
import assert from "node:assert/strict";
import { hashLibsHorneadas, evaluarFrescura, LIBS_HORNEADAS } from "./frescura-html.mjs";

// contenidos sintéticos: un string por cada lib horneada.
function contenidos(overrides = {}) {
  const o = {};
  for (const ruta of LIBS_HORNEADAS) o[ruta] = `// fuente sintética de ${ruta}\n`;
  return { ...o, ...overrides };
}

test("§P5: hash estable e independiente de la corrida; falta una lib ⇒ null (no se afirma)", () => {
  const h1 = hashLibsHorneadas(contenidos());
  const h2 = hashLibsHorneadas(contenidos());
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{12}$/);
  const faltante = contenidos();
  delete faltante[LIBS_HORNEADAS[0]];
  assert.equal(hashLibsHorneadas(faltante), null, "sin el contenido de una lib no se puede afirmar frescura");
});

test("§P5 fresco: meta con el hash del disco actual ⇒ fresco (✓)", () => {
  const hashActual = hashLibsHorneadas(contenidos());
  const r = evaluarFrescura({ meta: { hash: hashActual, generadoEn: "2026-08-11" }, hashActual });
  assert.equal(r.estado, "fresco");
  assert.equal(r.generadoEn, "2026-08-11");
});

test("§P5 SABOTAJE lib tocada sin regenerar ⇒ desactualizado (⚠)", () => {
  const hashViejo = hashLibsHorneadas(contenidos()); // el meta se generó con esto
  // ahora una lib horneada cambió en disco: el hash actual difiere
  const hashActual = hashLibsHorneadas(contenidos({ "lib/proyeccion.mjs": "// motor NUEVO\n" }));
  assert.notEqual(hashActual, hashViejo);
  const r = evaluarFrescura({ meta: { hash: hashViejo, generadoEn: "2026-08-11" }, hashActual });
  assert.equal(r.estado, "desactualizado");
});

test("§P5 SABOTAJE meta borrado ⇒ sin-meta (?), JAMÁS fresco", () => {
  const r = evaluarFrescura({ meta: null, hashActual: hashLibsHorneadas(contenidos()) });
  assert.equal(r.estado, "sin-meta");
});

test("§P5 SABOTAJE meta con hash correcto PERO lib saboteada ⇒ desactualizado (el hash se deriva del disco)", () => {
  // el meta trae un hash que ALGUNA VEZ fue correcto; el disco cambió por debajo.
  const hashGuardado = hashLibsHorneadas(contenidos());
  const hashActualSaboteado = hashLibsHorneadas(contenidos({ "lib/escenarios-prestamo.mjs": "// saboteada\n" }));
  const r = evaluarFrescura({ meta: { hash: hashGuardado }, hashActual: hashActualSaboteado });
  assert.equal(r.estado, "desactualizado", "no se confía en el hash guardado: se recalcula del disco");
});

test("§P5 guards ciegos: meta sin hash ⇒ meta-malformado; sin libs legibles ⇒ sin-libs (ambos ?, no ✓)", () => {
  assert.equal(evaluarFrescura({ meta: {}, hashActual: "abc123abc123" }).estado, "meta-malformado");
  assert.equal(evaluarFrescura({ meta: { hash: "" }, hashActual: "abc123abc123" }).estado, "meta-malformado");
  assert.equal(evaluarFrescura({ meta: { hash: "abc123abc123" }, hashActual: null }).estado, "sin-libs");
});
