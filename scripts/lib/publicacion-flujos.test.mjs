// Intent: FINC-49 (publicar finco en minutos, ensayado antes y comprobado después): nadie empuja una etiqueta a mano,
// la versión nace borrador, sólo se publica tras el ensayo, cada acción va fijada por commit y sólo hay Apple silicon.
// Cada regla se prueba sobre los archivos reales y saboteando su texto: un juez que nunca falla no vigila nada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { accionesSinFijar, juzgarPublicacion } from "../../ops/dev/publicacion/juez-flujos.mjs";

const DIR = new URL("../../.github/workflows/", import.meta.url);
const leer = (n) => readFileSync(new URL(n, DIR), "utf8");
const RELEASE = leer("release.yml");

test("release.yml del repositorio cumple todas las reglas de la publicación", () => {
  assert.deepEqual(juzgarPublicacion(RELEASE), []);
});

test("toda acción de todo flujo va fijada por su commit completo con la versión en el comentario", () => {
  for (const f of readdirSync(DIR).filter((n) => n.endsWith(".yml"))) {
    assert.deepEqual(accionesSinFijar(leer(f)), [], f);
  }
});

const sabotajes = {
  "una etiqueta v* a mano dispara la publicación": [(t) => t.replace(/^on:\n/m, "on:\n  push:\n    tags: ['v*']\n"), "dispara-con-push-o-etiqueta"],
  "no espera a la suite de main": [(t) => t.replace("workflows: [suite]", "workflows: [canary]"), "no-espera-la-suite-de-main"],
  "acepta una suite roja": [(t) => t.replaceAll("conclusion == 'success'", "conclusion != ''"), "la-puerta-no-exige-conclusion"],
  "publica sin pasar por el ensayo": [(t) => t.replace(/(^  publicar:\n[\s\S]*?needs:\s*)\[[^\]]*\]/m, "$1[borrador]"), "publicar-no-necesita-el-ensayo"],
  "crea la versión ya publicada": [(t) => t.replace("--draft", ""), "el-borrador-no-es-borrador"],
  "vuelve a armar Intel": [(t) => t.replace("runs-on: macos-15\n", "runs-on: macos-15\n    strategy:\n      matrix:\n        chip: [arm64, x86_64]\n"), "sigue-armando-intel"],
  "sin constancia de procedencia": [(t) => t.replace(/actions\/attest-build-provenance@/g, "actions/otra@"), "sin-constancia-de-procedencia"],
  "verificar ya no comprueba en vivo": [(t) => t.replace("comprobar-publicada.mjs", "nada.mjs"), "verificar-no-comprueba-en-vivo"],
  "permisos de arriba abiertos": [(t) => t.replace(/^permissions:\s*\{\}/m, "permissions:\n  contents: write"), "permisos-de-arriba-no-vacios"],
};
for (const [nombre, [rompe, motivo]] of Object.entries(sabotajes)) {
  test(`el juez rechaza un flujo que ${nombre}`, () => {
    const roto = rompe(RELEASE);
    assert.notEqual(roto, RELEASE, "el sabotaje no cambió el texto: la prueba no prueba nada");
    assert.ok(juzgarPublicacion(roto).some((m) => m.startsWith(motivo)), `esperaba ${motivo}`);
  });
}

test("el juez rechaza una acción fijada por etiqueta", () => {
  const roto = RELEASE.replace(/(actions\/checkout)@[0-9a-f]{40}\s+# v[\d.]+/, "$1@v4");
  assert.equal(accionesSinFijar(roto).length, 1);
});
