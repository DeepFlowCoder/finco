// icono-finanzas.test — el icono de «finco» se DIBUJA, así que se mide. El codec PNG y la
// lista de tamaños ya los mide `icono-base.test.mjs`; acá va lo PROPIO de este dibujo.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { FIRMA_PNG } from "./icono-base.mjs";
import { FORMA, PALETA, barras, dibujarIcono, pngDelIcono } from "./icono-finanzas.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const LADO = 128;
const px = (rgba, lado, x, y) => [...rgba.slice((y * lado + x) * 4, (y * lado + x) * 4 + 4)];
const centroDe = ([a, b, c, d]) => [Math.floor(((a + c) / 2) * LADO), Math.floor(((b + d) / 2) * LADO)];

test("el dibujo es DETERMINISTA y el PNG empieza con su firma", () => {
  assert.deepEqual(dibujarIcono(LADO), dibujarIcono(LADO));
  assert.deepEqual([...pngDelIcono(LADO).subarray(0, 8)], [...FIRMA_PNG]);
  assert.throws(() => dibujarIcono(4), /lado inválido/);
});

test("la identidad es la del sistema de diseño: fondo = acento jade, figura = papel", () => {
  assert.deepEqual([...PALETA.fondo], [0x0f, 0x7a, 0x5c], "acento (claro) de tokens.json");
  assert.deepEqual([...PALETA.figura], [0xf3, 0xf5, 0xf4], "papel (claro) de tokens.json");
});

test("la esquina del lienzo es transparente; arriba al centro es FONDO opaco", () => {
  const rgba = dibujarIcono(LADO);
  assert.equal(px(rgba, LADO, 0, 0)[3], 0);
  const arriba = px(rgba, LADO, LADO / 2, Math.floor(LADO * 0.15));
  assert.deepEqual(arriba, [...PALETA.fondo, 255]);
});

test("cada barra es FIGURA en su centro, y suben de izquierda a derecha", () => {
  const rgba = dibujarIcono(LADO);
  const rs = barras();
  assert.equal(rs.length, 3);
  for (const r of rs) assert.deepEqual(px(rgba, LADO, ...centroDe(r)), [...PALETA.figura, 255]);
  const tops = rs.map(([, y0]) => y0);
  assert.ok(tops[0] > tops[1] && tops[1] > tops[2], "una barra más alta a la derecha que a la izquierda");
});

test("las barras caben DENTRO del cuadrado y no se tocan entre sí", () => {
  const rs = barras();
  for (const [a, b, c, d] of rs) {
    assert.ok(a > FORMA.margen && c < 1 - FORMA.margen && b > FORMA.margen && d < 1 - FORMA.margen);
  }
  for (let i = 1; i < rs.length; i++) assert.ok(rs[i][0] > rs[i - 1][2], "barras pegadas se leen como un bloque");
});

test("a 16 px cada barra mide al menos 2 px y el hueco entre ellas al menos 1: no se vuelven barro", () => {
  assert.ok(FORMA.anchoBarra * 16 >= 2);
  assert.ok(FORMA.separacion * 16 >= 1);
});

test("el módulo sólo importa el dibujo común: ni fs, ni reloj, ni red", () => {
  const codigo = readFileSync(join(AQUI, "icono-finanzas.mjs"), "utf8");
  const imports = [...codigo.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ["./icono-base.mjs"]);
  assert.doesNotMatch(codigo, /new Date|Date\.now|Math\.random/);
});
