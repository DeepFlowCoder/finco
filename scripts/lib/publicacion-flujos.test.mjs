// Intent: FINC-49 (publish finco in minutes, rehearsed before and checked after): nobody pushes a tag by hand, the
// version is born a draft, it is published only after the rehearsal, and only Apple silicon is built. The pinning of
// every action by commit is judged by `pinned-actions.test.mjs`, which owns that rule.
// Each rule is tested on the real files and by sabotaging their text: a judge that never fails guards nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { juzgarPublicacion, juzgarRecorrido, juzgarSuite } from "../../ops/dev/publicacion/juez-flujos.mjs";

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
  "writes notes that do not name the PDF readers": [(t) => t.replace(/^\s+node ops\/dev\/pin-readers\.mjs notes\n/m, "\n"), "notes-do-not-name-the-readers"],
  "builds Intel again": [(t) => t.replace("runs-on: macos-15\n", "runs-on: macos-15\n    strategy:\n      matrix:\n        chip: [arm64, x86_64]\n"), "sigue-armando-intel"],
  "has no provenance attestation": [(t) => t.replace(/actions\/attest-build-provenance@/g, "actions/otra@"), "sin-constancia-de-procedencia"],
  "no longer checks live after publishing": [(t) => t.replace("comprobar-publicada.mjs", "nada.mjs"), "verificar-no-comprueba-en-vivo"],
  "pushes the tag even if it is already on the remote, so a re-run cannot finish": [(t) => t.replace(/ls-remote/g, "ls-nada"), "publicar-no-reanuda"],
  "publishes without waiting for the household journey": [(t) => t.replace("needs: [decidir, armar, borrador, firma, ensayo, recorrido]", "needs: [decidir, armar, borrador, firma, ensayo]"), "publicar-no-necesita-el-recorrido"],
  "lets a red household journey through": [(t) => t.replace("(needs.recorrido.result == 'success' || ", "(needs.recorrido.result != 'x' || "), "publicar-no-exige-el-recorrido-verde"],
  "does not ask the gate whether the journey is required": [(t) => t.replaceAll("puerta-recorrido.mjs", "nada.mjs"), "la-puerta-no-decide-el-recorrido"],
  "lets a red rehearsal through": [(t) => t.replace("needs.ensayo.result == 'success' && ", ""), "publicar-no-exige-el-ensayo-verde"],
  "skips the live check when the journey is skipped": [(t) => t.replace("if: ${{ !cancelled() && needs.publicar.result == 'success' }}", "# no if"), "verificar-no-sale-con-el-recorrido-saltado"],
  "hides a crash of the journey gate": [(t) => t.replace(/case "\$exige" in true\|false\)/, "case x in true|false)"), "la-puerta-del-recorrido-falla-abierta"],
  "does not gate the rehearsal on the signature": [(t) => t.replace(/(^  ensayo:\n[\s\S]*?needs:\s*)\[[^\]]*\]/m, "$1[decidir, armar, borrador]"), "el-ensayo-no-necesita-la-firma"],
  "publishes without the signature": [(t) => t.replace(/(^  publicar:\n[\s\S]*?needs:\s*)\[[^\]]*\]/m, "$1[decidir, armar, borrador, ensayo, recorrido]"), "publicar-no-necesita-la-firma"],
  "has a signature job that no longer checks the signature": [(t) => t.replace("verificar-borrador.mjs", "nada.mjs"), "la-firma-no-corre-verificar-borrador"],
  "publishes without comparing the signature it rehearsed": [(t) => t.replace('"finco-${VERSION#v}-arm64.dmg.sha256" "finco-${VERSION#v}-arm64.dmg.sig"; do', '"finco-${VERSION#v}-arm64.dmg.sha256"; do'), "publicar-no-compara-la-firma"],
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

// Intent: FINC-132 (recorrido-mac): the journey on the installed dmg runs daily and by hand, and gates the publication.
const RECORRIDO = leer("recorrido-mac.yml");
test("recorrido-mac.yml meets every journey rule", () => {
  assert.deepEqual(juzgarRecorrido(RECORRIDO), []);
});
for (const [nombre, rompe, motivo] of [
  ["has no daily schedule", (t) => t.replace(/^  schedule:/m, "  otro:"), "sin-disparo-schedule"],
  ["cannot be dispatched by hand", (t) => t.replace(/^  workflow_dispatch:/m, "  otro:"), "sin-disparo-workflow_dispatch"],
  ["filters by paths", (t) => t.replace(/^on:\n/m, "on:\n  pull_request:\n    paths: ['x']\n"), "filtra-por-paths"],
  ["uses a secret", (t) => t.replace("GH_TOKEN: ${{ github.token }}", "GH_TOKEN: ${{ secrets.TOKEN }}"), "usa-secretos"],
  ["runs on Linux", (t) => t.replace(/^(  recorrer:\n[\s\S]*?runs-on: )macos-15/m, "$1ubuntu-latest"), "el-recorrido-no-corre-en-macos"],
  ["drops the screenshots when red", (t) => t.replace(/(upload-artifact@[^\n]*\n\s+)if: \$\{\{ always\(\) \}\}/, "$1if: ${{ success() }}"), "las-capturas-no-se-suben-siempre"],
  ["does not run the runner", (t) => t.replaceAll("ops/dev/publicacion/recorrido-mac.mjs", "ops/dev/publicacion/otra.mjs"), "no-corre-recorrido-mac"],
]) {
  test(`the judge rejects a recorrido-mac.yml that ${nombre}`, () => {
    const roto = rompe(RECORRIDO);
    assert.notEqual(roto, RECORRIDO, "the sabotage did not change the text: the test proves nothing");
    assert.ok(juzgarRecorrido(roto).includes(motivo), juzgarRecorrido(roto).join());
  });
}
