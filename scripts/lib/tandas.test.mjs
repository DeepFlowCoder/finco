// tanda: rapida
// Tests de tandas: partir la suite en dos no puede perder ni una prueba.
//
// LA GARANTÍA DE «NINGUNA PRUEBA SE PIERDE» vive acá y tiene DOS mitades, medidas contra el
// árbol REAL: (1) el enumerado del workflow (`globSync("scripts/**/*.test.mjs")`) concuerda con
// un recorrido recursivo INDEPENDIENTE — así un glob que dejara de ver un subdirectorio (p. ej.
// `scripts/lib/asesor/`) se pone rojo; (2) la UNIÓN de las dos tandas es exactamente esa lista
// — ni falta, ni sobra, ni un archivo en las dos. Un test que cuenta la unión y no la enumera
// puede quedar verde sobre un glob que ya perdió archivos.

import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { RE_LENTA, esLenta, partirTandas, auditarParticion } from "./tandas.mjs";

// --- UNIDAD ------------------------------------------------------------------------------

test("esLenta: un archivo que lanza un proceso o levanta HTTP es lento; el puro no", () => {
  assert.equal(esLenta('import { spawnSync } from "node:child_process";'), true);
  assert.equal(esLenta('import { createServer } from "node:http";'), true);
  assert.equal(esLenta('x = require("child_process");'), true);
  assert.equal(esLenta('const s = spawn(process.execPath, ["x"]);'), true);
  assert.equal(esLenta('import { parseImporteACentavos } from "./pdf-estado.mjs";'), false);
  assert.equal(esLenta(""), false);
  assert.equal(esLenta(null), false);
});

test("la marca `// tanda: rapida` gana sobre la expresión, y `lenta` fuerza lo contrario", () => {
  // Intención: el PR atrapa lo que hoy sólo atrapa main (tope-lineas.test.mjs lanza `git ls-files` y caía a la lenta).
  const lanza = 'import { execFileSync } from "node:child_process";\n';
  assert.equal(esLenta("// tanda: rapida\n" + lanza), false);
  assert.equal(esLenta("// Intención: x\n// tanda: rapida\n" + lanza), false);
  assert.equal(esLenta("// tanda: lenta\nconst x = 1;\n"), true);
  assert.equal(esLenta(lanza), true, "sin marca manda la expresión");
  const lejos = "// relleno\n".repeat(40) + "// tanda: rapida\n" + lanza;
  assert.equal(esLenta(lejos), true, "una marca fuera de la cabeza no cuenta");
  assert.equal(esLenta("x = '// tanda: rapida'; " + lanza), true, "la marca es una línea propia, no texto dentro de una cadena");
});

test("RE_LENTA no confunde `spawnSync` (la palabra) con `spawn(` (la llamada)", () => {
  // Dos casos distintos que un `spawn\(` solo no cubriría: `spawnSync(` no lleva el `(` pegado.
  assert.equal(RE_LENTA.test("spawnSync("), true);
  assert.equal(RE_LENTA.test("spawn("), true);
});

test("partirTandas reparte sin perder ni duplicar: la unión es la lista entera", () => {
  const archivos = [
    { ruta: "a.test.mjs", texto: "puro" },
    { ruta: "b.test.mjs", texto: 'spawnSync(' },
    { ruta: "c.test.mjs", texto: 'node:http' },
    { ruta: "d.test.mjs", texto: "también puro" },
  ];
  const p = partirTandas(archivos);
  assert.deepEqual(p.rapidas, ["a.test.mjs", "d.test.mjs"]);
  assert.deepEqual(p.lentas, ["b.test.mjs", "c.test.mjs"]);
  const aud = auditarParticion(archivos.map((f) => f.ruta), p);
  assert.equal(aud.ok, true, JSON.stringify(aud));
});

test("auditarParticion nombra cada clase de rotura: falta, de-más y en-ambas", () => {
  assert.equal(auditarParticion(["a", "b", "c"], { rapidas: ["a"], lentas: ["b"] }).ok, false, "falta c");
  assert.equal(auditarParticion(["a"], { rapidas: ["a", "b"], lentas: [] }).ok, false, "sobra b");
  assert.equal(auditarParticion(["a"], { rapidas: ["a"], lentas: ["a"] }).ok, false, "a en las dos");
});

// --- CRUCE CONTRA EL ÁRBOL REAL ---------------------------------------------------------

/** Recorrido recursivo INDEPENDIENTE del `globSync` del workflow. */
function caminar(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...caminar(p));
    else if (e.name.endsWith(".test.mjs")) out.push(p.replaceAll("\\", "/"));
  }
  return out;
}

function leerTodas() {
  const viaGlob = globSync("scripts/**/*.test.mjs").map((r) => r.replaceAll("\\", "/")).sort();
  const particion = partirTandas(viaGlob.map((ruta) => ({ ruta, texto: readFileSync(ruta, "utf8") })));
  return { viaGlob, viaWalk: caminar("scripts").sort(), particion };
}

test("CRUCE REAL: el glob del workflow ve TODO lo que el recorrido recursivo ve", () => {
  // Mitad 1 de «ninguna prueba se pierde»: si mañana un archivo de prueba se muda a un
  // subdirectorio nuevo y el glob no lo ve, acá se pone rojo (no hace falta que nadie se acuerde).
  const { viaGlob, viaWalk } = leerTodas();
  assert.deepEqual(viaGlob, viaWalk, "globSync y el recorrido recursivo ven árboles distintos");
  assert.ok(viaGlob.length >= 150, `la suite trae ${viaGlob.length} archivos: un glob roto se vería acá`);
  // Un centinela PLANO y uno en SUBDIRECTORIO: si el glob pierde los subdirectorios, esto lo caza.
  assert.ok(viaGlob.includes("scripts/lib/tandas.test.mjs"), "falta un archivo plano conocido");
  assert.ok(viaGlob.includes("scripts/lib/asesor/cuestionario.test.mjs"), "falta un archivo de subdirectorio");
});

test("CRUCE REAL: la UNIÓN de las dos tandas es TODA la suite — ni una prueba se pierde", () => {
  // Mitad 2. Es EL test que el encargo pide: `rapidas ∪ lentas == toda la suite`, sin solapes.
  const { viaGlob, particion } = leerTodas();
  const aud = auditarParticion(viaGlob, particion);
  assert.equal(aud.ok, true, JSON.stringify(aud));
  // Las dos tandas tienen que existir: un clasificador que manda TODO a una sola tanda pasaría
  // la unión y no sería un split.
  assert.ok(particion.rapidas.length > 0 && particion.lentas.length > 0, "una de las tandas quedó vacía");
});

test("CRUCE CLI: las listas que el workflow imprime (`tandas.mjs rapidas` y `lentas`) son TODA la suite", () => {
  // El workflow no llama a la función: ejecuta las dos listas que imprime el CLI. Esta prueba mide
  // lo que CI realmente corre; la de la función sola podría quedar verde si el CLI perdiera un archivo.
  // Corre con el lector más lento (`salida-lenta.mjs`): un CLI que sale con salida en cola pierde la
  // cola de la lista sólo cuando el lector se atrasa; sin él, esto fallaría sólo con el runner cargado.
  const { viaGlob } = leerTodas();
  const conLectorLento = (args) =>
    execFileSync(process.execPath, ["--import", "./tests/herramientas/salida-lenta.mjs", ...args], { encoding: "utf8" });
  assert.equal(conLectorLento(["-e", "console.log('x'); process.exit(0)"]), "",
    "el lector lento no retiene la salida: esta prueba no vería un CLI que corta su lista");
  const listar = (sub) => conLectorLento(["scripts/tandas.mjs", sub]).split("\n").filter(Boolean);
  const aud = auditarParticion(viaGlob, { rapidas: listar("rapidas"), lentas: listar("lentas") });
  assert.equal(aud.ok, true, JSON.stringify(aud));
});

test("CRUCE REAL: a test file that opens Chrome runs in the slow batch, and «Por decidir»'s other tests in the fast one", () => {
  // Chrome starts inside tests/herramientas/chrome-frames.mjs, which stop-below-the-bar.mjs wraps and the expression
  // cannot see from the test's own text: a file that imports either needs its `// tanda: lenta` line. «Por decidir»'s
  // Chrome tests live in por-decidir-chrome.test.mjs so that a pull request, which skips the slow batch, still runs the
  // rest of them.
  const { viaGlob, particion } = leerTodas();
  const abrenChrome = viaGlob.filter((ruta) => /from "[^"]*\/(?:chrome-frames|stop-below-the-bar)\.mjs"/.test(readFileSync(ruta, "utf8")));
  assert.ok(abrenChrome.includes("scripts/lib/por-decidir-chrome.test.mjs"), `the files that open Chrome: ${abrenChrome.join(", ")}`);
  for (const ruta of abrenChrome) {
    assert.ok(particion.lentas.includes(ruta), `${ruta} opens Chrome and runs in the fast batch: its head needs «// tanda: lenta»`);
  }
  assert.ok(particion.rapidas.includes("scripts/lib/por-decidir.test.mjs"),
    "por-decidir.test.mjs left the fast batch: a test of it that starts a process belongs in por-decidir-chrome.test.mjs");
});

test("CRUCE REAL: no está verde por vacuidad — inyectar un archivo lento cae a la tanda lenta", () => {
  // Falsador de la clasificación: si `esLenta` dejara de mirar algo, este test seguiría verde y
  // el de la unión también. Acá se demuestra que un texto que lanza un proceso se va a `lentas`.
  const p = partirTandas([
    { ruta: "scripts/lib/inventado.test.mjs", texto: 'import { execFileSync } from "node:child_process";' },
  ]);
  assert.deepEqual(p.lentas, ["scripts/lib/inventado.test.mjs"]);
  assert.deepEqual(p.rapidas, []);
});
