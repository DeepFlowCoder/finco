// tanda: rapida
// Intención: el capitán pidió que lo que se ve en pantalla quede en español (d:d-9jdd8h «Pantalla en español»);
// «Novedades» mostraba las notas de la 1.6 en inglés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { notasParaPersonas } from "./novedades.mjs";
import { vinetasTraducidas } from "./novedades-es.mjs";
import { paginaNovedades } from "./app-local/pantallas/novedades.mjs";
import { textoVisible } from "./lenguaje-claro.mjs";

const RELEASES = join(fileURLToPath(new URL("../../", import.meta.url)), "releases");
const notasEnIngles = () => readdirSync(RELEASES).filter((f) => /^v\d+\.\d+(?:\.\d+)?\.md$/.test(f))
  .map((f) => readFileSync(join(RELEASES, f), "utf8")).filter((t) => t.includes("\n## What's new\n"));

test("cada viñeta de las notas en inglés de releases/ tiene su traducción", () => {
  const traducidas = new Set(vinetasTraducidas());
  const sin = notasEnIngles().flatMap((t) => { const n = notasParaPersonas(t); return [...n.nuevos, ...n.arreglos]; }).filter((v) => !traducidas.has(v));
  assert.deepEqual(sin, []);
});

test("Novedades dibuja las notas de la 1.6 en español", () => {
  const v16 = notasParaPersonas(notasEnIngles().find((t) => t.includes("version: v1.6\n")));
  const html = paginaNovedades({ novedades: { versiones: [v16], ilegibles: 0, instalada: { estado: "instalada", version: "v1.6", desde: "2026-12-15" } } });
  const texto = textoVisible(html);
  assert.ok(texto.includes("El Tablero separa la cifra del día de su tope."));
  assert.ok(texto.includes("Una junta completa iniciada desde la página de la semana"));
  assert.ok(!texto.includes("The dashboard separates"));
  assert.ok(!texto.includes("A full meeting"));
});
