// Intención (pedido del capitán: hacer público finco y que su suite pase allí): las notas de versión que
// una copia pública hereda citan commits de antes de su historia; en la copia se avisan, en el repo
// privado un commit ausente sigue siendo rojo.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NOMBRE_INICIO } from "./registro-recibos.mjs";
import { auditarVersiones, prepararNotas, proximaVersion } from "./version-disco.mjs";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const ENV = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@ejemplo.org", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@ejemplo.org" };

const INICIO = NOMBRE_INICIO;

function repoConNotas({ copia, notas = ["v1.0.md"], etiqueta = null }) {
  const dir = mkdtempSync(join(tmpdir(), "version-copia-"));
  const g = (...a) => execFileSync("git", a, { cwd: dir, env: ENV, stdio: "ignore" });
  g("init", "-q", "-b", "main");
  mkdirSync(join(dir, "releases"));
  for (const n of notas) copyFileSync(join(RAIZ, "releases", n), join(dir, "releases", n));
  if (copia) {
    mkdirSync(join(dir, "receipts", "registro"), { recursive: true });
    writeFileSync(join(dir, "receipts", "registro", INICIO), "0482\n");
  }
  g("add", "-A");
  g("commit", "-q", "-m", "inicio");
  if (etiqueta) g("tag", "-a", etiqueta, "-m", etiqueta);
  return dir;
}

test("una copia con INICIO avisa de la nota que cita un commit anterior a ella y no se pone en rojo", () => {
  const dir = repoConNotas({ copia: true });
  try {
    const r = auditarVersiones(dir);
    assert.equal(r.ok, true, r.motivos.join());
    assert.deepEqual(r.avisos, ["nota-de-antes-de-la-copia"]);
    assert.equal(r.total, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("sin INICIO la misma nota con un commit ausente sigue siendo rojo", () => {
  const dir = repoConNotas({ copia: false });
  try {
    const r = auditarVersiones(dir);
    assert.equal(r.ok, false);
    assert.deepEqual(r.motivos, ["git-historia-no-consultable"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("una nota heredada pedida por su versión, o con una etiqueta de ese nombre, sigue en rojo en la copia", () => {
  const pedida = repoConNotas({ copia: true });
  const etiquetada = repoConNotas({ copia: true, etiqueta: "v1.0" });
  try {
    const a = auditarVersiones(pedida, "v1.0");
    assert.equal(a.ok, false);
    assert.deepEqual(a.motivos, ["git-historia-no-consultable"]);
    const b = auditarVersiones(etiquetada);
    assert.equal(b.ok, false);
    assert.deepEqual(b.avisos, []);
  } finally { for (const d of [pedida, etiquetada]) rmSync(d, { recursive: true, force: true }); }
});

test("una nota que la copia escribió después, con un commit ausente, sigue en rojo y no sube el piso", () => {
  const dir = repoConNotas({ copia: true });
  try {
    const g = (...a) => execFileSync("git", a, { cwd: dir, env: ENV, stdio: "ignore" });
    const texto = readFileSync(join(RAIZ, "releases", "v1.3.md"), "utf8");
    writeFileSync(join(dir, "releases", "v1.3.md"), texto);
    g("add", "-A");
    g("commit", "-q", "-m", "nota propia");
    const r = auditarVersiones(dir);
    assert.equal(r.ok, false);
    assert.deepEqual(r.avisos, ["nota-de-antes-de-la-copia"]);
    assert.deepEqual(r.motivos, ["git-historia-no-consultable"]);
    assert.equal(proximaVersion(dir), "v1.1");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("en una copia la nota heredada más alta es el piso: la versión siguiente sale de ahí y sus notas parten de ella", () => {
  const dir = repoConNotas({ copia: true, notas: ["v1.0.md", "v1.3.md"] });
  try {
    assert.equal(proximaVersion(dir), "v1.4");
    const notas = prepararNotas(dir, { version: "v1.4", fecha: "2026-12-09" });
    assert.match(notas, /^desde: v1\.3$/m);
    assert.throws(() => prepararNotas(dir, { version: "v1.6", fecha: "2026-12-09" }), /version-fuera-de-secuencia/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Intent (bug fix): a working folder that keeps the private origin's commits and tags beside the public
// copy (fetched from the origin's remote) audits its inherited notes the same as a clean clone.
function copyHoldingTheOrigin({ tags }) {
  const origin = mkdtempSync(join(tmpdir(), "version-origin-"));
  // Both dates affect the commit ID copied into the note; the wall clock can make it resemble a card number.
  const date = "2000-01-01T00:00:00Z";
  const env = { ...ENV, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  const go = (...a) => execFileSync("git", a, { cwd: origin, env, encoding: "utf8" });
  go("init", "-q", "-b", "main");
  writeFileSync(join(origin, "history.txt"), "origin\n");
  go("add", "-A");
  go("commit", "-q", "-m", "origin");
  go("tag", "-a", "v1.0", "-m", "v1.0");
  const originHead = go("rev-parse", "HEAD").trim();
  const dir = mkdtempSync(join(tmpdir(), "version-copia-"));
  const g = (...a) => execFileSync("git", a, { cwd: dir, env: ENV, stdio: "ignore" });
  g("init", "-q", "-b", "main");
  mkdirSync(join(dir, "releases"));
  const note = readFileSync(join(RAIZ, "releases", "v1.0.md"), "utf8").replace(/^hasta: [a-f0-9]{40}$/m, `hasta: ${originHead}`);
  writeFileSync(join(dir, "releases", "v1.0.md"), note);
  mkdirSync(join(dir, "receipts", "registro"), { recursive: true });
  writeFileSync(join(dir, "receipts", "registro", INICIO), "0482\n");
  g("add", "-A");
  g("commit", "-q", "-m", "inicio");
  g("fetch", "-q", tags ? "--tags" : "--no-tags", origin, "+refs/heads/main:refs/remotes/upstream/main");
  return { dir, origin };
}

test("a copy that also holds the origin's commit of an inherited note still flags it as inherited", () => {
  const { dir, origin } = copyHoldingTheOrigin({ tags: false });
  try {
    const r = auditarVersiones(dir);
    assert.equal(r.ok, true, r.motivos.join());
    assert.deepEqual(r.avisos, ["nota-de-antes-de-la-copia"]);
    assert.equal(proximaVersion(dir), "v1.1");
  } finally { for (const d of [dir, origin]) rmSync(d, { recursive: true, force: true }); }
});

test("an origin tag outside the copy's history does not take away a note's inheritance", () => {
  const { dir, origin } = copyHoldingTheOrigin({ tags: true });
  try {
    const r = auditarVersiones(dir);
    assert.equal(r.ok, true, r.motivos.join());
    assert.deepEqual(r.avisos, ["nota-de-antes-de-la-copia"]);
  } finally { for (const d of [dir, origin]) rmSync(d, { recursive: true, force: true }); }
});

test("fuera de una copia, sin etiquetas, la versión siguiente sigue siendo v1.0", () => {
  const dir = repoConNotas({ copia: false, notas: ["v1.0.md", "v1.3.md"] });
  try { assert.equal(proximaVersion(dir), "v1.0"); } finally { rmSync(dir, { recursive: true, force: true }); }
});
