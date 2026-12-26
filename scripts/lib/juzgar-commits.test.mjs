// Intent (server-side privacy gate, requested by the maintainer): the server judges every commit a pull
// request or a push to main adds, not only the net diff; a binary outside the closed list is refused;
// a git failure refuses and names the commit. Every value is invented and assembled at run time: the
// commit hook's recognizer judges this file too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gitShim } from "../../tests/herramientas/git-shim.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const JUEZ = join(RAIZ, "scripts", "juzgar-commits.mjs");
const CLABE = ["0123", "4567", "8901", "2345", "67"].join("");
const AMBIENTE = (extra = {}) => ({
  PATH: process.env.PATH, HOME: tmpdir(), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "Prueba", GIT_AUTHOR_EMAIL: "prueba@example.invalid", GIT_COMMITTER_NAME: "Prueba", GIT_COMMITTER_EMAIL: "prueba@example.invalid", ...extra,
});

function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "juzgar-commits-")));
  const git = (...a) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...a], { cwd: dir, env: AMBIENTE(), encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  const poner = (ruta, contenido, mensaje) => {
    mkdirSync(dirname(join(dir, ruta)), { recursive: true });
    writeFileSync(join(dir, ruta), contenido);
    git("add", "-A");
    git("commit", "-q", "-m", mensaje);
    return git("rev-parse", "HEAD");
  };
  return { dir, git, poner, quitar: () => rmSync(dir, { recursive: true, force: true }) };
}

const juzgar = (r, args, env = {}) => spawnSync(process.execPath, [JUEZ, ...args], { cwd: r.dir, env: AMBIENTE(env), encoding: "utf8" });

test("a value added in a middle commit and removed later is refused, while the net diff cannot see it", () => {
  const r = repo();
  try {
    const base = r.poner("README", "finco\n", "chore: base");
    const medio = r.poner("notes.txt", `account ${CLABE}\n`, "feat: note");
    const fin = r.poner("README", "finco\nanother line\n", "chore: more");
    r.git("rm", "-q", "notes.txt");
    r.git("commit", "-q", "-m", "fix: drop the note");
    assert.equal(r.git("diff", "--name-only", base, "HEAD").includes("notes.txt"), false, "the net diff no longer carries the file");
    const v = juzgar(r, ["--desde", base]);
    assert.equal(v.status, 1);
    assert.ok(v.stderr.includes(`${medio.slice(0, 7)} notes.txt:1 [`), v.stderr);
    assert.ok(!v.stderr.includes(fin.slice(0, 7)), "it blames only the commit that added it");
    assert.ok(!v.stderr.includes(CLABE), "the output never writes the value");
  } finally { r.quitar(); }
});

test("a clean range passes and counts its commits; a value in a commit message is refused", () => {
  const r = repo();
  try {
    const base = r.poner("README", "finco\n", "chore: base");
    r.poner("a.txt", "one\n", "feat: a");
    r.poner("b.txt", "two\n", "feat: b");
    const limpio = juzgar(r, ["--desde", base]);
    assert.equal(limpio.status, 0, limpio.stderr);
    assert.match(limpio.stdout, /2 commits checked, 0 findings/);
    const sucio = r.poner("c.txt", "three\n", `feat: c ${CLABE}`);
    const v = juzgar(r, ["--desde", base]);
    assert.equal(v.status, 1);
    assert.ok(v.stderr.includes(`${sucio.slice(0, 7)} mensaje:1 [`), v.stderr);
  } finally { r.quitar(); }
});

test("a binary carrying a value is refused outside the closed list and passes on a path of it", () => {
  const r = repo();
  try {
    const base = r.poner("README", "finco\n", "chore: base");
    const binario = Buffer.concat([Buffer.from([0, 1, 2, 0]), Buffer.from(CLABE), Buffer.from([0, 255])]);
    r.poner("data/statement.bin", binario, "feat: binario");
    const v = juzgar(r, ["--desde", base]);
    assert.equal(v.status, 1);
    assert.match(v.stderr, /data\/statement\.bin \(binary file outside the closed list, unread\)/);
    assert.ok(!v.stderr.includes(CLABE));
    // The same bytes under another extension of the same folder are not on the list either.
    const r2 = repo();
    try {
      const b2 = r2.poner("README", "finco\n", "chore: base");
      r2.poner("site/media/image.gif", binario, "feat: gif");
      assert.equal(juzgar(r2, ["--desde", b2]).status, 1);
      const b3 = r2.git("rev-parse", "HEAD");
      r2.poner("site/media/image.png", binario, "feat: png");
      const ok = juzgar(r2, ["--desde", b3]);
      assert.equal(ok.status, 0, ok.stderr);
    } finally { r2.quitar(); }
  } finally { r.quitar(); }
});

test("a git failure refuses and names the commit; so does a missing or empty base", () => {
  const r = repo();
  const shim = gitShim("diff-tree -m --first-parent -p", 'echo "fatal: simulated failure" >&2; exit 128');
  try {
    const base = r.poner("README", "finco\n", "chore: base");
    const medio = r.poner("a.txt", "one\n", "feat: a");
    const v = juzgar(r, ["--desde", base], { PATH: shim.PATH });
    assert.equal(v.status, 1, "a broken git must not read as clean");
    assert.ok(v.stderr.includes(`git failed reading the patch of ${medio.slice(0, 7)}`), v.stderr);
    assert.equal(juzgar(r, ["--desde", "no-existe"]).status, 1);
    assert.equal(juzgar(r, ["--desde", "0".repeat(40)]).status, 1);
  } finally { r.quitar(); shim.remove(); }
});

test("misuse exits 2: no --desde, or an unknown flag", () => {
  const r = repo();
  try {
    r.poner("README", "finco\n", "chore: base");
    assert.equal(juzgar(r, []).status, 2);
    assert.equal(juzgar(r, ["--desde", "HEAD", "--hasta-ahora", "x"]).status, 2);
  } finally { r.quitar(); }
});

test("text that replaces a binary file is read whole, because the patch shows it no lines", () => {
  const r = repo();
  try {
    r.poner("data/statement.bin", Buffer.from([0, 1, 2, 0]), "chore: binary");
    const base = r.poner("README", "finco\n", "chore: base");
    const medio = r.poner("data/statement.bin", `line\naccount ${CLABE}\n`, "feat: text now");
    const v = juzgar(r, ["--desde", base]);
    assert.equal(v.status, 1);
    assert.ok(v.stderr.includes(`${medio.slice(0, 7)} data/statement.bin:2 [`), v.stderr);
  } finally { r.quitar(); }
});

test("a value in a file whose name holds a space or a non-ASCII character is read and named", () => {
  const r = repo();
  try {
    const base = r.poner("README", "finco\n", "chore: base");
    const a = r.poner("monthly notes.txt", `account ${CLABE}\n`, "feat: space");
    const b = r.poner("año.txt", `account ${CLABE}\n`, "feat: enye");
    const v = juzgar(r, ["--desde", base]);
    assert.equal(v.status, 1);
    assert.ok(v.stderr.includes(`${a.slice(0, 7)} monthly notes.txt:1 [`), v.stderr);
    assert.ok(v.stderr.includes(`${b.slice(0, 7)} año.txt:1 [`), v.stderr);
    assert.ok(!v.stderr.includes(CLABE));
  } finally { r.quitar(); }
});

test("a patch that adds up to fewer lines than git counts refuses: unread is not clean", () => {
  const r = repo();
  const shim = gitShim("diff-tree -m --first-parent -p", "exit 0");
  try {
    const base = r.poner("README", "finco\n", "chore: base");
    const medio = r.poner("a.txt", `account ${CLABE}\n`, "feat: a");
    const v = juzgar(r, ["--desde", base], { PATH: shim.PATH });
    assert.equal(v.status, 1);
    assert.ok(v.stderr.includes(`git failed reading a.txt of ${medio.slice(0, 7)}`), v.stderr);
  } finally { r.quitar(); shim.remove(); }
});

// The bug this fixes: the guard refused clean commits because it read the added lines at zero context and
// counted them at git's default one. The module is invented and shaped like finco's own: a table, then
// documented functions apart by a blank line. Rewriting both halves of the first body around the blank line
// it keeps, above a long unchanged tail, is a change git pairs one way at zero context and another by default.
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const funcion = (i, cuerpo) => [`/** Row ${i} of the board: a month number turned into its row. */`, `export function fila${i}(mes) {`, ...cuerpo, "}", ""];
const cuerpo = (i) => [
  `  const nombre = MESES[(mes + ${i}) % 12];`, "  const corto = nombre.slice(0, 3);", "  const largo = nombre.length;", "  const par = mes % 2 === 0;",
  "",
  "  const fila = { mes, nombre, corto };", "  fila.largo = largo;", "  fila.par = par;", `  return { ...fila, orden: ${i} };`,
];
const REESCRITO = [
  "  const indice = (mes + 12) % 12;", "  const nombre = MESES[indice];", "  const corto = nombre.slice(0, 3).toUpperCase();", "  const par = indice % 2 === 0;",
  "",
  "  const fila = { mes, indice, nombre, corto, par };", "  fila.largo = nombre.length;", "  fila.orden = 0;", "  return fila;",
];
const modulo = (primero) => [
  "// Month helpers for the board.", "", "export const MESES = [", ...MESES.map((m) => `  "${m}",`), "];", "",
  ...funcion(0, primero), ...Array.from({ length: 10 }, (_, i) => funcion(i + 1, cuerpo(i + 1))).flat(),
].join("\n");

test("a clean commit is not refused when git pairs its zero-context diff another way", () => {
  const r = repo();
  try {
    const base = r.poner("meses.mjs", modulo(cuerpo(0)), "feat: month helpers");
    const reescritura = r.poner("meses.mjs", modulo(REESCRITO), "refactor: compute the month index once");
    const [contadas] = r.git("diff-tree", "--numstat", "-r", "--no-commit-id", reescritura).split("\t");
    assert.equal(Number(contadas), REESCRITO.length, "git counts the whole rewritten body as added");
    const sinContexto = r.git("diff-tree", "-p", "-U0", "-r", "--no-commit-id", reescritura).split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++"));
    assert.notEqual(sinContexto.length, REESCRITO.length, "this git no longer pairs the kept blank line another way at zero context: the case is gone");
    const v = juzgar(r, ["--desde", base]);
    assert.equal(v.status, 0, v.stderr);
    assert.match(v.stdout, /1 commits checked, 0 findings/);
  } finally { r.quitar(); }
});

test("a value below unchanged lines is named at its line in the new file, also under diff.suppressBlankEmpty", () => {
  const r = repo();
  try {
    const base = r.poner("README", "finco\n\nold note\nkeep\n", "chore: base");
    const medio = r.poner("README", `finco\n\nkeep\naccount ${CLABE}\n`, "feat: a value below kept lines");
    // That setting prints a blank unchanged line as an empty one instead of a lone space.
    for (const vacia of ["false", "true"]) {
      r.git("config", "diff.suppressBlankEmpty", vacia);
      const v = juzgar(r, ["--desde", base]);
      assert.equal(v.status, 1, v.stderr);
      assert.ok(v.stderr.includes(`${medio.slice(0, 7)} README:4 [`), `suppressBlankEmpty ${vacia}: ${v.stderr}`);
    }
  } finally { r.quitar(); }
});

// The identity rule on the server (the maintainer's choice: judged on this repository's pull requests and on main).
const PUBLICA = { n: "DeepFlowCoder", c: "199417395+DeepFlowCoder@users.noreply.github.com" };
const firmado = (r, autor, committer, mensaje, archivo) => {
  writeFileSync(join(r.dir, archivo), `${mensaje}\n`);
  r.git("add", "-A");
  execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "commit", "-q", "-m", mensaje], {
    cwd: r.dir, encoding: "utf8",
    env: AMBIENTE({ GIT_AUTHOR_NAME: autor.n, GIT_AUTHOR_EMAIL: autor.c, GIT_COMMITTER_NAME: committer.n, GIT_COMMITTER_EMAIL: committer.c }),
  });
  return r.git("rev-parse", "HEAD");
};
const GITHUB = { n: "GitHub", c: "noreply@github.com" };
const PERSONAL = { n: "Otra Persona", c: "persona@example.invalid" };

test("--identidad completa refuses another author or committer, names the commit and accepts GitHub's committer", () => {
  const r = repo();
  try {
    const base = r.poner("README", "finco\n", "chore: base");
    firmado(r, PUBLICA, PUBLICA, "feat: own", "a.txt");
    firmado(r, PUBLICA, GITHUB, "chore: update branch", "b.txt");
    const limpio = juzgar(r, ["--desde", base, "--identidad", "completa"]);
    assert.equal(limpio.status, 0, limpio.stderr);
    const ajeno = firmado(r, PERSONAL, PUBLICA, "feat: other author", "c.txt");
    const v = juzgar(r, ["--desde", base, "--identidad", "completa"]);
    assert.equal(v.status, 1);
    assert.ok(v.stderr.includes(`${ajeno.slice(0, 7)} autor: `), v.stderr);
    assert.ok(!v.stderr.includes(PERSONAL.c), "the output never writes the address");
    assert.equal(juzgar(r, ["--desde", base]).status, 0, "without the flag the rule does not run (a fork's pull request)");
  } finally { r.quitar(); }
});

test("a GitHub author is refused, and --identidad committer judges only the committer", () => {
  const r = repo();
  try {
    const base = r.poner("README", "finco\n", "chore: base");
    firmado(r, PERSONAL, GITHUB, "feat: squash of an outside contribution", "a.txt");
    assert.equal(juzgar(r, ["--desde", base, "--identidad", "committer"]).status, 0);
    assert.equal(juzgar(r, ["--desde", base, "--identidad", "completa"]).status, 1);
    const propio = firmado(r, PUBLICA, PERSONAL, "feat: pushed by another committer", "b.txt");
    const v = juzgar(r, ["--desde", base, "--identidad", "committer"]);
    assert.equal(v.status, 1);
    assert.ok(v.stderr.includes(`${propio.slice(0, 7)} committer: `), v.stderr);
    firmado(r, GITHUB, GITHUB, "feat: github as author", "c.txt");
    assert.equal(juzgar(r, ["--desde", base, "--identidad", "completa"]).status, 1);
  } finally { r.quitar(); }
});

test("an unknown or missing --identidad value is a usage error, never a skipped rule", () => {
  const r = repo();
  try {
    const base = r.poner("README", "finco\n", "chore: base");
    assert.equal(juzgar(r, ["--desde", base, "--identidad", "nadie"]).status, 2);
    assert.equal(juzgar(r, ["--desde", base, "--identidad"]).status, 2);
  } finally { r.quitar(); }
});
