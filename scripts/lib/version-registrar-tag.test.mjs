// Intención: «El acceso del teléfono acepta una copia del código que corre una versión aprobada por etiqueta:
// el acto explícito registra SÓLO una etiqueta anotada en HEAD con el árbol limpio, sin instalar código ni
// tocar el juez» (decisión de FINC-80: conservar el teléfono con un acto que registre la etiqueta verificada).
// Corre contra repositorios git temporales, con datos inventados; el juez real sólo corre en la copia del código.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registrarVersionDeCodigo } from "./version-registrar-tag.mjs";
import { leerEstadoVersion } from "./version-registro.mjs";

// `exigirAppCerrada` pregunta por el puerto de la app con `lsof`: aquí nada escucha.
const BIN_FALSO = mkdtempSync(join(tmpdir(), "registrar-bin-"));
writeFileSync(join(BIN_FALSO, "lsof"), "#!/bin/sh\nexit 1\n");
chmodSync(join(BIN_FALSO, "lsof"), 0o755);
process.env.PATH = `${BIN_FALSO}:${process.env.PATH}`;
after(() => rmSync(BIN_FALSO, { recursive: true, force: true }));

const ENTORNO = { ...process.env, GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" };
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

test("un registro de un paquete instalado o a medias no se pisa desde aquí", (t) => {
  const raiz = repo(t);
  mkdirSync(join(raiz, "data"), { recursive: true });
  const previo = { formato: 1, fase: "instalada", actual: { version: "v1.3", commit: "a".repeat(40) }, anterior: { version: "v1.2", commit: "b".repeat(40), punto: "p" }, servicios: [], instalada_en: "2026-12-01T00:00:00.000Z" };
  writeFileSync(join(raiz, "data", "version-instalada.json"), JSON.stringify(previo));
  assert.throws(() => registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: sinJuez }), { codigo: "version-recuperacion-pendiente" });
  assert.deepEqual(JSON.parse(readFileSync(join(raiz, "data", "version-instalada.json"), "utf8")), previo);
});

test("si el juez niega el registro escrito, y no había ninguno antes, no queda registro", (t) => {
  const raiz = repo(t);
  assert.throws(() => registrarVersionDeCodigo({ raiz, version: "v1.4", juzgar: () => { throw Object.assign(new Error("x"), { motivo: "hogar-version-difiere" }); } }), { motivo: "hogar-version-difiere" });
  assert.equal(existsSync(join(raiz, "data", "version-instalada.json")), false);
});
