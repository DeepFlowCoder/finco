// tanda: rapida
// Fixtures enteramente sintéticos: jamás lee data/ ni nombres de documentos del capitán.
// Correr: node --test scripts/lib/verificar-receptor-documentos.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { documentosDe } from "./verificar-receptor.mjs";

const RAIZ_REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ_REPO, "scripts", "documentos-verificacion.mjs");

function arbol(fn) {
  const raiz = mkdtempSync(join(tmpdir(), "documentos-verificacion-"));
  try { fn(raiz); }
  finally { rmSync(raiz, { recursive: true, force: true }); }
}

function pdf(dir, nombre) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, nombre), "fixture sintetico");
}

test("subcarpeta por tarjeta: la etiqueta exacta encuentra sus PDFs", () => arbol((raiz) => {
  pdf(join(raiz, "banco-alfa", "Tarjeta Azul"), "azul-a.pdf");
  pdf(join(raiz, "banco-alfa", "Tarjeta Roja"), "roja-a.pdf");

  const r = documentosDe(raiz, "banco-alfa", "Tarjeta Azul");
  assert.equal(r.ok, true);
  assert.equal(basename(r.carpeta), "Tarjeta Azul");
  assert.deepEqual(r.archivos.map((a) => a.nombre), ["azul-a.pdf"]);
}));

test("carpeta plana: conserva los PDFs directos cuando no hay subcarpeta de la tarjeta", () => arbol((raiz) => {
  pdf(join(raiz, "banco-plano"), "plano-a.pdf");

  const r = documentosDe(raiz, "banco-plano", "Tarjeta Lisa");
  assert.equal(r.ok, true);
  assert.equal(basename(r.carpeta), "banco-plano");
  assert.deepEqual(r.archivos.map((a) => a.nombre), ["plano-a.pdf"]);
}));

test("estilo mixto: la subcarpeta exacta gana para la segunda tarjeta y la plana queda aparte", () => arbol((raiz) => {
  pdf(join(raiz, "banco-mixto"), "principal.pdf");
  pdf(join(raiz, "banco-mixto", "Tarjeta Segunda"), "segunda.pdf");

  const principal = documentosDe(raiz, "banco-mixto", "Tarjeta Principal");
  const segunda = documentosDe(raiz, "banco-mixto", "Tarjeta Segunda");
  assert.deepEqual(principal.archivos.map((a) => a.nombre), ["principal.pdf"]);
  assert.deepEqual(segunda.archivos.map((a) => a.nombre), ["segunda.pdf"]);
}));

test("dos tarjetas del mismo banco nunca reciben los documentos de su hermana", () => arbol((raiz) => {
  pdf(join(raiz, "banco-doble", "Tarjeta Norte"), "norte.pdf");
  pdf(join(raiz, "banco-doble", "Tarjeta Sur"), "sur.pdf");

  const norte = documentosDe(raiz, "banco-doble", "Tarjeta Norte");
  const sur = documentosDe(raiz, "banco-doble", "Tarjeta Sur");
  assert.deepEqual(norte.archivos.map((a) => a.nombre), ["norte.pdf"]);
  assert.deepEqual(sur.archivos.map((a) => a.nombre), ["sur.pdf"]);
  assert.ok(!norte.archivos.some((a) => a.nombre === "sur.pdf"));
  assert.ok(!sur.archivos.some((a) => a.nombre === "norte.pdf"));
}));

test("carpeta del banco sin PDFs informa sin-pdfs", () => arbol((raiz) => {
  mkdirSync(join(raiz, "banco-vacio"), { recursive: true });
  const r = documentosDe(raiz, "banco-vacio", "Tarjeta Clara");
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "sin-pdfs");
}));

test("varias subcarpetas con PDFs y ninguna etiqueta exacta fallan cerrado", () => arbol((raiz) => {
  pdf(join(raiz, "banco-ambiguo", "Tarjeta Este"), "este.pdf");
  pdf(join(raiz, "banco-ambiguo", "Tarjeta Oeste"), "oeste.pdf");

  const r = documentosDe(raiz, "banco-ambiguo", "Tarjeta Desconocida");
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "varias-candidatas");
  assert.equal(r.carpetas.length, 2);
}));

test("banco ausente y ruido por subcadena no cuentan como carpeta", () => arbol((raiz) => {
  pdf(join(raiz, "archivo-banco-sol-auxiliar"), "auxiliar.pdf");

  const r = documentosDe(raiz, "banco-sol", "Tarjeta Sol");
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "sin-carpeta");
}));

test("una institución que ya declara la ruta de tarjeta sigue funcionando", () => arbol((raiz) => {
  pdf(join(raiz, "banco-ruta", "Tarjeta Exacta"), "exacta.pdf");

  const r = documentosDe(raiz, "banco-ruta/Tarjeta Exacta", "Tarjeta Exacta");
  assert.equal(r.ok, true);
  assert.deepEqual(r.archivos.map((a) => a.nombre), ["exacta.pdf"]);
}));

test("el CLI que consume ops/verificar devuelve sólo los PDFs de la etiqueta", () => arbol((raiz) => {
  pdf(join(raiz, "banco-cli", "Tarjeta Uno"), "uno.pdf");
  pdf(join(raiz, "banco-cli", "Tarjeta Dos"), "dos.pdf");

  const salida = execFileSync(process.execPath, [CLI,
    "--raiz", raiz, "--institucion", "banco-cli", "--etiqueta", "Tarjeta Dos",
  ], { encoding: "utf8" });
  assert.equal(salida.trim(), join(raiz, "banco-cli", "Tarjeta Dos", "dos.pdf"));
}));

test("el shell delega en el mismo resolvedor y ya no busca por subcadena ni maxdepth", () => {
  const shell = readFileSync(join(RAIZ_REPO, "ops", "dev", "senalar-ocr.sh"), "utf8");
  assert.match(shell, /documentos-verificacion\.mjs[\s\S]*--institucion "\$EMISOR" --etiqueta "\$ETQ"/);
  assert.doesNotMatch(shell, /-iname/);
  assert.doesNotMatch(shell, /-maxdepth/);
});
