// Intent (backlog idea M-003, requested by the maintainer): a commit made while the fast test batch
// is red is refused, and the same commit goes through once the batch is green.
// The real hook runs in a scratch repository whose privacy gate and batch list are stand-ins, so the
// test judges the hook's wiring and not the 90 seconds of the real batch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GANCHO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".githooks", "pre-commit");

// A hook runs with the commit's own GIT_* variables and, under node --test, with NODE_TEST_CONTEXT,
// which would turn the hook's inner `node --test` into a child of this run.
function entorno() {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  for (const k of Object.keys(env)) if (k === "NODE_TEST_CONTEXT" || /^GIT_(DIR|INDEX_FILE|WORK_TREE|PREFIX)$/.test(k)) delete env[k];
  return env;
}

function repoDePrueba(textoPrueba) {
  const raiz = mkdtempSync(join(tmpdir(), "finco-pre-commit-"));
  const git = (...a) => execFileSync("git", a, { cwd: raiz, env: entorno(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Scratch");
  git("config", "user.email", "scratch@example.invalid");
  mkdirSync(join(raiz, ".githooks"));
  copyFileSync(GANCHO, join(raiz, ".githooks", "pre-commit"));
  chmodSync(join(raiz, ".githooks", "pre-commit"), 0o755);
  mkdirSync(join(raiz, "scripts"));
  writeFileSync(join(raiz, "scripts", "privacy-gate.mjs"), "process.exit(0);\n");
  writeFileSync(join(raiz, "scripts", "tandas.mjs"), 'console.log("scripts/lote.test.mjs");\n');
  writeFileSync(join(raiz, "scripts", "lote.test.mjs"), textoPrueba);
  git("config", "core.hooksPath", join(raiz, ".githooks"));
  git("add", "-A");
  return { raiz, git };
}

const VERDE = 'import { test } from "node:test";\ntest("green", () => {});\n';
const ROJO = 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("red", () => assert.equal(1, 2));\n';

function commit(raiz) {
  return spawnSync("git", ["commit", "-q", "-m", "chore: scratch"], { cwd: raiz, env: entorno(), encoding: "utf8" });
}

test("a commit is refused while the fast batch is red, and nothing is committed", () => {
  const { raiz, git } = repoDePrueba(ROJO);
  try {
    const r = commit(raiz);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /fast test batch failed/);
    assert.match(r.stderr, /red/, "shows the failing test");
    assert.throws(() => git("rev-parse", "HEAD"), "no commit exists");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("the same commit goes through once the fast batch is green", () => {
  const { raiz, git } = repoDePrueba(VERDE);
  try {
    const r = commit(raiz);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(git("log", "--format=%s").trim(), "chore: scratch");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});
