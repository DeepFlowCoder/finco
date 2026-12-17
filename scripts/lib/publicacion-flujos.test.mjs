// Intent: FINC-49 (publish finco in minutes, rehearsed before and checked after): nobody pushes a tag by hand, the
// version is born a draft, it is published only after the rehearsal, and only Apple silicon is built. The pinning of
// every action by commit is judged by `pinned-actions.test.mjs`, which owns that rule.
// Each rule is tested on the real files and by sabotaging their text: a judge that never fails guards nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { juzgarPublicacion, juzgarSuite } from "../../ops/dev/publicacion/juez-flujos.mjs";

const DIR = new URL("../../.github/workflows/", import.meta.url);
const leer = (n) => readFileSync(new URL(n, DIR), "utf8");
const RELEASE = leer("release.yml");

test("the repository's release.yml meets every publication rule", () => {
  assert.deepEqual(juzgarPublicacion(RELEASE), []);
});

const sabotajes = {
  "a v* tag pushed by hand triggers the publication": [(t) => t.replace(/^on:\n/m, "on:\n  push:\n    tags: ['v*']\n"), "dispara-con-push-o-etiqueta"],
  "does not wait for the main suite": [(t) => t.replace("workflows: [suite]", "workflows: [canary]"), "no-espera-la-suite-de-main"],
  "accepts a red suite": [(t) => t.replaceAll("conclusion == 'success'", "conclusion != ''"), "la-puerta-no-exige-conclusion"],
  "publishes without the rehearsal": [(t) => t.replace(/(^  publicar:\n[\s\S]*?needs:\s*)\[[^\]]*\]/m, "$1[borrador]"), "publicar-no-necesita-el-ensayo"],
  "creates the version already published": [(t) => t.replace("--draft", ""), "el-borrador-no-es-borrador"],
  "builds Intel again": [(t) => t.replace("runs-on: macos-15\n", "runs-on: macos-15\n    strategy:\n      matrix:\n        chip: [arm64, x86_64]\n"), "sigue-armando-intel"],
  "has no provenance attestation": [(t) => t.replace(/actions\/attest-build-provenance@/g, "actions/otra@"), "sin-constancia-de-procedencia"],
  "no longer checks live after publishing": [(t) => t.replace("comprobar-publicada.mjs", "nada.mjs"), "verificar-no-comprueba-en-vivo"],
  "pushes the tag even if it is already on the remote, so a re-run cannot finish": [(t) => t.replace(/ls-remote/g, "ls-nada"), "publicar-no-reanuda"],
  "leaves the top-level permissions open": [(t) => t.replace(/^permissions:\s*\{\}/m, "permissions:\n  contents: write"), "permisos-de-arriba-no-vacios"],
};
for (const [nombre, [rompe, motivo]] of Object.entries(sabotajes)) {
  test(`the judge rejects a workflow that ${nombre}`, () => {
    const roto = rompe(RELEASE);
    assert.notEqual(roto, RELEASE, "the sabotage did not change the text: the test proves nothing");
    assert.ok(juzgarPublicacion(roto).some((m) => m.startsWith(motivo)), `esperaba ${motivo}`);
  });
}

// Intent: FINC-49 review: a merge that lands while the notes commit's suite runs must not cancel that run.
const SUITE = leer("suite.yml");
test("suite.yml never cancels the run of a push to main", () => {
  assert.deepEqual(juzgarSuite(SUITE), []);
});
for (const [nombre, rompe, motivo] of [
  ["one group per ref with cancel-in-progress", (t) => t.replace(/^concurrency:\n[\s\S]*?cancel-in-progress:.*\n/m, "concurrency:\n  group: ${{ github.workflow }}-${{ github.ref }}\n  cancel-in-progress: true\n"), "suite-cancela-pushes-a-main"],
  ["cancel-in-progress without the pull request condition", (t) => t.replace(/cancel-in-progress: \$\{\{.*\}\}/, "cancel-in-progress: ${{ github.event_name != 'x' }}"), "suite-cancela-pushes-a-main"],
]) {
  test(`the judge rejects a suite.yml with ${nombre}`, () => {
    const roto = rompe(SUITE);
    assert.notEqual(roto, SUITE);
    assert.ok(juzgarSuite(roto).includes(motivo), juzgarSuite(roto).join());
  });
}
