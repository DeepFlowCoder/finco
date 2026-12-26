// Intent (server-side privacy gate, requested by the maintainer): the commit hook's gate refuses a
// binary outside the closed list instead of passing it unread, and a git failure refuses and names the
// file instead of skipping it. Every value is invented and assembled at run time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gitShim } from "../../tests/herramientas/git-shim.mjs";
import { monthHelpers } from "../../tests/herramientas/month-helpers.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLABE = ["0123", "4567", "8901", "2345", "67"].join("");
const AMBIENTE = (extra = {}) => ({
  PATH: process.env.PATH, HOME: tmpdir(), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "Prueba", GIT_AUTHOR_EMAIL: "prueba@example.invalid", GIT_COMMITTER_NAME: "Prueba", GIT_COMMITTER_EMAIL: "prueba@example.invalid", ...extra,
});

// The gate runs git in the tree that holds the script, so the test copies the script and what it imports.
function arbol() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "privacy-gate-")));
  for (const f of ["privacy-gate.mjs", "lib/finance-recognizers.mjs", "lib/cli-args.mjs", "lib/binarios-permitidos.mjs", "lib/pre-push.mjs", "lib/marcadores.mjs"]) {
    mkdirSync(dirname(join(dir, "scripts", f)), { recursive: true });
    copyFileSync(join(RAIZ, "scripts", f), join(dir, "scripts", f));
  }
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir, env: AMBIENTE() });
  const poner = (ruta, contenido) => {
    mkdirSync(dirname(join(dir, ruta)), { recursive: true });
    writeFileSync(join(dir, ruta), contenido);
    execFileSync("git", ["add", ruta], { cwd: dir, env: AMBIENTE() });
  };
  const git = (...a) => execFileSync("git", a, { cwd: dir, env: AMBIENTE(), encoding: "utf8" });
  const correr = (env = {}) => spawnSync(process.execPath, [join(dir, "scripts", "privacy-gate.mjs"), "--staged"], { cwd: dir, env: AMBIENTE(env), encoding: "utf8" });
  return { dir, poner, git, correr, quitar: () => rmSync(dir, { recursive: true, force: true }) };
}
const BINARIO = Buffer.concat([Buffer.from([0, 1, 0]), Buffer.from(CLABE), Buffer.from([0, 255])]);

test("a staged text file with a value is refused (control: the gate reads text)", () => {
  const t = arbol();
  try {
    t.poner("notes.txt", `account ${CLABE}\n`);
    const r = t.correr();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /notes\.txt:1 \[/);
    assert.ok(!r.stderr.includes(CLABE));
  } finally { t.quitar(); }
});

test("a staged binary is refused outside the closed list and passes on a path of it", () => {
  const t = arbol();
  try {
    t.poner("data/statement.bin", BINARIO);
    const r = t.correr();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /data\/statement\.bin:0 \[binary-unread\]/);
    execFileSync("git", ["rm", "-q", "--cached", "data/statement.bin"], { cwd: t.dir, env: AMBIENTE() });
    t.poner("site/media/shot.png", BINARIO);
    const ok = t.correr();
    assert.equal(ok.status, 0, ok.stderr);
  } finally { t.quitar(); }
});

test("a git failure while reading a staged file refuses and names the file", () => {
  const t = arbol();
  // Only the call that reads a staged file's patch passes `--literal-pathspecs`, since it names that file.
  const shim = gitShim("--literal-pathspecs", "exit 128");
  try {
    t.poner("notes.txt", "harmless\n");
    const r = t.correr({ PATH: shim.PATH });
    assert.equal(r.status, 1, "an unreadable file must not read as clean");
    assert.match(r.stderr, /notes\.txt/);
  } finally { t.quitar(); shim.remove(); }
});

test("staged text that replaces a tracked binary file is read, not called unread", () => {
  const t = arbol();
  try {
    t.poner("data/statement.bin", Buffer.from([0, 1, 2, 0]));
    execFileSync("git", ["commit", "-q", "-m", "chore: binary", "--no-verify"], { cwd: t.dir, env: AMBIENTE() });
    t.poner("data/statement.bin", "harmless\n");
    const limpio = t.correr();
    assert.equal(limpio.status, 0, limpio.stderr);
    t.poner("data/statement.bin", `line\naccount ${CLABE}\n`);
    const r = t.correr();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /data\/statement\.bin:2 \[/);
  } finally { t.quitar(); }
});

test("staged names with a space or a non-ASCII character are read, and a binary under one is refused", () => {
  const t = arbol();
  try {
    t.poner("monthly notes.txt", `account ${CLABE}\n`);
    t.poner("año.txt", `account ${CLABE}\n`);
    t.poner("datos/año.bin", BINARIO);
    const r = t.correr();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /monthly notes\.txt:1 \[/);
    assert.match(r.stderr, /año\.txt:1 \[/);
    assert.match(r.stderr, /datos\/año\.bin:0 \[binary-unread\]/);
  } finally { t.quitar(); }
});

test("an added line that starts with two plus signs is content, not a header", () => {
  const t = arbol();
  try {
    t.poner("notes.txt", `++ account ${CLABE}\n`);
    const r = t.correr();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /notes\.txt:1 \[/);
  } finally { t.quitar(); }
});

test("an external diff tool or color setting does not change what the gate reads", () => {
  const t = arbol();
  const dir = mkdtempSync(join(tmpdir(), "diff-externo-"));
  try {
    writeFileSync(join(dir, "mudo.sh"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    t.poner("notes.txt", `account ${CLABE}\n`);
    const r = t.correr({ GIT_EXTERNAL_DIFF: join(dir, "mudo.sh"), GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "color.ui", GIT_CONFIG_VALUE_0: "always" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /notes\.txt:1 \[/);
  } finally { t.quitar(); rmSync(dir, { recursive: true, force: true }); }
});

test("a staged patch that adds up to fewer lines than git counts refuses and names the file", () => {
  const t = arbol();
  const shim = gitShim("--literal-pathspecs", "exit 0");
  try {
    t.poner("notes.txt", `account ${CLABE}\n`);
    const r = t.correr({ PATH: shim.PATH });
    assert.equal(r.status, 1, "unread is not clean");
    assert.match(r.stderr, /notes\.txt/);
  } finally { t.quitar(); shim.remove(); }
});

// The bug this fixes: the commit hook refused clean staged changes because it read the added lines at zero
// context and counted them at git's default one.
test("a clean staged change is not refused when git pairs its zero-context diff another way", () => {
  const t = arbol();
  try {
    t.poner("meses.mjs", monthHelpers.before);
    t.git("commit", "-q", "-m", "feat: month helpers", "--no-verify");
    t.poner("meses.mjs", monthHelpers.after);
    const [contadas] = t.git("diff", "--cached", "--numstat").split("\t");
    assert.equal(Number(contadas), monthHelpers.added, "git counts the whole rewritten body as added");
    const sinContexto = t.git("diff", "--cached", "-U0").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++"));
    assert.notEqual(sinContexto.length, monthHelpers.added, "this git no longer pairs the kept blank line another way at zero context: the case is gone");
    const r = t.correr();
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /privacy-gate: OK/);
  } finally { t.quitar(); }
});

test("a staged value below unchanged lines is named at its line in the new file, also under diff.suppressBlankEmpty", () => {
  const t = arbol();
  try {
    t.poner("README", "finco\n\nold note\nkeep\n");
    t.git("commit", "-q", "-m", "chore: base", "--no-verify");
    t.poner("README", `finco\n\nkeep\naccount ${CLABE}\n`);
    // That setting prints a blank unchanged line as an empty one instead of a lone space.
    for (const vacia of ["false", "true"]) {
      t.git("config", "diff.suppressBlankEmpty", vacia);
      const r = t.correr();
      assert.equal(r.status, 1, r.stderr);
      assert.ok(r.stderr.includes("README:4 ["), `suppressBlankEmpty ${vacia}: ${r.stderr}`);
    }
  } finally { t.quitar(); }
});
