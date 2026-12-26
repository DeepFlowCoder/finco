// Intent: a pull request that declares the notes line of its own commit is refused on the pull request, before the squash
// merge replaces that commit and leaves main red with linea-commit-ajeno. The audit takes the pull request's base
// (`--base`) and requires every declared line to name a commit in its history; the suite's step passes that base only on
// a pull request. Invented repositories shaped like GitHub's merge checkout; no network or data.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { auditarVersiones } from "./version-disco.mjs";
import { trabajos } from "../../ops/dev/publicacion/juez-flujos.mjs";

const VERSION = fileURLToPath(new URL("../version.mjs", import.meta.url));
const SUITE = readFileSync(new URL("../../.github/workflows/suite.yml", import.meta.url), "utf8");
const STEP = "cobertura de notas de versión";
const ENV = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
const LINEA = (sha) => `---\ncommit: ${sha}\nnovedad: The board links its suggestion to the scenario screen.\nnovedad_es: El tablero enlaza su sugerencia con la pantalla de escenarios.\n---\n`;
const ruta = (sha) => `releases/lineas/${sha.slice(0, 12)}.md`;

/**
 * A main branch and a pull request that adds a feat and then the line of that feat, checked out the way GitHub's
 * `pull_request` run does: a merge commit whose first parent is the base. No tags, so no notes are owed.
 */
function pullRequestQueDeclaraSuPropioCommit(t) {
  const dir = mkdtempSync(join(tmpdir(), "version-line-on-base-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const g = (...a) => execFileSync("git", a, { cwd: dir, env: ENV, encoding: "utf8" }).trim();
  const poner = (r, texto) => { mkdirSync(dirname(join(dir, r)), { recursive: true }); writeFileSync(join(dir, r), texto); };
  const confirmar = (asunto, archivos) => { for (const [r, x] of Object.entries(archivos)) poner(r, x); g("add", "-A"); g("commit", "-q", "-m", asunto); return g("rev-parse", "HEAD"); };
  g("init", "-q", "-b", "main");
  const base = confirmar("chore: base", { "base.txt": "base\n" });
  g("checkout", "-q", "-b", "pr");
  const feat = confirmar("feat(tablero): link the suggestion", { "tablero.txt": "link\n" });
  confirmar("docs(release): declare the notes line of the link", { [ruta(feat)]: LINEA(feat) });
  g("checkout", "-q", "--detach", base);
  g("merge", "-q", "--no-ff", "--no-edit", "pr");
  return { dir, g, confirmar, base, feat };
}

/** The squash merge of `pr` into main, then main checked out: what the maintainer's merge leaves. */
function squash({ g }) {
  g("checkout", "-q", "main");
  g("merge", "-q", "--squash", "pr");
  g("commit", "-q", "-m", "feat(tablero): link the suggestion (#2)");
  return g("rev-parse", "HEAD");
}

test("a pull request's own commit in a declared line passes without a base, is refused with it, and is what turns main red after the squash", (t) => {
  const r = pullRequestQueDeclaraSuPropioCommit(t);
  assert.deepEqual([auditarVersiones(r.dir).ok, auditarVersiones(r.dir).motivos], [true, []], "without a base the commit is in HEAD's history, as it was on the pull request");
  const a = auditarVersiones(r.dir, undefined, { base: r.base });
  assert.deepEqual([a.ok, a.motivos], [false, [`line-commit-not-on-base:${r.feat.slice(0, 7)}`]]);
  const squashed = squash(r);
  assert.deepEqual(auditarVersiones(r.dir).motivos, ["linea-commit-ajeno"], "the squash leaves the branch commit out of main's history");
  // After merge, a pull request of its own names the commit on main, and its audit with the same rule passes.
  r.g("checkout", "-q", "-b", "linea");
  r.g("rm", "-q", ruta(r.feat));
  r.confirmar("docs(release): declare the notes line of the link", { [ruta(squashed)]: LINEA(squashed) });
  const despues = auditarVersiones(r.dir, undefined, { base: squashed });
  assert.deepEqual([despues.ok, despues.motivos], [true, []]);
});

test("a base the store does not hold, or one shaped like a flag, is refused instead of skipping the check", (t) => {
  const r = pullRequestQueDeclaraSuPropioCommit(t);
  assert.deepEqual(auditarVersiones(r.dir, undefined, { base: "f".repeat(40) }).motivos, ["base-not-a-commit"]);
  assert.deepEqual(auditarVersiones(r.dir, undefined, { base: "--all" }).motivos, ["base-not-a-commit"]);
  assert.deepEqual(auditarVersiones(r.dir, undefined, { base: "" }).motivos, ["base-not-a-commit"]);
});

const cli = (dir, ...a) => spawnSync(process.execPath, [VERSION, "--raiz", dir, ...a], { env: ENV, encoding: "utf8" });

test("the command names the commit and says to declare the line after merge, naming the commit on main", (t) => {
  const r = pullRequestQueDeclaraSuPropioCommit(t);
  const rojo = cli(r.dir, "auditar", "--base", r.base);
  assert.equal(rojo.status, 1, rojo.stderr);
  assert.match(rojo.stderr, new RegExp(`^  line-commit-not-on-base:${r.feat.slice(0, 7)}$`, "m"));
  assert.match(rojo.stderr, /declare it after merge, as releases\/lineas\/<sha12>\.md naming the commit on main/);
  assert.equal(cli(r.dir, "auditar").status, 0);
  for (const malo of [["siguiente", "--base", r.base], ["auditar", "--base", ""], ["auditar", "--base", "--raiz"]]) {
    const u = cli(r.dir, ...malo);
    assert.equal(u.status, 2, `${malo.join(" ")}: ${u.stderr}`);
    assert.match(u.stderr, /usage: .*auditar \[vX\.Y\] \[--base <commit>\]/);
  }
});

/** The step's env and single-line `run`, from suite.yml's `rapidas` job. */
function paso() {
  const lineas = trabajos(SUITE).rapidas.texto.split("\n");
  const i = lineas.findIndex((l) => l === `      - name: ${STEP}`);
  assert.ok(i >= 0, `suite.yml's rapidas job has no step named «${STEP}»`);
  const fin = lineas.findIndex((l, j) => j > i && /^ {6}(- |\S)/.test(l));
  const cuerpo = lineas.slice(i + 1, fin < 0 ? undefined : fin);
  const run = cuerpo.map((l) => /^ {8}run: (.+)$/.exec(l)?.[1]).find(Boolean);
  assert.ok(run && !run.startsWith("|"), "the step runs one line");
  const env = Object.fromEntries(cuerpo.map((l) => /^ {10}([A-Z_]+):\s*(.+?)\s*$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
  return { run, env };
}

/** Each `${{ a.b.c }}` of the step's env read from `contexto`; any other expression fails here instead of passing. */
function entorno(env, contexto) {
  return Object.fromEntries(Object.entries(env).map(([k, v]) => {
    const valor = v.replace(/\$\{\{\s*([a-z_]+(?:\.[a-z_]+)+)\s*\}\}/g, (_, c) => c.split(".").reduce((o, x) => o?.[x], contexto) ?? "");
    assert.doesNotMatch(valor, /\$\{\{/, `${k} holds an expression this test cannot render`);
    return [k, valor];
  }));
}

/** Runs the step's own line as Actions does (`bash -e`), with `scripts/version.mjs` forwarding to this tree's command. */
function correrPaso(dir, contexto) {
  const { run, env } = paso();
  mkdirSync(join(dir, "scripts"), { recursive: true });
  writeFileSync(join(dir, "scripts", "version.mjs"), `process.argv.splice(2, 0, "--raiz", process.cwd());\nawait import(${JSON.stringify(new URL("../version.mjs", import.meta.url).href)});\n`);
  return spawnSync("bash", ["-e", "-c", run], { cwd: dir, env: { ...ENV, ...entorno(env, contexto) }, encoding: "utf8" });
}

test("the suite's step passes the pull request's base, so the pull request is refused, and audits main without one", (t) => {
  const r = pullRequestQueDeclaraSuPropioCommit(t);
  const pr = correrPaso(r.dir, { github: { event: { pull_request: { base: { sha: r.base } } } } });
  assert.equal(pr.status, 1, pr.stderr);
  assert.match(pr.stderr, new RegExp(`line-commit-not-on-base:${r.feat.slice(0, 7)}`));
  squash(r);
  const main = correrPaso(r.dir, { github: { event: {} } });
  assert.equal(main.status, 1, main.stderr);
  assert.match(main.stderr, /^  linea-commit-ajeno$/m, "on main the step still audits, with no base to read");
});
