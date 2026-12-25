// tanda: rapida
// Intent: the live check of a published version ties the dmg's build provenance to the release commit. The attestation
// names the commit the release run is filed under (main's tip when the suite finished), which is a later commit than the
// release commit when something merged during the suite. The check pins that commit and requires the release commit to be
// it or one of its ancestors. This runs the step's own script from release.yml, with the job's env rendered from it, on an
// invented repository; only `gh` and `curl` stand in, `gh` refusing as it does a --source-digest the attestation does not name.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { trabajos } from "../../ops/dev/publicacion/juez-flujos.mjs";

const RELEASE = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
const STEP = "The provenance attestation of the public dmg";

/** The `run: |` script of the verificar step whose name starts with STEP, dedented. */
function stepScript() {
  const lines = trabajos(RELEASE).verificar.texto.split("\n");
  const i = lines.findIndex((l) => l.startsWith(`      - name: ${STEP}`));
  assert.ok(i >= 0, `release.yml's verificar job has no step named «${STEP}…»`);
  const r = lines.findIndex((l, j) => j > i && /^        run: \|\s*$/.test(l));
  assert.ok(r > i && !lines.slice(i + 1, r).some((l) => l.startsWith("      - ")), "that step has no `run: |` block");
  const body = [];
  for (const l of lines.slice(r + 1)) { if (l.trim() && !l.startsWith("          ")) break; body.push(l.slice(10)); }
  return body.join("\n");
}

/** The verificar job's env, each `${{ a.b.c }}` read from `context`; any other expression fails here instead of passing. */
function jobEnv(context) {
  const block = /^    env:\n((?: {6}\S.*\n)+)/m.exec(trabajos(RELEASE).verificar.texto)?.[1];
  assert.ok(block, "release.yml's verificar job has no env");
  return Object.fromEntries(block.trimEnd().split("\n").map((l) => {
    const [, key, value] = /^ {6}([A-Z_]+):\s*(.+?)\s*$/.exec(l);
    return [key, value.replace(/\$\{\{\s*([a-z_]+(?:\.[a-z_]+)+)\s*\}\}/g, (_, c) => c.split(".").reduce((o, k) => o?.[k], context) ?? "")];
  }));
}

function scenario() {
  const dir = mkdtempSync(join(tmpdir(), "provenance-"));
  const repo = join(dir, "repo"), stubs = join(dir, "bin"), temp = join(dir, "runner-temp");
  for (const d of [repo, stubs, temp]) mkdirSync(d);
  const g = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const commit = (msg) => { g("commit", "-q", "--allow-empty", "-m", msg); return g("rev-parse", "HEAD"); };
  g("init", "-q", "-b", "main");
  const base = commit("chore: base");
  const notes = commit("docs(releases): add v9.1");
  const later = commit("fix: merged while the suite ran");
  g("checkout", "-q", "-b", "other", base);
  const offMain = commit("fix: never on main");
  g("checkout", "-q", notes);
  writeFileSync(join(stubs, "curl"), '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = -o ] && { printf dmg > "$2"; exit 0; }; shift; done\nexit 2\n');
  writeFileSync(join(stubs, "gh"), [
    "#!/bin/sh",
    'printf "%s\\n" "$*" >> "$GH_CALLS"',
    '[ "$1 $2" = "attestation verify" ] || { echo "unexpected gh $*" >&2; exit 2; }',
    'while [ $# -gt 0 ]; do',
    '  if [ "$1" = --source-digest ] && [ "$2" != "$ATTESTED_COMMIT" ]; then echo "Error: expected SourceRepositoryDigest to be $2, got $ATTESTED_COMMIT" >&2; exit 1; fi',
    "  shift",
    "done",
    "",
  ].join("\n"));
  for (const s of ["curl", "gh"]) chmodSync(join(stubs, s), 0o755);
  const run = ({ sha, runCommit, attested }) => {
    const calls = join(dir, `gh-${Math.random().toString(36).slice(2)}`);
    writeFileSync(calls, "");
    const env = {
      ...jobEnv({ needs: { decidir: { outputs: { version: "v9.1", sha, previa: "v9.0" } }, armar: { outputs: { huella: "0".repeat(64) } } }, github: { token: "x", repository: "example/finco" } }),
      PATH: `${stubs}${delimiter}${process.env.PATH}`, GITHUB_SHA: runCommit, RUNNER_TEMP: temp, ATTESTED_COMMIT: attested, GH_CALLS: calls,
    };
    const r = spawnSync("bash", ["--noprofile", "--norc", "-e", "-c", stepScript()], { cwd: repo, env, encoding: "utf8" });
    return { ...r, gh: readFileSync(calls, "utf8").trim().split("\n").filter(Boolean) };
  };
  return { dir, notes, later, offMain, run };
}
const s = scenario();
after(() => rmSync(s.dir, { recursive: true, force: true }));

test("the job's env gives the step the release commit decidir chose", () => {
  assert.equal(jobEnv({ needs: { decidir: { outputs: { sha: "abc" } } } }).SHA, "abc");
});

test("a run filed under a commit merged after the notes passes: the pin is that commit and the release commit is its ancestor", () => {
  const r = s.run({ sha: s.notes, runCommit: s.later, attested: s.later });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.gh.length, 1);
  assert.match(r.gh[0], new RegExp(`--source-digest ${s.later}`));
  assert.match(r.stdout, new RegExp(`the provenance names ${s.later}; the dmg was built from the release commit ${s.notes}`));
});

test("a run filed under the release commit itself passes", () => {
  const r = s.run({ sha: s.notes, runCommit: s.notes, attested: s.notes });
  assert.equal(r.status, 0, r.stderr);
});

test("an attestation that names a commit other than the run's is red", () => {
  for (const attested of [s.offMain, s.notes]) {
    const r = s.run({ sha: s.notes, runCommit: s.later, attested });
    assert.notEqual(r.status, 0, `the check passed an attestation naming ${attested}`);
    assert.match(r.stderr, /expected SourceRepositoryDigest/);
  }
});

test("a release commit that is not the commit the provenance names nor one of its ancestors is red", () => {
  const r = s.run({ sha: s.offMain, runCommit: s.later, attested: s.later });
  assert.equal(r.status, 1);
  assert.match(r.stdout, new RegExp(`the provenance names ${s.later}, and the release commit ${s.offMain} is neither it nor one of its ancestors`));
});
