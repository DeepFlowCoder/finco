// Intención: el pedido del capitán de compartir finco SIN sus datos y con «sin pruebas ni
// herramientas de desarrollo adentro» (FIC-149, pieza instalador). Lee el repo real: lo que
// importa es qué entra de verdad, no una lista inventada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { entraAlPaquete, importsRotos, listaDelPaquete } from "./instalador-lista.mjs";

const repo = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  .split("\0").filter(Boolean);
const lista = listaDelPaquete(repo);

test("el paquete no lleva pruebas, recibos, specs, documentos ni herramientas de desarrollo", () => {
  const colados = lista.filter((r) =>
    /\.test\.mjs$/.test(r) || /^(receipts|specs|docs|tests|prototipos)\//.test(r) ||
    /^(AGENTS|CLAUDE|STRATEGY|decisions)/.test(r) || r.startsWith("ops/dev/") || r.startsWith("scripts/ventana-mac/"));
  assert.deepEqual(colados, []);
});

test("el paquete lleva lo que hace falta para arrancar vacío", () => {
  for (const r of ["scripts/crear-libro.mjs", "scripts/onboarding-formulario.mjs", "ops/app.sh",
    "perfiles.json", "taxonomy.json", "scripts/lib/confinamiento.mjs"]) {
    assert.ok(lista.includes(r), r);
  }
  assert.ok(lista.some((r) => r.startsWith("db/migrations/")));
});

test("el paquete lleva las notas de versión: «Novedades» las lee de la carpeta de uso tras actualizar", () => {
  assert.equal(entraAlPaquete("releases/v1.0.md"), true);
  assert.ok(lista.some((r) => /^releases\/v\d+\.\d+(\.\d+)?\.md$/.test(r)));
});

test("ningún archivo del paquete importa uno que se quedó fuera", () => {
  const archivos = lista.filter((r) => r.endsWith(".mjs")).map((ruta) => ({ ruta, texto: readFileSync(ruta, "utf8") }));
  assert.deepEqual(importsRotos(archivos, repo), []);
});

test("importsRotos señala un import relativo hacia un archivo que no entró", () => {
  const rotos = importsRotos(
    [{ ruta: "scripts/a.mjs", texto: 'import { x } from "./lib/b.mjs";\nawait import("./lib/c.mjs");' }],
    ["scripts/a.mjs", "scripts/lib/b.mjs", "scripts/lib/c.mjs"],
  );
  assert.deepEqual(rotos.map((r) => r.destino), ["scripts/lib/b.mjs", "scripts/lib/c.mjs"]);
});

test("entraAlPaquete: las pruebas y los guiones de desarrollo quedan fuera, el código de uso entra", () => {
  assert.equal(entraAlPaquete("scripts/lib/ledger.test.mjs"), false);
  assert.equal(entraAlPaquete("scripts/recibo.mjs"), false);
  assert.equal(entraAlPaquete("ops/dev/oraculo.sh"), false);
  assert.equal(entraAlPaquete("receipts/0001-x.md"), false);
  assert.equal(entraAlPaquete("scripts/lib/ledger.mjs"), true);
  assert.equal(entraAlPaquete("perfiles.json"), true);
});
