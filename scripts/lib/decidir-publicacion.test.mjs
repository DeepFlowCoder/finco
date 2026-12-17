// Intent: FINC-49: «refuse to build unless the commit is on main, its main suite run is green and the notes pass the
// audit; nobody pushes a tag by hand». Real git on an invented repository; only the suite and the audit (which live
// on GitHub and in version.mjs) are injected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditarVersiones, prepararNotas } from "./version-disco.mjs";
import { decidirPublicacion, auditarEn } from "../../ops/dev/publicacion/decidir.mjs";

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "decidir-"));
  const g = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  g("init", "-q", "-b", "main");
  const commit = (archivos, msg) => {
    for (const [f, t] of Object.entries(archivos)) { mkdirSync(join(dir, f, ".."), { recursive: true }); writeFileSync(join(dir, f), t); g("add", f); }
    g("commit", "-q", "-m", msg);
    return g("rev-parse", "HEAD").trim();
  };
  return { dir, g, commit };
}
const io = (r, extra = {}) => ({ git: (...a) => r.g(...a), rama: "main", verde: () => true, auditar: () => true, ...extra });
const motivo = (fn) => { try { fn(); } catch (e) { return e.motivo; } return null; };

test("a main commit with new notes, a green suite and a clean audit may go out", () => {
  const r = repo();
  r.commit({ "a.txt": "1" }, "chore: base");
  const sha = r.commit({ "releases/v1.9.md": "# v1.9\n" }, "docs(releases): add v1.9");
  assert.deepEqual(decidirPublicacion({ sha, io: io(r) }), { publicar: true, version: "v1.9", sha });
  rmSync(r.dir, { recursive: true });
});

test("a push to main without new notes publishes nothing", () => {
  const r = repo();
  r.commit({ "releases/v1.8.md": "# v1.8\n" }, "docs: v1.8");
  const sha = r.commit({ "a.txt": "2" }, "fix: algo");
  assert.deepEqual(decidirPublicacion({ sha, io: io(r) }), { publicar: false, motivo: "sin-notas-nuevas" });
  rmSync(r.dir, { recursive: true });
});

const negadas = {
  "a commit that is not on main": [(r) => { r.commit({ "a.txt": "1" }, "base"); r.g("checkout", "-q", "-b", "otra"); return r.commit({ "releases/v1.9.md": "x" }, "notas"); }, (r) => io(r), "commit-fuera-de-main"],
  "a main suite that is not green": [(r) => { r.commit({ "a.txt": "1" }, "base"); return r.commit({ "releases/v1.9.md": "x" }, "notas"); }, (r) => io(r, { verde: () => false }), "suite-de-main-no-verde"],
  "notes that fail the audit": [(r) => { r.commit({ "a.txt": "1" }, "base"); return r.commit({ "releases/v1.9.md": "x" }, "notas"); }, (r) => io(r, { auditar: () => false }), "notas-no-pasan-la-auditoria"],
  "a tag of that version on another commit, pushed by hand": [(r) => { r.commit({ "a.txt": "1" }, "base"); r.g("tag", "-a", "v1.9", "-m", "v1.9"); return r.commit({ "releases/v1.9.md": "x" }, "notas"); }, (r) => io(r), "etiqueta-ya-existe"],
  "two versions of notes in one commit": [(r) => { r.commit({ "a.txt": "1" }, "base"); return r.commit({ "releases/v1.9.md": "x", "releases/v1.10.md": "y" }, "notas"); }, (r) => io(r), "varias-notas-en-un-commit"],
};
for (const [nombre, [arma, ioDe, esperado]] of Object.entries(negadas)) {
  test(`refuses ${nombre}`, () => {
    const r = repo();
    const sha = arma(r);
    assert.equal(motivo(() => decidirPublicacion({ sha, io: ioDe(r) })), esperado);
    rmSync(r.dir, { recursive: true });
  });
}

test("repeating a version by hand finds the main commit that added its notes", () => {
  const r = repo();
  r.commit({ "a.txt": "1" }, "base");
  const sha = r.commit({ "releases/v1.9.md": "x" }, "notas");
  r.commit({ "a.txt": "2" }, "fix: x");
  assert.equal(decidirPublicacion({ sha: "0".repeat(40), version: "v1.9", io: io(r) }).sha, sha);
  assert.equal(motivo(() => decidirPublicacion({ sha: "0".repeat(40), version: "v7.7", io: io(r) })), "notas-no-estan-en-main");
  rmSync(r.dir, { recursive: true });
});

test("a tag on the notes commit (a half-finished run) does not stop finishing the publication", () => {
  const r = repo();
  r.commit({ "a.txt": "1" }, "base");
  const sha = r.commit({ "releases/v1.9.md": "x" }, "notas");
  r.g("tag", "-a", "v1.9", "-m", "v1.9");
  r.commit({ "a.txt": "2" }, "fix: después de las notas");
  assert.deepEqual(decidirPublicacion({ sha: "0".repeat(40), version: "v1.9", io: io(r) }), { publicar: true, version: "v1.9", sha });
  rmSync(r.dir, { recursive: true });
});

test("the audit runs at the notes commit, not at main's tip (a repeat after other merges)", () => {
  const r = repo();
  r.commit({ "a.txt": "1" }, "base");
  const sha = r.commit({ "releases/v1.9.md": "x" }, "notas");
  r.commit({ "a.txt": "2" }, "fix: después de las notas");
  let visto = null;
  decidirPublicacion({ sha: "0".repeat(40), version: "v1.9", io: io(r, { auditar: (v, en) => { visto = [v, en]; return true; } }) });
  assert.deepEqual(visto, ["v1.9", sha]);
  rmSync(r.dir, { recursive: true });
});

test("a sha that is not a full commit is refused", () => {
  assert.equal(motivo(() => decidirPublicacion({ sha: "abc", io: { git: () => "" } })), "sha-invalido");
});

test("auditarEn audits at the notes commit: a receipt merged later does not turn the notes stale", () => {
  const r = repo();
  r.commit({ "base.txt": "1" }, "chore: base");
  r.g("tag", "-a", "v1.8", "-m", "v1.8");
  const recibo = (n, sha) => `---\nreceipt: ${n}\nclauses: [SPEC-app-local§versiones]\ncode_sha: ${sha}\nverifier: code\nnovedad: You can now pin a card.\nnovedad_es: Ahora puedes fijar una tarjeta.\n---\n## green\n\`t => PASS\`\n## note\nSynthetic.\n`;
  const feat = r.commit({ "f.txt": "1" }, "feat(b): pin cards (#2)");
  r.commit({ "receipts/0601-fijar.md": recibo("0601", feat.slice(0, 7)) }, "docs(receipts): receipt");
  const dir = r.dir;
  const notas = prepararNotas(dir, { version: "v1.9", fecha: "2026-12-20" });
  const sha = r.commit({ "releases/v1.9.md": notas }, "docs(releases): v1.9");
  r.commit({ "receipts/0602-otro.md": recibo("0602", sha.slice(0, 7)) }, "docs(receipts): a later receipt");
  const auditor = (arbol, v) => auditarVersiones(arbol, v).ok;
  assert.equal(auditor(dir, "v1.9"), false, "at main's tip the notes are stale");
  assert.equal(auditarEn({ git: (...a) => r.g(...a), sha, version: "v1.9", auditor }), true);
  assert.deepEqual(r.g("worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).length, 1, "the checkout is removed");
  rmSync(dir, { recursive: true });
});
