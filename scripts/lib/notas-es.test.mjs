// FINC-25: «Novedades» muestra las notas en español (d:d-9jdd8h: lo que se ve en pantalla va en español)
// aunque releases/ las publique en inglés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { componerNovedades } from "./novedades.mjs";

const nota = (v) => readFileSync(new URL(`../../releases/${v}.md`, import.meta.url), "utf8");

test("las notas publicadas v1.5 y v1.6 salen con sus viñetas en español y el mismo número de viñetas", () => {
  const { versiones } = componerNovedades({ instalada: null, notas: [nota("v1.5"), nota("v1.6")] });
  const v16 = versiones.find((v) => v.version === "v1.6");
  assert.equal(v16.nuevos.length, 2);
  assert.equal(v16.arreglos.length, 3);
  assert.match(v16.arreglos[0], /^Una junta completa/);
  assert.match(versiones.find((v) => v.version === "v1.5").nuevos[0], /^El instalador ya incluye/);
});

test("la v1.7 sale con sus cuatro viñetas en español y sin arreglos", () => {
  const [v] = componerNovedades({ instalada: null, notas: [nota("v1.7")] }).versiones;
  assert.equal(v.nuevos.length, 4);
  assert.equal(v.arreglos.length, 0);
  assert.match(v.nuevos[0], /^La app del Mac/);
});

test("la v1.8 sale con su viñeta nueva y sus dos arreglos en español", () => {
  const [v] = componerNovedades({ instalada: null, notas: [nota("v1.8")] }).versiones;
  assert.equal(v.nuevos.length, 1);
  assert.equal(v.arreglos.length, 2);
  assert.match(v.nuevos[0], /^Los asuntos abiertos aparecen como tarjetas «Por decidir»/);
  assert.match(v.arreglos[0], /^Importar un respaldo/);
});

test("una nota cuyas viñetas ya no calzan con la traducción se muestra como se publicó, sin mezclar", () => {
  const cambiada = nota("v1.6").replace(/\n- A full meeting[^\n]*/, "");
  const [v] = componerNovedades({ instalada: null, notas: [cambiada] }).versiones;
  assert.equal(v.arreglos.length, 2);
  assert.match(v.arreglos[0], /^The phone door/);
});
