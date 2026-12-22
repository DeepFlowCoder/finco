// tanda: rapida
// Intent: FINC-132, the captain's answer «puerta»: the journey on the installed dmg is required from the first version
// after v1.9 (v1.9 and earlier publish as before), and the notes it offers must be readable by the previous version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { exigeRecorrido } from "../../ops/dev/publicacion/puerta-recorrido.mjs";
import { notasDeCandidato } from "../../ops/dev/publicacion/candidato-recorrido.mjs";
import { notasParaPersonas } from "./novedades.mjs";

test("the journey is not required up to v1.9 and is from v1.10", () => {
  for (const v of ["v1.8", "v1.9"]) assert.equal(exigeRecorrido(v), false, v);
  for (const v of ["v1.10", "v1.9.1", "v2.0"]) assert.equal(exigeRecorrido(v), true, v);
});

test("a version it cannot read requires the journey: the gate fails closed", () => {
  for (const v of ["", "latest", "1.x"]) assert.equal(exigeRecorrido(v), true, JSON.stringify(v));
});

test("the notes of a candidate build are accepted by the notes reader", () => {
  const texto = notasDeCandidato({ version: "v1.10", desde: "v1.9", sha: "a".repeat(40), fecha: "2026-12-22" });
  assert.doesNotThrow(() => notasParaPersonas(texto));
});
