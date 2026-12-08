// Tests del store puro de etiquetas (beneficiario · atribución): validación estricta de lo
// opcional, fusión independiente por dimensión, ausencia = «sin asignar» visible, compatibilidad
// hacia atrás del store y uniones que NUNCA inventan una etiqueta.
//
// Correr: node --test scripts/lib/etiquetas.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  storeVacio, normalizarStore, indexar, validarMarca, validarOperacion, ponerMarca, quitarMarca,
  unirEtiquetas, conEtiqueta, resumenDeEtiquetas, BENEFICIARIOS, ATRIBUCIONES,
} from "./etiquetas.mjs";

const H1 = "a".repeat(64);
const H2 = "b".repeat(64);
const H3 = "c".repeat(64);

test("los catálogos son cerrados y conocidos", () => {
  assert.deepEqual([...BENEFICIARIOS], ["padres"]);
  assert.deepEqual([...ATRIBUCIONES], ["propia", "hermano"]);
});

test("validarMarca: exige un hash y al menos una etiqueta", () => {
  assert.equal(validarMarca(null).ok, false);
  assert.deepEqual(validarMarca({ linea_hash: "corto", beneficiario: "padres" }).errores, ["linea-hash-invalido"]);
  assert.ok(validarMarca({ linea_hash: H1 }).errores.includes("sin-etiqueta"));
  assert.equal(validarMarca({ linea_hash: H1, beneficiario: "padres" }).ok, true);
});

test("validarMarca: rechaza valores fuera del catálogo, jamás los pasa", () => {
  const m = validarMarca({ linea_hash: H1, beneficiario: "suegros" });
  assert.equal(m.ok, false);
  assert.ok(m.errores.some((e) => e.startsWith("beneficiario-invalido")));
  const a = validarMarca({ linea_hash: H1, atribucion: "primo" });
  assert.equal(a.ok, false);
  assert.ok(a.errores.some((e) => e.startsWith("atribucion-invalida")));
});

test("validarMarca: rechaza un campo desconocido (un typo no se guarda en silencio)", () => {
  const m = validarMarca({ linea_hash: H1, benificiario: "padres" });
  assert.equal(m.ok, false);
  assert.ok(m.errores.some((e) => e === "campo-desconocido:benificiario"));
});

test("validarMarca: la fecha, si viene, es un día ISO", () => {
  assert.ok(validarMarca({ linea_hash: H1, atribucion: "propia", fecha: "ayer" }).errores.includes("fecha-invalida"));
  assert.equal(validarMarca({ linea_hash: H1, atribucion: "propia", fecha: "2026-11-14" }).ok, true);
});

test("ponerMarca: las dimensiones son independientes — atribuir no borra el beneficiario", () => {
  let s = storeVacio();
  s = ponerMarca(s, { linea_hash: H1, beneficiario: "padres" });
  s = ponerMarca(s, { linea_hash: H1, atribucion: "hermano" });
  const m = indexar(s).get(H1);
  assert.equal(m.beneficiario, "padres");
  assert.equal(m.atribucion, "hermano");
  // …y al revés: marcar el beneficiario no toca la atribución.
  s = ponerMarca(s, { linea_hash: H1, beneficiario: "padres" });
  assert.equal(indexar(s).get(H1).atribucion, "hermano");
});

test("ponerMarca: null quita un campo y, sin ninguno, elimina el registro (sin asignar no es valor)", () => {
  let s = ponerMarca(storeVacio(), { linea_hash: H1, beneficiario: "padres", atribucion: "propia" });
  s = ponerMarca(s, { linea_hash: H1, atribucion: null });
  assert.equal(indexar(s).get(H1).atribucion, null);
  s = ponerMarca(s, { linea_hash: H1, beneficiario: null });
  assert.equal(indexar(s).get(H1), undefined);
  assert.equal(s.marcas.length, 0);
});

test("quitarMarca: saca todas las etiquetas de la fila", () => {
  let s = ponerMarca(storeVacio(), { linea_hash: H1, beneficiario: "padres" });
  s = ponerMarca(s, { linea_hash: H2, atribucion: "hermano" });
  s = quitarMarca(s, H1);
  assert.equal(indexar(s).get(H1), undefined);
  assert.equal(indexar(s).get(H2).atribucion, "hermano");
  // Quitar lo que no está no rompe nada.
  assert.equal(quitarMarca(s, H3).marcas.length, 1);
});

test("compatibilidad hacia atrás: un store viejo/ajeno normaliza sin perder marcas válidas", () => {
  // Sin `version` (formato de la primera escritura) y con una marca extra ajena.
  const viejo = { marcas: [{ linea_hash: H1, beneficiario: "padres" }, { otra_cosa: 1 }] };
  const s = normalizarStore(viejo);
  assert.equal(s.version, 1);
  assert.equal(indexar(s).get(H1).beneficiario, "padres");
  // Un archivo que no es store (null, lista, objeto sin marcas) es el vacío, no un error.
  for (const crudo of [null, 42, "x", {}, { overrides: [] }]) {
    assert.deepEqual(normalizarStore(crudo), { version: 1, marcas: [] });
  }
  // Las marcas se conservan tal cual (la fusión depende de los campos del registro).
  const ajeno = normalizarStore({ marcas: [{ linea_hash: H1, beneficiario: "padres", futuro: "x" }] });
  assert.equal(ajeno.marcas[0].futuro, "x");
});

test("unirEtiquetas: pone la etiqueta al lado de la fila y NUNCA inventa una", () => {
  let s = ponerMarca(storeVacio(), { linea_hash: H1, beneficiario: "padres" });
  s = ponerMarca(s, { linea_hash: H2, atribucion: "hermano" });
  const filas = unirEtiquetas(
    [{ id: 1, linea_hash: H1 }, { id: 2, linea_hash: H2 }, { id: 3, linea_hash: H3 }],
    s,
  );
  assert.deepEqual(filas[0].etiqueta, { beneficiario: "padres", atribucion: null });
  assert.deepEqual(filas[1].etiqueta, { beneficiario: null, atribucion: "hermano" });
  assert.equal(filas[2].etiqueta, null); // la sin asignar se DICE, no nace «propia»
  assert.deepEqual(filas.map(conEtiqueta), [true, true, false]);
});

test("validarOperacion: admite «quitar» (campos en null) pero sigue siendo estricta con los valores", () => {
  // Quitar una dimensión: operación legítima, no un valor guardado.
  assert.equal(validarOperacion({ linea_hash: H1, beneficiario: null }).ok, true);
  assert.equal(validarOperacion({ linea_hash: H1, beneficiario: null, atribucion: null }).ok, true);
  // Sin ninguna dimensión nombrada no hay operación.
  assert.ok(validarOperacion({ linea_hash: H1 }).errores.includes("sin-cambio"));
  // Los valores se siguen juzgando contra el catálogo cerrado.
  assert.ok(validarOperacion({ linea_hash: H1, atribucion: "primo" }).errores.some((e) => e.startsWith("atribucion-invalida")));
  assert.ok(validarOperacion({ linea_hash: H1, benificiario: "padres" }).errores.some((e) => e.startsWith("campo-desconocido")));
});

test("resumenDeEtiquetas: conteos por valor y total de marcas", () => {
  let s = storeVacio();
  s = ponerMarca(s, { linea_hash: H1, beneficiario: "padres" });
  s = ponerMarca(s, { linea_hash: H2, beneficiario: "padres", atribucion: "propia" });
  s = ponerMarca(s, { linea_hash: H3, atribucion: "hermano" });
  const r = resumenDeEtiquetas(s);
  assert.deepEqual(r.beneficiarios, [{ valor: "padres", n: 2 }]);
  assert.deepEqual(r.atribuciones, [{ valor: "hermano", n: 1 }, { valor: "propia", n: 1 }]);
  assert.equal(r.marcas, 3);
});
