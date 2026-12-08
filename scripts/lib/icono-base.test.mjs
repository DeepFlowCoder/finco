// icono-base.test — lo COMÚN del icono dibujado: el rasterizador, el codec PNG y la lista de tamaños.
//
// Nació como `icono-huecos.test.mjs`; el recibo 0319 dejó de construir el icono de «Los Huecos» y lo
// común quedó en `icono-base.mjs`. Se mide con el dibujo de «finco», el único que queda. Lo que
// necesita el sistema de verdad (que `sips` lo lea, que `iconutil` arme el `.icns`) lo mide el
// falsador, en macOS.

import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { FIRMA_PNG, LADO_FUENTE, TAMANOS_ICONSET, codificarPNG, rasterizar } from "./icono-base.mjs";
import { dibujarIcono, pngDelIcono } from "./icono-finanzas.mjs";

const LADO = 64;
const px = (rgba, lado, x, y) => [...rgba.slice((y * lado + x) * 4, (y * lado + x) * 4 + 4)];

test("el rasterizador mide lado × lado × 4, y un lado absurdo se RECHAZA nombrado", () => {
  const lleno = () => [1, 2, 3];
  assert.equal(rasterizar(LADO, lleno).length, LADO * LADO * 4);
  assert.throws(() => rasterizar(4, lleno), /lado inválido/);
  assert.throws(() => rasterizar(32.5, lleno), /lado inválido/);
});

test("HAY suavizado en el ALFA: un disco deja pixeles de cobertura parcial en su borde", () => {
  const rgba = rasterizar(64, (x, y) => (Math.hypot(x - 32, y - 32) <= 20 ? [9, 9, 9] : null));
  let parciales = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > 0 && rgba[i] < 255) parciales++;
  assert.ok(parciales > 20, `pocos pixeles de alfa parcial (${parciales})`);
  assert.deepEqual(px(rgba, 64, 32, 32), [9, 9, 9, 255], "el centro es opaco y del color puesto");
  assert.deepEqual(px(rgba, 64, 0, 0), [0, 0, 0, 0], "fuera de la figura, transparente");
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// EL PNG — mal formado, `sips` lo rechaza y el fallo aparece recién al instalar
// ─────────────────────────────────────────────────────────────────────────────────────────

/** Recorre los trozos de un PNG devolviendo {tipo, datos} y COMPROBANDO cada CRC. */
function trozosDe(png) {
  assert.deepEqual([...png.subarray(0, 8)], [...FIRMA_PNG], "la firma PNG");
  const out = [];
  let i = 8;
  while (i < png.length) {
    const largo = png.readUInt32BE(i);
    const tipo = png.subarray(i + 4, i + 8).toString("latin1");
    const datos = png.subarray(i + 8, i + 8 + largo);
    const crc = png.readUInt32BE(i + 8 + largo);
    assert.equal(crc, zlib.crc32(png.subarray(i + 4, i + 8 + largo)), `CRC de ${tipo}`);
    out.push({ tipo, datos });
    i += 12 + largo;
  }
  assert.equal(i, png.length, "no sobran bytes al final");
  return out;
}

test("el PNG lleva IHDR · IDAT · IEND, en ese orden y con sus CRC buenos", () => {
  const trozos = trozosDe(pngDelIcono(LADO));
  assert.deepEqual(trozos.map((t) => t.tipo), ["IHDR", "IDAT", "IEND"]);
});

test("el IHDR declara el tamaño real y RGBA de 8 bits sin entrelazar", () => {
  const [ihdr] = trozosDe(pngDelIcono(LADO));
  assert.equal(ihdr.datos.readUInt32BE(0), LADO);
  assert.equal(ihdr.datos.readUInt32BE(4), LADO);
  assert.deepEqual([...ihdr.datos.subarray(8)], [8, 6, 0, 0, 0],
    "8 bits por canal · color type 6 (RGBA) · deflate · filtro adaptativo · sin entrelazar");
});

test("el IDAT descomprime a los renglones exactos, cada uno con su byte de filtro", () => {
  const [, idat] = trozosDe(pngDelIcono(LADO));
  const crudo = zlib.inflateSync(idat.datos);
  assert.equal(crudo.length, LADO * (LADO * 4 + 1));
  for (let y = 0; y < LADO; y++) {
    assert.equal(crudo[y * (LADO * 4 + 1)], 0, `el renglón ${y} tiene que ir sin filtrar`);
  }
});

test("los pixeles del PNG son los del dibujo, sin traducción por el medio", () => {
  const rgba = dibujarIcono(LADO);
  const [, idat] = trozosDe(codificarPNG(LADO, rgba));
  const crudo = zlib.inflateSync(idat.datos);
  const c = Math.floor(LADO / 2);
  const dentro = crudo.subarray(c * (LADO * 4 + 1) + 1 + c * 4, c * (LADO * 4 + 1) + 1 + c * 4 + 4);
  assert.deepEqual([...dentro], px(rgba, LADO, c, c));
});

test("un RGBA que no mide lo que dice se RECHAZA: un PNG corto es un archivo roto", () => {
  assert.throws(() => codificarPNG(LADO, new Uint8Array(10)), /lado × lado × 4/);
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// LA LISTA DE TAMAÑOS — `iconutil` aborta si falta uno Y si sobra uno
// ─────────────────────────────────────────────────────────────────────────────────────────

test("son los diez nombres EXACTOS que iconutil espera de un .iconset", () => {
  assert.deepEqual(TAMANOS_ICONSET.map(([n]) => n), [
    "icon_16x16.png", "icon_16x16@2x.png",
    "icon_32x32.png", "icon_32x32@2x.png",
    "icon_128x128.png", "icon_128x128@2x.png",
    "icon_256x256.png", "icon_256x256@2x.png",
    "icon_512x512.png", "icon_512x512@2x.png",
  ]);
});

test("un `@2x` mide el doble que su base, y ninguno pasa del maestro", () => {
  const porNombre = new Map(TAMANOS_ICONSET);
  for (const [nombre, lado] of TAMANOS_ICONSET) {
    assert.ok(lado <= LADO_FUENTE, `${nombre} pide ${lado}, más que el maestro (${LADO_FUENTE})`);
    if (!nombre.includes("@2x")) {
      assert.equal(porNombre.get(nombre.replace(".png", "@2x.png")), lado * 2,
        `el @2x de ${nombre} tiene que medir el doble: es la versión retina del MISMO icono`);
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// PUREZA — el dibujo no puede depender de disco ni de reloj, o no es reproducible
// ─────────────────────────────────────────────────────────────────────────────────────────

test("el módulo sólo importa el codec: ni fs, ni reloj, ni red", () => {
  const ruta = join(dirname(fileURLToPath(import.meta.url)), "icono-base.mjs");
  const codigo = readFileSync(ruta, "utf8");
  const imports = [...codigo.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ["node:zlib"],
    "zlib es el CODEC de PNG y no toca disco; cualquier otro import lo saca de puro");
  assert.doesNotMatch(codigo, /new Date|Date\.now|Math\.random/,
    "un dibujo que mira el reloj deja de ser el mismo archivo dos veces");
});
