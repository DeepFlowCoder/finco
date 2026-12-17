// Intent: FINC-49: «negarse a construir salvo que el commit esté en main, su suite de main esté verde y las notas pasen
// la auditoría; nadie empuja una etiqueta a mano». Git real sobre un repositorio inventado; sólo la suite y la auditoría
// (que viven en GitHub y en version.mjs) se inyectan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decidirPublicacion } from "../../ops/dev/publicacion/decidir.mjs";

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

test("un commit de main con notas nuevas, suite verde y auditoría limpia puede salir", () => {
  const r = repo();
  r.commit({ "a.txt": "1" }, "chore: base");
  const sha = r.commit({ "releases/v1.9.md": "# v1.9\n" }, "docs(releases): add v1.9");
  assert.deepEqual(decidirPublicacion({ sha, io: io(r) }), { publicar: true, version: "v1.9", sha });
  rmSync(r.dir, { recursive: true });
});

test("un push a main sin notas nuevas no publica nada", () => {
  const r = repo();
  r.commit({ "releases/v1.8.md": "# v1.8\n" }, "docs: v1.8");
  const sha = r.commit({ "a.txt": "2" }, "fix: algo");
  assert.deepEqual(decidirPublicacion({ sha, io: io(r) }), { publicar: false, motivo: "sin-notas-nuevas" });
  rmSync(r.dir, { recursive: true });
});

const negadas = {
  "un commit que no está en main": [(r) => { r.commit({ "a.txt": "1" }, "base"); r.g("checkout", "-q", "-b", "otra"); return r.commit({ "releases/v1.9.md": "x" }, "notas"); }, (r) => io(r), "commit-fuera-de-main"],
  "una suite de main que no está verde": [(r) => { r.commit({ "a.txt": "1" }, "base"); return r.commit({ "releases/v1.9.md": "x" }, "notas"); }, (r) => io(r, { verde: () => false }), "suite-de-main-no-verde"],
  "notas que no pasan la auditoría": [(r) => { r.commit({ "a.txt": "1" }, "base"); return r.commit({ "releases/v1.9.md": "x" }, "notas"); }, (r) => io(r, { auditar: () => false }), "notas-no-pasan-la-auditoria"],
  "una etiqueta que ya existe, empujada a mano": [(r) => { r.commit({ "a.txt": "1" }, "base"); const s = r.commit({ "releases/v1.9.md": "x" }, "notas"); r.g("tag", "-a", "v1.9", "-m", "v1.9"); return s; }, (r) => io(r), "etiqueta-ya-existe"],
  "dos versiones de notas en un commit": [(r) => { r.commit({ "a.txt": "1" }, "base"); return r.commit({ "releases/v1.9.md": "x", "releases/v1.10.md": "y" }, "notas"); }, (r) => io(r), "varias-notas-en-un-commit"],
};
for (const [nombre, [arma, ioDe, esperado]] of Object.entries(negadas)) {
  test(`se niega ante ${nombre}`, () => {
    const r = repo();
    const sha = arma(r);
    assert.equal(motivo(() => decidirPublicacion({ sha, io: ioDe(r) })), esperado);
    rmSync(r.dir, { recursive: true });
  });
}

test("al repetir a mano una versión se busca el commit de main que añadió sus notas", () => {
  const r = repo();
  r.commit({ "a.txt": "1" }, "base");
  const sha = r.commit({ "releases/v1.9.md": "x" }, "notas");
  r.commit({ "a.txt": "2" }, "fix: x");
  assert.equal(decidirPublicacion({ sha: "0".repeat(40), version: "v1.9", io: io(r) }).sha, sha);
  assert.equal(motivo(() => decidirPublicacion({ sha: "0".repeat(40), version: "v7.7", io: io(r) })), "notas-no-estan-en-main");
  rmSync(r.dir, { recursive: true });
});

test("un sha que no es un commit completo se niega", () => {
  assert.equal(motivo(() => decidirPublicacion({ sha: "abc", io: { git: () => "" } })), "sha-invalido");
});
