// qr.test — el QR de emparejamiento se compara contra OTRO codificador, no contra sí mismo.
// Intención: «el QR se genera en Node sin dependencias… una prueba lo compara contra un vector de
// referencia independiente» (FIC-38, pieza telefono-instalable).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { crearQR, qrComoSvg, resto, capacidadBytes, VERSION_MAXIMA } from "./qr.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
// Matrices producidas por CIQRCodeGenerator de CoreImage (nivel M): tres textos de sólo modo byte,
// que cubren una versión de un bloque (1), de dos bloques (5) y de cuatro bloques con alineación (6).
const REFERENCIA = JSON.parse(readFileSync(join(AQUI, "../../tests/fixtures/qr/referencia-coreimage.json"), "utf8"));

test("la matriz coincide módulo a módulo con la del codificador de referencia", () => {
  assert.deepEqual(REFERENCIA.vectores.map((v) => v.filas.length), [21, 37, 41]);
  for (const { texto, filas } of REFERENCIA.vectores) {
    const { modulos } = crearQR(texto);
    assert.deepEqual(modulos.map((f) => f.map((x) => (x ? "1" : "0")).join("")), filas, `texto de ${texto.length} bytes`);
  }
});

test("los codewords de corrección son los del ejemplo del anexo de ISO 18004 (versión 1-M, 01234567)", () => {
  const datos = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
  assert.deepEqual(resto(datos, 10), [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
});

test("un texto que no cabe se rechaza, nunca se trunca", () => {
  assert.equal(VERSION_MAXIMA, 9);
  assert.equal(crearQR("x".repeat(capacidadBytes(VERSION_MAXIMA))).version, VERSION_MAXIMA);
  assert.throws(() => crearQR("x".repeat(capacidadBytes(VERSION_MAXIMA) + 1)), /qr-demasiado-largo/);
});

test("el SVG es autónomo: un solo path, sin recursos externos, y su rotulado se escapa", () => {
  const svg = qrComoSvg(crearQR("hola"), { etiqueta: 'a"<b>' });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 29 29"/);
  assert.equal((svg.match(/<path /g) ?? []).length, 1);
  assert.ok(svg.includes('aria-label="a&quot;&lt;b&gt;"'));
  assert.ok(!/href|src=|url\(|<script/i.test(svg));
});
