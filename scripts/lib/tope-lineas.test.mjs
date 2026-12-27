// tanda: rapida
// Intención: FIC-4 mejora 3 (aprobada por el capitán) — tope de 1000 líneas por archivo de código,
// con la lista de excepciones congelada para que sólo se achique.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EXCEPCIONES, EXTENSIONES_CON_TOPE, TOPE_LINEAS, lineasDe, violacionesDeTope } from "./tope-lineas.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("lineasDe cuenta como wc -l: un salto de línea, una línea", () => {
  assert.equal(lineasDe(""), 0);
  assert.equal(lineasDe("a\nb\n"), 2);
  assert.equal(lineasDe("a\nb"), 1);
});

test("el juez pide partir un archivo nuevo que pasa el tope, aunque sea por una línea", () => {
  const f = violacionesDeTope([{ ruta: "scripts/lib/nuevo.mjs", lineas: 1001 }, { ruta: "scripts/lib/justo.mjs", lineas: 1000 }], {});
  assert.deepEqual(f, ["scripts/lib/nuevo.mjs tiene 1001 líneas y el tope es 1000: pártelo (no se agregan excepciones)"]);
});

test("el juez niega que una excepción crezca y exige sacarla de la lista cuando ya cumple o desaparece", () => {
  const excepciones = { "a.mjs": 1500, "b.mjs": 1200, "c.mjs": 1100 };
  const f = violacionesDeTope([{ ruta: "a.mjs", lineas: 1501 }, { ruta: "b.mjs", lineas: 900 }], excepciones);
  assert.deepEqual(f, [
    "a.mjs creció a 1501 líneas; su techo congelado es 1500",
    "b.mjs bajó a 900 líneas (techo 1200): ya cumple el tope, quítala de la lista",
    "c.mjs está en la lista de excepciones pero ya no existe: quítala de la lista",
  ]);
});

test("el árbol versionado cumple el tope y la lista congelada es la de los archivos que hoy lo pasan", () => {
  const rutas = execFileSync("git", ["ls-files", "-z"], { cwd: RAIZ, encoding: "utf8" }).split("\0")
    .filter((r) => r && EXTENSIONES_CON_TOPE.test(r));
  const archivos = rutas.map((ruta) => ({ ruta, lineas: lineasDe(readFileSync(join(RAIZ, ruta), "utf8")) }));
  assert.deepEqual(violacionesDeTope(archivos), []);
  assert.deepEqual(EXCEPCIONES, {}, "the frozen list started at 15, only shrinks and is now empty: split the file");
  assert.equal(TOPE_LINEAS, 1000);
});
