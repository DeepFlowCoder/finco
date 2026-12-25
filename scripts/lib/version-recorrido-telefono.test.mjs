// An older tag has no registrar of its own. The phone must judge the tag using its own code,
// including where that code looks for the version record after a household migration.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "../..");
const ID = "0befabb7-1111-4222-8333-444455556666";
// Git reads no personal configuration here: no global identity, no signing, no system config.
const ENTORNO = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" };
const git = (dir, ...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: ENTORNO, stdio: ["ignore", "pipe", "pipe"] }).trim();

// The recording act asks the app's port with lsof: nothing listens here.
const BIN_FALSO = mkdtempSync(join(tmpdir(), "recorrido-bin-"));
writeFileSync(join(BIN_FALSO, "lsof"), "#!/bin/sh\nexit 1\n");
chmodSync(join(BIN_FALSO, "lsof"), 0o755);
after(() => rmSync(BIN_FALSO, { recursive: true, force: true }));
const ENTORNO_ACTO = { ...ENTORNO, PATH: `${BIN_FALSO}:${process.env.PATH}` };

// The act as the README tells the operator to keep it: a copy of scripts/ outside the checkout.
function copiaDelActo(t) {
  const fuera = realpathSync(mkdtempSync(join(tmpdir(), "recorrido-acto-")));
  t.after(() => rmSync(fuera, { recursive: true, force: true }));
  execFileSync("tar", ["-x", "-C", fuera], { input: execFileSync("git", ["-C", RAIZ, "archive", "HEAD", "scripts"], { maxBuffer: 1 << 28 }) });
  return join(fuera, "scripts/version-registrar.mjs");
}

/** A checkout of TRACKED code only (no household folders, no private files), with two tags and no act in v1.3 and v1.4. */
function checkout(t) {
  const raiz = realpathSync(mkdtempSync(join(tmpdir(), "recorrido-")));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  // The code comes from the committed objects of HEAD, never from the working tree, so no local file (a backup,
  // a customized profile, a household folder) can reach the temporary repository.
  const tracked = git(RAIZ, "ls-tree", "-r", "--name-only", "HEAD").split("\n");
  for (const prefijo of ["data/", "config/", "output/", "hogares/"]) assert.equal(tracked.some((r) => r.startsWith(prefijo)), false, prefijo);
  execFileSync("tar", ["-x", "-C", raiz], { input: execFileSync("git", ["-C", RAIZ, "archive", "HEAD"], { maxBuffer: 1 << 28 }) });
  git(raiz, "init", "-q");
  // The household and its markers are excluded from the checkout, as a real checkout keeps them.
  writeFileSync(join(raiz, ".git/info/exclude"), "data/\nconfig/\noutput/\nhogares/\nhogar-actual\n");
  rmSync(join(raiz, "scripts/version-registrar.mjs"));
  rmSync(join(raiz, "scripts/lib/version-registrar-tag.mjs"));
  git(raiz, "add", "-A");
  git(raiz, "commit", "-q", "-m", "v1.3 code");
  const c1 = git(raiz, "rev-parse", "HEAD");
  git(raiz, "tag", "-a", "v1.3", "-m", "synthetic v1.3");
  // The destination tag changes one harmless file and carries no recording act.
  writeFileSync(join(raiz, "NOTAS-SINTETICAS.txt"), "v1.4 synthetic note\n");
  git(raiz, "add", "-A");
  git(raiz, "commit", "-q", "-m", "v1.4 code");
  const c2 = git(raiz, "rev-parse", "HEAD");
  git(raiz, "tag", "-a", "v1.4", "-m", "synthetic v1.4");
  git(raiz, "checkout", "-q", "--detach", "v1.3");
  return { raiz, c1, c2 };
}

/** A migrated household with invented data: marker names one unit; the git-era record sits in the code folder's data. */
function hogarMigrado(raiz, commit) {
  for (const carpeta of ["data", "config", "output"]) mkdirSync(join(raiz, "hogares", ID, carpeta), { recursive: true, mode: 0o700 });
  writeFileSync(join(raiz, "hogares", ID, "data", "libro-sintetico.txt"), "dato inventado\n", { mode: 0o600 });
  writeFileSync(join(raiz, "hogar-actual"), `${ID}\n`);
  mkdirSync(join(raiz, "data"), { recursive: true, mode: 0o700 });
  const registro = { formato: 1, fase: "instalada", actual: { version: "v1.3", commit }, anterior: null, servicios: [], instalada_en: "2026-12-01T00:00:00.000Z" };
  writeFileSync(join(raiz, "data", "version-instalada.json"), JSON.stringify(registro), { mode: 0o600 });
}

/** The phone's real path: the checkout's own configuration decides the folder, then its own judge runs. */
function juezDelTelefono(raiz, imprimir = false) {
  const script = [
    `import { configuracionHogar, exigirVersionHogar } from ${JSON.stringify(pathToFileURL(join(raiz, "scripts/lib/hogar-receptor.mjs")).href)};`,

    `const dicho = exigirVersionHogar(configuracionHogar({ "tailnet-host": "finco-sintetico.example.invalid" }).local);`,
    ...(imprimir ? ["console.log(JSON.stringify(dicho));"] : []),
  ].join("\n");
  const dir = mkdtempSync(join(tmpdir(), "recorrido-juez-"));
  try {
    writeFileSync(join(dir, "juez.mjs"), script);
    const r = spawnSync(process.execPath, [join(dir, "juez.mjs")], { encoding: "utf8", cwd: raiz });
    return imprimir ? { status: r.status, dicho: r.stdout.trim() } : r.status;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("a manual change to a tag without the act is refused by the phone, and the act from outside the checkout makes it accepted", (t) => {
  const { raiz, c1, c2 } = checkout(t);
  hogarMigrado(raiz, c1);
  assert.equal(juezDelTelefono(raiz), 0, "the installed tag is accepted before the change");
  git(raiz, "checkout", "-q", "--detach", "v1.4");
  assert.equal(git(raiz, "rev-parse", "HEAD"), c2);
  assert.equal(juezDelTelefono(raiz), 1, "the new tag without the act is refused");
  const r = spawnSync(process.execPath, [copiaDelActo(t), "v1.4"], { cwd: raiz, encoding: "utf8", env: ENTORNO_ACTO });
  assert.equal(r.status, 0, r.stderr);
  const registro = JSON.parse(readFileSync(join(raiz, "data", "version-instalada.json"), "utf8"));
  assert.deepEqual({ version: registro.actual.version, commit: registro.actual.commit }, { version: "v1.4", commit: c2 });
  assert.equal(readFileSync(join(raiz, "hogares", ID, "data", "libro-sintetico.txt"), "utf8"), "dato inventado\n");
  assert.equal(juezDelTelefono(raiz), 0, "the phone accepts after the act");
});

// Intent: «have … the phone door's version gate flag a version that did not come through the engine» (FINC-212, ofertas-firmadas, N5).
test("the phone's version gate reports a record that adopted an unsigned package, and keeps the door starting", (t) => {
  const { raiz, c1 } = checkout(t);
  hogarMigrado(raiz, c1);
  assert.deepEqual(juezDelTelefono(raiz, true), { status: 0, dicho: '{"fuera_del_motor":false}' });
  const ruta = join(raiz, "data", "version-instalada.json");
  writeFileSync(ruta, JSON.stringify({ ...JSON.parse(readFileSync(ruta, "utf8")), fuera_del_motor: true }), { mode: 0o600 });
  assert.deepEqual(juezDelTelefono(raiz, true), { status: 0, dicho: '{"fuera_del_motor":true}' });
});
