// Intent: notes a pull request writes on its own branch are refused on the pull request, before the squash merge drops
// their `hasta` from main's history and leaves main red with notas-commit-ajeno. With the pull request's base
// (`auditar --base`), every notes file the audit judges must take its `hasta` from the base's history; notes regenerated
// on main, with no commits of their own, pass. Invented repositories shaped like GitHub's merge checkout; no network or data.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { auditarVersiones } from "./version-disco.mjs";
import { leerCabeceraDeVersion } from "./version.mjs";

const VERSION = fileURLToPath(new URL("../version.mjs", import.meta.url));
const ENV = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
const RECIBO = "---\nreceipt: 0601\nclauses: [SPEC-app-local§versiones]\ncode_sha: 0000000\nverifier: code\nnovedad: You can now pin a card to the top of the board.\nnovedad_es: Ahora puedes fijar una tarjeta arriba del tablero.\n---\n## green\n`test => PASS`\n## note\nInvented.\n";

/** Main with its v1.0 tagged beside its notes, and helpers that commit, run the command and merge the way GitHub does. */
function historia(t) {
  const dir = mkdtempSync(join(tmpdir(), "version-notes-on-base-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const g = (...a) => execFileSync("git", a, { cwd: dir, env: ENV, encoding: "utf8" }).trim();
  const cli = (...a) => spawnSync(process.execPath, [VERSION, "--raiz", dir, ...a], { env: ENV, encoding: "utf8" });
  const confirmar = (asunto, archivos = {}) => {
    for (const [r, x] of Object.entries(archivos)) { mkdirSync(dirname(join(dir, r)), { recursive: true }); writeFileSync(join(dir, r), x); }
    g("add", "-A"); g("commit", "-q", "-m", asunto); return g("rev-parse", "HEAD");
  };
  /** The draft written by the command, as the README says to write it: never by hand. */
  const escribirNotas = (version, fecha) => {
    const w = cli("notas", version, "--fecha", fecha, "--escribir");
    assert.equal(w.status, 0, w.stderr);
    return confirmar(`docs(release): ${version}`);
  };
  /** GitHub's `pull_request` checkout: a merge commit whose first parent is the base. */
  const mergeCheckout = (base, rama) => { g("checkout", "-q", "--detach", base); g("merge", "-q", "--no-ff", "--no-edit", rama); };
  const squash = (rama, asunto) => { g("checkout", "-q", "main"); g("merge", "-q", "--squash", rama); g("commit", "-q", "-m", asunto); return g("rev-parse", "HEAD"); };
  const hasta = (version) => leerCabeceraDeVersion(readFileSync(join(dir, "releases", `${version}.md`), "utf8")).hasta;
  g("init", "-q", "-b", "main");
  confirmar("chore: base", { "base.txt": "base\n" });
  escribirNotas("v1.0", "2026-12-01");
  g("tag", "-a", "v1.0", "-m", "v1.0");
  return { dir, g, cli, confirmar, escribirNotas, mergeCheckout, squash, hasta };
}

/** A pull request that adds a feat with its receipt and then regenerates the draft on its own branch. */
function pullRequestQueEscribeLasNotas(t) {
  const r = historia(t);
  const base = r.g("rev-parse", "HEAD");
  r.g("checkout", "-q", "-b", "pr");
  const feat = r.confirmar("feat(board): pin a card", { "receipts/0601-pin.md": RECIBO, "pin.txt": "pin\n" });
  r.escribirNotas("v1.1", "2026-12-20");
  r.mergeCheckout(base, "pr");
  return { ...r, base, feat };
}

test("notes written on a pull request's branch pass without a base, are refused with it, and are what turns main red after the squash", (t) => {
  const r = pullRequestQueEscribeLasNotas(t);
  assert.equal(r.hasta("v1.1"), r.feat, "the command takes the branch's head as hasta");
  assert.deepEqual([auditarVersiones(r.dir).ok, auditarVersiones(r.dir).motivos], [true, []], "without a base hasta is in HEAD's history, as it was on the pull request");
  const a = auditarVersiones(r.dir, undefined, { base: r.base });
  assert.deepEqual([a.ok, a.motivos, a.total], [false, ["notes-hasta-not-on-base:v1.1"], 2], "v1.0, whose hasta is on the base, is not named");
  r.squash("pr", "feat(board): pin a card (#2)");
  assert.deepEqual(auditarVersiones(r.dir).motivos, ["notas-commit-ajeno"], "the squash leaves the branch commit out of main's history");
});

test("notes regenerated on main, with no commits of their own, pass with the base even after main moves on", (t) => {
  const r = historia(t);
  r.g("checkout", "-q", "-b", "pr");
  r.confirmar("feat(board): pin a card", { "receipts/0601-pin.md": RECIBO, "pin.txt": "pin\n" });
  const enMain = r.squash("pr", "feat(board): pin a card (#2)");
  r.g("checkout", "-q", "-b", "notas");
  r.escribirNotas("v1.1", "2026-12-20");
  r.g("checkout", "-q", "main");
  const base = r.confirmar("docs: a later merge", { "docs.txt": "later\n" });
  r.mergeCheckout(base, "notas");
  assert.equal(r.hasta("v1.1"), enMain);
  const a = auditarVersiones(r.dir, undefined, { base });
  assert.deepEqual([a.ok, a.motivos, a.total], [true, [], 2]);
  assert.deepEqual(auditarVersiones(r.dir, "v1.1", { base }).motivos, [], "asking for the version itself passes too");
});

test("the command names the version and says to regenerate the notes on main", (t) => {
  const r = pullRequestQueEscribeLasNotas(t);
  const rojo = r.cli("auditar", "--base", r.base);
  assert.equal(rojo.status, 1, rojo.stderr);
  assert.match(rojo.stderr, /^ {2}notes-hasta-not-on-base:v1\.1$/m);
  assert.match(rojo.stderr, /leave them out of this pull request and regenerate the notes on main, in a change that carries only the notes/);
  assert.doesNotMatch(rojo.stderr, /declare it after merge/, "the advice for a declared line is not printed for notes");
  assert.equal(r.cli("auditar").status, 0);
});
