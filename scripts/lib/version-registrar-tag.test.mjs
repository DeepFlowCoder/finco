// Intent: the phone accepts a copy of the code that runs an approved tag. The explicit act records ONLY an
// annotated tag at HEAD with a clean tree, installs no code and leaves the judge untouched.
// Runs against temporary git repositories with invented data; the real judge runs only in the checkout's copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { registrarVersionDeCodigo } from "./version-registrar-tag.mjs";
import { leerEstadoVersion } from "./version-registro.mjs";

const RAIZ_DEL_REPO = join(dirname(fileURLToPath(import.meta.url)), "../..");

// `exigirAppCerrada` pregunta por el puerto de la app con `lsof`: aquí nada escucha.
const BIN_FALSO = mkdtempSync(join(tmpdir(), "registrar-bin-"));
writeFileSync(join(BIN_FALSO, "lsof"), "#!/bin/sh\nexit 1\n");
chmodSync(join(BIN_FALSO, "lsof"), 0o755);
process.env.PATH = `${BIN_FALSO}:${process.env.PATH}`;
after(() => rmSync(BIN_FALSO, { recursive: true, force: true }));

// Git reads no personal configuration here: no global identity, no signing, no system config.
const ENTORNO = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" };
const git = (dir, ...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: ENTORNO, stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Un repositorio con dos confirmaciones y la etiqueta anotada v1.4 en la primera. */
function repo(t) {
  const raiz = realpathSync(mkdtempSync(join(tmpdir(), "registrar-repo-")));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  git(raiz, "init", "-q");
  writeFileSync(join(raiz, ".gitignore"), "data/\n");
  writeFileSync(join(raiz, "codigo.txt"), "uno\n");
  git(raiz, "add", ".gitignore", "codigo.txt");
  git(raiz, "commit", "-q", "-m", "primera");
  git(raiz, "tag", "-a", "v1.4", "-m", "versión sintética");
  writeFileSync(join(raiz, "codigo.txt"), "dos\n");
  git(raiz, "commit", "-q", "-am", "segunda");
  git(raiz, "checkout", "-q", "--detach", "v1.4");
  return raiz;
}
const sinJuez = () => {};

test("registra la etiqueta anotada en HEAD con el árbol limpio, y el juez ve el registro escrito", (t) => {
  const raiz = repo(t);
  let visto = null;
  const r = registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: (datos) => { visto = leerEstadoVersion(datos); } });
  assert.equal(r.actual.version, "v1.4");
  assert.equal(r.actual.commit, git(raiz, "rev-parse", "HEAD"));
  assert.equal(visto.fase, "instalada");
  assert.equal(visto.actual.commit, r.actual.commit);
});

test("niega una etiqueta ligera, un árbol con cambios y un HEAD fuera de la etiqueta, sin escribir registro", (t) => {
  const raiz = repo(t);
  git(raiz, "tag", "v1.5");
  git(raiz, "checkout", "-q", "--detach", "v1.5");
  assert.throws(() => registrarVersionDeCodigo({ raiz, version: "v1.5", juzgar: sinJuez }), { codigo: "version-tag-no-anotado" });
  git(raiz, "checkout", "-q", "--detach", "v1.4");
  writeFileSync(join(raiz, "codigo.txt"), "sin guardar\n");
  assert.throws(() => registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: sinJuez }), { codigo: "version-arbol-sucio" });
  git(raiz, "checkout", "-q", "--", "codigo.txt");
  writeFileSync(join(raiz, "codigo.txt"), "dos\n");
  git(raiz, "commit", "-q", "-am", "tercera");
  assert.throws(() => registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: sinJuez }), { codigo: "version-checkout-difiere" });
  assert.equal(existsSync(join(raiz, "data", "version-instalada.json")), false);
});

test("a pending install or go-back record is never overwritten from here", (t) => {
  const raiz = repo(t);
  mkdirSync(join(raiz, "data"), { recursive: true });
  const previo = { formato: 1, fase: "instalando", actual: { version: "v1.3", commit: "a".repeat(40) }, anterior: { version: "v1.2", commit: "b".repeat(40), punto: "p" }, servicios: [], instalada_en: "2026-12-01T00:00:00.000Z" };
  writeFileSync(join(raiz, "data", "version-instalada.json"), JSON.stringify(previo));
  assert.throws(() => registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: sinJuez }), { codigo: "version-recuperacion-pendiente" });
  assert.deepEqual(JSON.parse(readFileSync(join(raiz, "data", "version-instalada.json"), "utf8")), previo);
});

test("a finished record from the git-era installer is accepted, and its restore point is kept", (t) => {
  const raiz = repo(t);
  mkdirSync(join(raiz, "data"), { recursive: true });
  const previo = { formato: 1, fase: "instalada", actual: { version: "v1.3", commit: "a".repeat(40) }, anterior: { version: "v1.2", commit: "b".repeat(40), punto: "p" }, servicios: [], instalada_en: "2026-12-01T00:00:00.000Z" };
  writeFileSync(join(raiz, "data", "version-instalada.json"), JSON.stringify(previo));
  const r = registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: sinJuez });
  assert.equal(r.actual.version, "v1.4");
  assert.deepEqual(r.anterior, previo.anterior);
  assert.deepEqual(leerEstadoVersion(join(raiz, "data")).anterior, previo.anterior);
});

test("if the judge refuses a written record, the previous finished record comes back unchanged", (t) => {
  const raiz = repo(t);
  mkdirSync(join(raiz, "data"), { recursive: true });
  const previo = { formato: 1, fase: "instalada", actual: { version: "v1.3", commit: "a".repeat(40) }, anterior: null, servicios: [], instalada_en: "2026-12-01T00:00:00.000Z" };
  writeFileSync(join(raiz, "data", "version-instalada.json"), JSON.stringify(previo));
  assert.throws(() => registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: () => { throw Object.assign(new Error("x"), { motivo: "hogar-version-difiere" }); } }), { motivo: "hogar-version-difiere" });
  assert.deepEqual(JSON.parse(readFileSync(join(raiz, "data", "version-instalada.json"), "utf8")), previo);
});

test("the data folder it creates is private (0700)", (t) => {
  const raiz = repo(t);
  registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: sinJuez });
  assert.equal(statSync(join(raiz, "data")).mode & 0o777, 0o700);
});

test("a judge refusal with no earlier record leaves no record behind", (t) => {
  const raiz = repo(t);
  assert.throws(() => registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: () => { throw Object.assign(new Error("x"), { motivo: "hogar-version-difiere" }); } }), { motivo: "hogar-version-difiere" });
  assert.equal(existsSync(join(raiz, "data", "version-instalada.json")), false);
});

test("the act run from a copy outside the checkout records that checkout, with the checkout's own phone gate", (t) => {
  const raiz = repo(t);
  mkdirSync(join(raiz, "scripts/lib"), { recursive: true });
  // The checkout's own gate, committed with the tag so the tree stays clean. It accepts only a record that names v1.4.
  mkdirSync(join(raiz, "scripts/lib"), { recursive: true });
  writeFileSync(join(raiz, "scripts/lib/hogar-receptor.mjs"), 'import { readFileSync } from "node:fs";\n'
    + 'export function exigirVersionHogar(datos) { const e = JSON.parse(readFileSync(datos + "/version-instalada.json", "utf8")); if (e.actual.version !== "v1.4") throw new Error("juez"); }\n');
  git(raiz, "add", "scripts/lib/hogar-receptor.mjs");
  git(raiz, "commit", "-q", "-m", "gate");
  git(raiz, "tag", "-d", "v1.4");
  git(raiz, "tag", "-a", "v1.4", "-m", "versión sintética");
  const copia = realpathSync(mkdtempSync(join(tmpdir(), "registrar-copia-")));
  t.after(() => rmSync(copia, { recursive: true, force: true }));
  mkdirSync(join(copia, "scripts"));
  const scripts = join(RAIZ_DEL_REPO, "scripts");
  cpSync(join(scripts, "lib"), join(copia, "scripts/lib"), { recursive: true });
  cpSync(join(scripts, "version-registrar.mjs"), join(copia, "scripts/version-registrar.mjs"));
  const r = spawnSync(process.execPath, [join(copia, "scripts/version-registrar.mjs"), "v1.4"], { cwd: raiz, encoding: "utf8", env: { ...process.env, PATH: `${BIN_FALSO}:${process.env.PATH}` } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Registrada v1\.4 en [0-9a-f]{7}\.$/m);
  assert.equal(leerEstadoVersion(join(raiz, "data")).actual.version, "v1.4");
});

const ID = "0befabb7-1111-4222-8333-444455556666";

test("in a migrated household the record goes where the phone gate reads it: the installation's data folder", (t) => {
  const raiz = repo(t);
  // The household unit's folders and its marker are git-ignored, so the tag stays on a clean tree.
  writeFileSync(join(raiz, ".gitignore"), "data/\nhogares/\nhogar-actual\n");
  for (const carpeta of ["data", "config", "output"]) mkdirSync(join(raiz, `hogares/${ID}`, carpeta), { recursive: true });
  writeFileSync(join(raiz, "hogar-actual"), `${ID}\n`);
  git(raiz, "add", ".gitignore");
  git(raiz, "commit", "-q", "-m", "ignore household");
  git(raiz, "tag", "-d", "v1.4");
  git(raiz, "tag", "-a", "v1.4", "-m", "versión sintética");
  registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: sinJuez });
  assert.equal(leerEstadoVersion(join(raiz, "data")).actual.version, "v1.4");
  assert.equal(existsSync(join(raiz, `hogares/${ID}/data/version-instalada.json`)), false);
});

test("the act refuses when the checkout's own gate refuses, and leaves no record", (t) => {
  const raiz = repo(t);
  mkdirSync(join(raiz, "scripts/lib"), { recursive: true });
  writeFileSync(join(raiz, "scripts/lib/hogar-receptor.mjs"), 'export function exigirVersionHogar() { throw new Error("niega"); }\n');
  git(raiz, "add", "scripts/lib/hogar-receptor.mjs");
  git(raiz, "commit", "-q", "-m", "gate that refuses");
  git(raiz, "tag", "-d", "v1.4");
  git(raiz, "tag", "-a", "v1.4", "-m", "versión sintética");
  const r = spawnSync(process.execPath, [join(RAIZ_DEL_REPO, "scripts/version-registrar.mjs"), "v1.4"], { cwd: raiz, encoding: "utf8", env: { ...process.env, PATH: `${BIN_FALSO}:${process.env.PATH}` } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /version-juez-rechaza/);
  assert.equal(existsSync(join(raiz, "data/version-instalada.json")), false);
});
