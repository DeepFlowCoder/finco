// Intención (pedido del capitán al hacer público finco sin su data): lo que sale hacia el repo
// público pasa por el reconocedor del gate y la lista privada de marcadores —archivos y mensajes
// de commit— y sólo sale firmado por la cuenta que publica. «Un commit con un marcador plantado en
// el mensaje no sale del pre-push.» Los marcadores y la CLABE de abajo son inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { destinoDelEmpuje, IDENTIDAD_PUBLICA, juzgarSalida, lineasAnadidas, sinEntrecomillar } from "./pre-push.mjs";
import { leerMarcadores } from "./marcadores.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLICA = { nombre: IDENTIDAD_PUBLICA.nombre, correo: IDENTIDAD_PUBLICA.correo };
// Armada al correr: el reconocedor del hook de commit juzga también este archivo.
const CLABE = ["0123", "4567", "8901", "2345", "67"].join("");
const marcas = leerMarcadores("zorbulon\n~quux@ejemplo\n");

const commit = (extra = {}) => ({ sha: "abcdef0123456789", mensaje: "fix: algo\n", autor: PUBLICA, committer: PUBLICA, archivos: [], ...extra });

test("destinoDelEmpuje: sólo un repo finco cuenta; el de la cuenta que publica es el propio", () => {
  assert.deepEqual(destinoDelEmpuje("https://github.com/DeepFlowCoder/finco.git"), { dueno: "DeepFlowCoder", propio: true, url: "https://github.com/DeepFlowCoder/finco.git" });
  assert.deepEqual(destinoDelEmpuje("git@github.com:deepflowcoder/finco"), { dueno: "deepflowcoder", propio: true, url: "git@github.com:deepflowcoder/finco" });
  assert.deepEqual(destinoDelEmpuje("https://github.com/otra-persona/finco.git"), { dueno: "otra-persona", propio: false, url: "https://github.com/otra-persona/finco.git" });
  assert.equal(destinoDelEmpuje("https://github.com/DeepFlowCoder/finanzas-control.git"), null);
  assert.equal(destinoDelEmpuje("https://github.com/DeepFlowCoder/finco-otro.git"), null);
  // This project's local gate has an opaque path: the clone's origin decides, and the public root is read there.
  assert.deepEqual(destinoDelEmpuje("/Users/x/.compuerta/0ff5ae159fd0.git", "https://github.com/DeepFlowCoder/finco.git"), { dueno: "DeepFlowCoder", propio: true, url: "https://github.com/DeepFlowCoder/finco.git" });
  assert.equal(destinoDelEmpuje("/Users/x/.compuerta/0ff5ae159fd0.git", "https://github.com/DeepFlowCoder/finanzas-control.git"), null);
});

test("lineasAnadidas: da archivo y número de línea del archivo nuevo, y salta borrados", () => {
  const parche = [
    "diff --git a/uno.txt b/uno.txt", "--- a/uno.txt", "+++ b/uno.txt",
    "@@ -3,0 +4,2 @@", "+primera", "+segunda",
    "@@ -9 +11 @@", "-vieja", "+nueva",
    "diff --git a/dos.txt b/dos.txt", "--- a/dos.txt", "+++ /dev/null", "@@ -1 +0,0 @@", "-adiós",
  ].join("\n");
  assert.deepEqual(lineasAnadidas(parche), [{ ruta: "uno.txt", lineas: [{ n: 4, texto: "primera" }, { n: 5, texto: "segunda" }, { n: 11, texto: "nueva" }] }]);
});

test("lineasAnadidas: una línea añadida que empieza con `++ ` es contenido, no un archivo nuevo", () => {
  const parche = ["diff --git a/x b/x", "index 1..2 100644", "--- a/x", "+++ b/x", "@@ -0,0 +1,2 @@", "+++ cuerpo", "+otra"].join("\n");
  assert.deepEqual(lineasAnadidas(parche), [{ ruta: "x", lineas: [{ n: 1, texto: "++ cuerpo" }, { n: 2, texto: "otra" }] }]);
});

test("juzgarSalida: un marcador en el mensaje acusa por commit y línea, sin escribir el marcador", () => {
  const r = juzgarSalida({ commits: [commit({ mensaje: "fix: x\n\npedido por Zorbulon\n" })], marcadores: marcas, propio: true });
  assert.deepEqual(r.acusaciones, ["abcdef0 mensaje:3 (lista privada)"]);
  assert.doesNotMatch(JSON.stringify(r), /zorbulon/i);
});

test("juzgarSalida: líneas añadidas y nombre de archivo se juzgan con el gate y la lista", () => {
  const archivos = [
    { ruta: "scripts/a.mjs", lineas: [{ n: 7, texto: `const c = "${CLABE}";` }, { n: 8, texto: "// quux@ejemplo.mx" }] },
    { ruta: "docs/zorbulon.md", lineas: [] },
  ];
  const r = juzgarSalida({ commits: [commit({ archivos })], marcadores: marcas, propio: true });
  assert.equal(r.acusaciones.length, 3);
  assert.ok(r.acusaciones.some((a) => a.startsWith("abcdef0 scripts/a.mjs:7 [")));
  assert.ok(r.acusaciones.includes("abcdef0 scripts/a.mjs:8 (lista privada)"));
  assert.ok(r.acusaciones.includes("abcdef0 docs/zorbulon.md (el nombre, lista privada)"));
});

test("juzgarSalida: al repo propio, un autor o committer distinto se niega; en un fork no rige", () => {
  const otro = { nombre: "Otra Persona", correo: "otra@ejemplo.org" };
  const c = commit({ autor: otro, committer: PUBLICA });
  assert.deepEqual(juzgarSalida({ commits: [c], marcadores: marcas, propio: true }).acusaciones, ["abcdef0 autor: la identidad no es la de la cuenta que publica con su correo noreply"]);
  const d = commit({ committer: { nombre: PUBLICA.nombre, correo: "otro@ejemplo.org" } });
  assert.match(juzgarSalida({ commits: [d], marcadores: marcas, propio: true }).acusaciones[0], /committer/);
  assert.deepEqual(juzgarSalida({ commits: [c], marcadores: marcas, propio: false }).acusaciones, []);
  // GitHub's own committer is accepted only where the server asks for it, never by the local guard.
  const web = commit({ committer: { nombre: "GitHub", correo: "noreply@github.com" } });
  assert.match(juzgarSalida({ commits: [web], marcadores: marcas, propio: true }).acusaciones[0], /committer/);
});

test("juzgarSalida: sin lista de marcadores el repo propio se niega y un fork sólo avisa", () => {
  assert.equal(juzgarSalida({ commits: [commit()], marcadores: null, propio: true }).acusaciones.length, 1);
  const f = juzgarSalida({ commits: [commit({ mensaje: `x ${CLABE}\n` })], marcadores: null, propio: false });
  assert.equal(f.avisos.length, 1);
  assert.equal(f.acusaciones.length, 1, "el reconocedor corre aun sin lista");
});

// --- el hook de verdad, con git de verdad ---------------------------------------------------

const AMBIENTE = (xdg, extra = {}) => ({
  PATH: process.env.PATH, HOME: xdg, XDG_CONFIG_HOME: xdg, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: PUBLICA.nombre, GIT_AUTHOR_EMAIL: PUBLICA.correo, GIT_COMMITTER_NAME: PUBLICA.nombre, GIT_COMMITTER_EMAIL: PUBLICA.correo, ...extra,
});

function escenario() {
  const t = realpathSync(mkdtempSync(join(tmpdir(), "pre-push-")));
  const xdg = join(t, "config");
  mkdirSync(join(xdg, "finco"), { recursive: true });
  writeFileSync(join(xdg, "finco", "marcadores-publicos.txt"), "zorbulon\nágata\n");
  // La ruta del remoto termina en `DeepFlowCoder/finco.git`: así el hook lo lee como el repo propio.
  const remoto = join(t, "DeepFlowCoder", "finco.git");
  mkdirSync(dirname(remoto), { recursive: true });
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", remoto], { env: AMBIENTE(xdg) });
  const trabajo = join(t, "trabajo");
  mkdirSync(trabajo);
  const g = (env, ...a) => execFileSync("git", a, { cwd: trabajo, env: AMBIENTE(xdg, env), encoding: "utf8" });
  g({}, "init", "-q", "-b", "main");
  // Sólo el pre-push del repo: el pre-commit exige los scripts en la raíz de quien commitea.
  const hooks = join(t, "hooks");
  mkdirSync(hooks);
  writeFileSync(join(hooks, "pre-push"), `#!/bin/sh\nexec "${join(RAIZ, ".githooks", "pre-push")}" "$@"\n`, { mode: 0o755 });
  g({}, "config", "core.hooksPath", hooks);
  g({}, "remote", "add", "origin", remoto);
  // The repository's public root, pushed when it was created: the guard reads it from the remote.
  writeFileSync(join(trabajo, "README"), "finco\n");
  g({}, "add", "README");
  g({}, "commit", "-q", "-m", "finco: first version");
  g({}, "-c", "core.hooksPath=/dev/null", "push", "-q", "origin", "main");
  return { t, xdg, remoto, trabajo, g };
}

const empujar = (e, env = {}) => spawnSync("git", ["push", "origin", "main"], { cwd: e.trabajo, env: AMBIENTE(e.xdg, env), encoding: "utf8" });
const hacer = (e, mensaje, env = {}, contenido = "contenido neutro\n", archivo = "nota.txt") => {
  writeFileSync(join(e.trabajo, archivo), contenido);
  e.g(env, "add", archivo);
  e.g(env, "commit", "-q", "-m", mensaje);
};
const OTRA = { GIT_AUTHOR_NAME: "Otra Persona", GIT_AUTHOR_EMAIL: "otra@ejemplo.org", GIT_COMMITTER_NAME: "GitHub", GIT_COMMITTER_EMAIL: "noreply@github.com" };
// Un segundo clon sin el hook: la otra persona (o GitHub, al fusionar) que mueve el remoto por su lado.
function otroClon(e, nombre, rama, archivo, contenido) {
  const dir = join(e.t, nombre);
  const g = (...a) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...a], { cwd: dir, env: AMBIENTE(e.xdg, OTRA), encoding: "utf8" });
  execFileSync("git", ["clone", "-q", e.remoto, dir], { env: AMBIENTE(e.xdg) });
  g("checkout", "-q", rama);
  writeFileSync(join(dir, archivo), contenido);
  g("add", archivo);
  g("commit", "-q", "-m", "squash de otra persona");
  g("push", "-q", "origin", rama);
}
// A bare repository at `bare` holding one history unrelated to the fixture's, as the old private
// repository's is. Its commit carries the publishing identity and no marker, so that only its root sets it apart.
function historiaAjena(e, bare) {
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare], { env: AMBIENTE(e.xdg) });
  const dir = mkdtempSync(join(e.t, "ajena-"));
  const g = (...a) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...a], { cwd: dir, env: AMBIENTE(e.xdg), encoding: "utf8" });
  g("init", "-q", "-b", "main");
  writeFileSync(join(dir, "viejo.txt"), "historia vieja\n");
  g("add", "viejo.txt");
  g("commit", "-q", "-m", "chore: old history");
  g("push", "-q", bare, "main");
  return bare;
}
const contar = (bare) => execFileSync("git", ["rev-list", "--all", "--count"], { cwd: bare, encoding: "utf8" }).trim();

test("pre-push real: un marcador plantado en el mensaje de commit no sale; el commit limpio sí", () => {
  const e = escenario();
  try {
    hacer(e, "feat: pide Zorbulon un cambio");
    const negado = empujar(e);
    assert.notEqual(negado.status, 0);
    assert.match(negado.stderr, /mensaje:1 \(lista privada\)/);
    assert.doesNotMatch(negado.stderr, /zorbulon/i);
    assert.equal(contar(e.remoto), "1", "only the public root is on the remote");
    e.g({}, "commit", "-q", "--amend", "-m", "feat: un cambio limpio");
    const ok = empujar(e);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(contar(e.remoto), "2");
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: un commit de otra identidad no sale al repo propio", () => {
  const e = escenario();
  try {
    hacer(e, "fix: limpio", { GIT_AUTHOR_NAME: "Otra Persona", GIT_AUTHOR_EMAIL: "otra@ejemplo.org" });
    const r = empujar(e);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /autor: la identidad no es la de la cuenta/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: un destino que no es finco pasa sin mirar", () => {
  const e = escenario();
  try {
    const otro = join(e.t, "DeepFlowCoder", "finanzas-control.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", otro], { env: AMBIENTE(e.xdg) });
    e.g({}, "remote", "set-url", "origin", otro);
    hacer(e, "feat: pide Zorbulon un cambio");
    assert.equal(empujar(e).status, 0);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: tras rebasar sobre un main que avanzó, el force-push juzga lo propio y no los commits de main", () => {
  const e = escenario();
  try {
    hacer(e, "feat: base");
    assert.equal(empujar(e).status, 0);
    e.g({}, "checkout", "-q", "-b", "feat");
    hacer(e, "feat: propio", {}, "propio\n", "propio.txt");
    assert.equal(spawnSync("git", ["push", "origin", "feat"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" }).status, 0);
    otroClon(e, "otro", "main", "main-avanza.txt", "avanza\n");
    e.g({}, "fetch", "-q", "origin");
    e.g({}, "rebase", "-q", "origin/main");
    const r = spawnSync("git", ["push", "--force", "origin", "feat"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /1 commits checked/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: una rama nueva con historia que sólo vive en otro remoto se juzga entera", () => {
  const e = escenario();
  try {
    const privado = join(e.t, "DeepFlowCoder", "finanzas-control.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", privado], { env: AMBIENTE(e.xdg) });
    e.g({}, "remote", "rename", "origin", "finco");
    e.g({}, "remote", "add", "origin", privado);
    hacer(e, "feat: historia privada", OTRA);
    assert.equal(spawnSync("git", ["push", "origin", "main"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" }).status, 0, "el repo de origen no se juzga");
    const r = spawnSync("git", ["push", "finco", "main:nueva"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /autor: la identidad/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: un empuje por un remoto de ruta opaca se juzga por el origin del clon", () => {
  const e = escenario();
  try {
    const opaco = join(e.t, "compuerta", "0ff5ae159fd0.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", opaco], { env: AMBIENTE(e.xdg) });
    e.g({}, "remote", "add", "compuerta", opaco);
    hacer(e, "feat: pide Zorbulon un cambio");
    const r = spawnSync("git", ["push", "compuerta", "main"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /mensaje:1 \(lista privada\)/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: reemplazar con --force un remoto cuyo sha este repo no conoce no rompe el hook", () => {
  const e = escenario();
  try {
    // On a side branch: a default branch this clone has not fetched is refused on purpose (test below).
    e.g({}, "checkout", "-q", "-b", "feat");
    hacer(e, "feat: base");
    assert.equal(spawnSync("git", ["push", "origin", "feat"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" }).status, 0);
    otroClon(e, "otro", "feat", "ajeno.txt", "ajeno\n");
    e.g({}, "commit", "-q", "--amend", "-m", "feat: base reescrita");
    const r = spawnSync("git", ["push", "--force", "origin", "feat"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /at .*pre-push|Error:/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: una etiqueta anotada con otro tagger no sale", () => {
  const e = escenario();
  try {
    hacer(e, "feat: base");
    assert.equal(empujar(e).status, 0);
    e.g({ GIT_COMMITTER_NAME: "Otra Persona", GIT_COMMITTER_EMAIL: "otra@ejemplo.org" }, "tag", "-a", "v9.9", "-m", "v9.9");
    const r = spawnSync("git", ["push", "origin", "v9.9"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /identidad/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: el nombre de un archivo binario se juzga aunque su diff no tenga líneas", () => {
  const e = escenario();
  try {
    writeFileSync(join(e.trabajo, "zorbulon.bin"), Buffer.from([0, 1, 2, 0, 255]));
    e.g({}, "add", "zorbulon.bin");
    e.g({}, "commit", "-q", "-m", "feat: binario");
    const r = empujar(e);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /zorbulon\.bin \(el nombre, lista privada\)/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: un nombre de archivo con acento se juzga sin las comillas escapadas de git", () => {
  const e = escenario();
  try {
    hacer(e, "feat: acento", {}, "neutro\n", "ágata.txt");
    const r = empujar(e);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /ágata\.txt \(el nombre, lista privada\)/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: el contenido de un archivo con acento en el nombre se juzga aunque git entrecomille su encabezado", () => {
  const e = escenario();
  try {
    hacer(e, "feat: nombre con eñe", {}, "pide Zorbulon\n", "ñu.txt");
    const r = empujar(e);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /ñu\.txt:1 \(lista privada\)/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: un archivo con comillas en el nombre se juzga por su contenido y por su nombre crudo", () => {
  const e = escenario();
  try {
    hacer(e, "feat: nombre con comillas", {}, "pide Zorbulon\n", 'a"b.txt');
    const r = empujar(e);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /a"b\.txt:1 \(lista privada\)/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: lo que una fusión agrega al resolverse se juzga contra su primer padre", () => {
  const e = escenario();
  try {
    hacer(e, "feat: base");
    assert.equal(empujar(e).status, 0);
    e.g({}, "checkout", "-q", "-b", "lado");
    hacer(e, "feat: lado", {}, "lado\n", "lado.txt");
    e.g({}, "checkout", "-q", "main");
    e.g({}, "merge", "--no-ff", "--no-commit", "-q", "lado");
    writeFileSync(join(e.trabajo, "resuelto.txt"), "pide Zorbulon\n");
    e.g({}, "add", "resuelto.txt");
    e.g({}, "commit", "-q", "-m", "fusion limpia");
    const r = empujar(e);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /resuelto\.txt:1 \(lista privada\)/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: por una compuerta de ruta opaca, una rama nueva no re-juzga lo que finco ya publicó", () => {
  const e = escenario();
  try {
    hacer(e, "feat: base");
    assert.equal(empujar(e).status, 0);
    otroClon(e, "otro", "main", "main-avanza.txt", "avanza\n");
    e.g({}, "fetch", "-q", "origin");
    e.g({}, "checkout", "-q", "-b", "feat", "origin/main");
    hacer(e, "feat: propio", {}, "propio\n", "propio.txt");
    const opaco = join(e.t, "compuerta", "0ff5ae159fd0.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", opaco], { env: AMBIENTE(e.xdg) });
    e.g({}, "remote", "add", "compuerta", opaco);
    const r = spawnSync("git", ["push", "compuerta", "feat"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /1 commits checked/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

// Intent (after the private history reached the public repository from a worktree whose branch had no
// pre-push hook): every push to finco from any worktree of the shared clone, one checked out from the
// old private history included, meets the current guard and is refused when a commit does not descend
// from finco's public root. core.hooksPath names the main checkout's .githooks by absolute path.
test("pre-push real: a worktree on the private history, with no hook in its tree, is refused for leaving the public root", () => {
  const e = escenario();
  try {
    const ganchos = join(e.trabajo, ".githooks");
    mkdirSync(ganchos);
    writeFileSync(join(ganchos, "pre-push"), `#!/bin/sh\nexec "${join(RAIZ, ".githooks", "pre-push")}" "$@"\n`, { mode: 0o755 });
    e.g({}, "config", "core.hooksPath", ganchos);
    e.g({}, "remote", "add", "privado", historiaAjena(e, join(e.t, "DeepFlowCoder", "finanzas-control.git")));
    e.g({}, "fetch", "-q", "privado");
    const copia = join(e.t, "copia-vieja");
    e.g({}, "worktree", "add", "-q", "-b", "vieja", copia, "privado/main");
    assert.equal(existsSync(join(copia, ".githooks")), false, "the worktree's tree has no hook");
    const enCopia = (...a) => execFileSync("git", a, { cwd: copia, env: AMBIENTE(e.xdg), encoding: "utf8" });
    writeFileSync(join(copia, "nota.txt"), "contenido neutro\n");
    enCopia("add", "nota.txt");
    enCopia("commit", "-q", "-m", "fix: limpio");
    const r = spawnSync("git", ["push", "origin", "vieja"], { cwd: copia, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /2 of 2 commits do not descend from the public root/);
    assert.doesNotMatch(r.stderr, /identidad|lista privada/, "only the root sets these commits apart");
    assert.equal(contar(e.remoto), "1", "nothing reached the remote");
    enCopia("checkout", "-q", "-b", "nueva", "origin/main");
    writeFileSync(join(copia, "nota.txt"), "contenido neutro\n");
    enCopia("add", "nota.txt");
    enCopia("commit", "-q", "-m", "fix: limpio");
    const ok = spawnSync("git", ["push", "origin", "nueva"], { cwd: copia, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

// Intent: the guard reads finco's public root from the repository instead of naming it, because a
// recreated repository may start from another root.
test("pre-push real: once the repository is recreated from another root, a branch on the old root is refused", () => {
  const e = escenario();
  try {
    hacer(e, "feat: sobre la primera raíz");
    rmSync(e.remoto, { recursive: true, force: true });
    historiaAjena(e, e.remoto);
    e.g({}, "fetch", "-q", "origin");
    const r = spawnSync("git", ["push", "origin", "main:vieja"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /2 of 2 commits do not descend from the public root/);
    e.g({}, "checkout", "-q", "-b", "feat", "origin/main");
    hacer(e, "feat: sobre la raíz nueva", {}, "propio\n", "propio.txt");
    const ok = spawnSync("git", ["push", "origin", "feat"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

// Intent (a defect this guard closes): a tracking ref left from the private history, such as a leaked
// branch deleted upstream after this clone fetched it, excused its commits from every check.
test("pre-push real: a stale tracking ref that holds private history does not excuse its commits", () => {
  const e = escenario();
  try {
    e.g({}, "remote", "add", "privado", historiaAjena(e, join(e.t, "DeepFlowCoder", "finanzas-control.git")));
    e.g({}, "fetch", "-q", "privado");
    e.g({}, "-c", "core.hooksPath=/dev/null", "push", "-q", "origin", "privado/main:refs/heads/filtrada");
    e.g({}, "fetch", "-q", "origin");
    execFileSync("git", ["branch", "-q", "-D", "filtrada"], { cwd: e.remoto, env: AMBIENTE(e.xdg) });
    e.g({}, "branch", "otra", "origin/filtrada");
    const r = spawnSync("git", ["push", "origin", "otra"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /1 of 1 commits do not descend from the public root/);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

// Intent (blind is not green): when finco's main has moved past what this clone fetched, its root
// cannot be read here, so the push waits for a fetch.
test("pre-push real: a remote main this clone has not fetched refuses the push until it is fetched", () => {
  const e = escenario();
  try {
    otroClon(e, "otro", "main", "main-avanza.txt", "avanza\n");
    e.g({}, "checkout", "-q", "-b", "feat");
    hacer(e, "feat: propio", {}, "propio\n", "propio.txt");
    const empujarFeat = () => spawnSync("git", ["push", "origin", "feat"], { cwd: e.trabajo, env: AMBIENTE(e.xdg), encoding: "utf8" });
    const r = empujarFeat();
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /run git fetch origin and push again/);
    e.g({}, "fetch", "-q", "origin");
    const ok = empujarFeat();
    assert.equal(ok.status, 0, ok.stderr);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("pre-push real: an added e-mail and home folder do not leave, without printing the value; invented ones do", () => {
  const e = escenario();
  try {
    const correo = ["alguien", "@", "gmail", ".com"].join("");
    const ruta = ["/Us", "ers/", "juana", "/fc"].join("");
    hacer(e, "feat: a change", {}, `contact: ${correo}\nroot: ${ruta}\n`);
    const negado = empujar(e);
    assert.notEqual(negado.status, 0);
    assert.match(negado.stderr, /nota\.txt:1 \[email\]/);
    assert.match(negado.stderr, /nota\.txt:2 \[home-path\]/);
    assert.doesNotMatch(negado.stderr, /gmail|juana/);
    assert.equal(contar(e.remoto), "1");
    e.g({}, "commit", "-q", "--amend", "-m", "feat: a clean change");
    writeFileSync(join(e.trabajo, "nota.txt"), "contact: pareja@ejemplo.invalid\nroot: /Users/sint/fc\n");
    e.g({}, "add", "nota.txt");
    e.g({}, "commit", "-q", "--amend", "--no-edit");
    const ok = empujar(e);
    assert.equal(ok.status, 0, ok.stderr);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test("sinEntrecomillar: deshace el estilo C de git y deja lo demás", () => {
  assert.equal(sinEntrecomillar('"b/a\\"b.txt"'), 'b/a"b.txt');
  assert.equal(sinEntrecomillar('"b/dos\\\\tres\\tcuatro"'), "b/dos\\tres\tcuatro");
  assert.equal(sinEntrecomillar('"b/\\303\\241.txt"'), "b/á.txt");
  assert.equal(sinEntrecomillar("b/limpio.txt"), "b/limpio.txt");
});

test("pre-push: un argumento de más se rechaza con exit 2", () => {
  const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "pre-push.mjs"), "origin", "https://x/y.git", "--extra"], { encoding: "utf8", input: "" });
  assert.equal(r.status, 2);
  const s = spawnSync(process.execPath, [join(RAIZ, "scripts", "pre-push.mjs"), "origin", "https://x/y.git", "sobra"], { encoding: "utf8", input: "" });
  assert.equal(s.status, 2);
});
