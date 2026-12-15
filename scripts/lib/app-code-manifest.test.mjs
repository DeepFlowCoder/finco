// Intent: FIC-227, «the phone door runs from the folder the installed app copies its code to, without
// loosening its version guard». That folder has no git, so the package's code manifest stands in for the
// annotated tag, HEAD and the clean tree: it must pass an exact copy of the registered, tagged version and
// stop every accident git would have caught. The code is a copy of real files of this repository.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildManifest, checkCode, parseManifest } from "./app-code-manifest.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const CODE = ["scripts/hogar.mjs", "scripts/lib/hogar-receptor.mjs", "ops/hogar.sh", "db/migrations/0001_ledger_init.sql", "taxonomy.json", "perfiles.json"];
const COMMIT = "a2ee7d0250efa6135f833355c734036a5295a762";
const OTHER_COMMIT = "1d3c9d1e850d8c9d136aca28f37c231f4c8f60ab";

/** A package's code folder and the folder the app copied it to, as instalador/preparar.sh leaves them. */
function installed(t, { tag = "v1.6" } = {}) {
  const base = mkdtempSync(join(tmpdir(), "fc-app-code-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const codeDir = join(base, "codigo"), folder = join(base, "finco");
  for (const path of CODE) {
    mkdirSync(dirname(join(codeDir, path)), { recursive: true });
    cpSync(join(RAIZ, path), join(codeDir, path));
  }
  const manifestText = JSON.stringify(buildManifest({ codeDir, commit: COMMIT, tag }));
  cpSync(codeDir, folder, { recursive: true });
  return { folder, manifestText, check: (registry = {}) => checkCode({ codeRoot: folder, manifestText, version: "v1.6", commit: COMMIT, ...registry }) };
}

test("an exact copy of the tagged package passes for its registered version, whatever the person taught perfiles.json or Finder left", (t) => {
  const app = installed(t);
  const manifest = parseManifest(app.manifestText);
  assert.deepEqual(manifest.roots, ["db", "ops", "scripts"]);
  assert.deepEqual(Object.keys(manifest.files), CODE.filter((p) => p !== "perfiles.json").sort());
  writeFileSync(join(app.folder, "perfiles.json"), '{"reglas":["learned by the person"]}');
  writeFileSync(join(app.folder, "scripts", "lib", ".DS_Store"), "Finder");
  assert.deepEqual(app.check(), { ok: true });
});

test("each accident in the copied code stops the door, as an edit, an untracked file or a missing file stops it in a checkout", (t) => {
  const cases = [
    ["file-differs", (f) => appendFileSync(join(f, "scripts/lib/hogar-receptor.mjs"), "\n")],
    ["file-differs", (f) => writeFileSync(join(f, "taxonomy.json"), "{}")],
    ["file-extra", (f) => writeFileSync(join(f, "scripts/lib/extra.mjs"), "export const x = 1;\n")],
    ["file-missing", (f) => rmSync(join(f, "ops/hogar.sh"))],
    ["file-missing", (f) => rmSync(join(f, "db"), { recursive: true })],
    ["file-special", (f) => { rmSync(join(f, "scripts/hogar.mjs")); symlinkSync(join(RAIZ, "scripts/hogar.mjs"), join(f, "scripts/hogar.mjs")); }],
    ["file-special", (f) => symlinkSync(join(RAIZ, "scripts"), join(f, "scripts/lib/elsewhere"))],
  ];
  for (const [reason, accident] of cases) {
    const app = installed(t);
    accident(app.folder);
    assert.deepEqual(app.check(), { ok: false, reason }, accident.toString());
  }
});

test("the manifest vouches only for the build of the registered version's annotated tag at the registered commit", (t) => {
  assert.deepEqual(installed(t, { tag: null }).check(), { ok: false, reason: "untagged-build" });
  const app = installed(t);
  assert.deepEqual(app.check({ version: "v1.5" }), { ok: false, reason: "version-differs" });
  assert.deepEqual(app.check({ commit: OTHER_COMMIT }), { ok: false, reason: "commit-differs" });
  const manifest = JSON.parse(app.manifestText);
  for (const text of ["", "{", JSON.stringify({ ...manifest, format: 2 }), JSON.stringify({ ...manifest, files: {} }),
    JSON.stringify({ ...manifest, roots: [".."] }), JSON.stringify({ ...manifest, files: { "../scripts/hogar.mjs": "0".repeat(64) } })]) {
    assert.deepEqual(checkCode({ codeRoot: app.folder, manifestText: text, version: "v1.6", commit: COMMIT }), { ok: false, reason: "manifest-invalid" }, text.slice(0, 40));
  }
});

test("a package's code folder with a link in it has no manifest", (t) => {
  const base = mkdtempSync(join(tmpdir(), "fc-app-code-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(join(base, "scripts"));
  symlinkSync(join(RAIZ, "scripts/hogar.mjs"), join(base, "scripts/hogar.mjs"));
  assert.throws(() => buildManifest({ codeDir: base, commit: COMMIT, tag: "v1.6" }), { reason: "file-special" });
});
