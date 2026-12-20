// Intención: «Probar el recorrido completo con cada cambio» (decisión de FINC-80 sobre el acceso del teléfono):
// un hogar migrado, con el registro que dejó el instalador de git, cambia a mano a una etiqueta que no trae el
// auxiliar; el acto del programa la registra y el juez REAL del teléfono (el hogar-receptor del propio checkout)
// la acepta, y sin el acto el juez la rechaza. Corre sobre un repositorio git temporal con datos inventados.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "../..");
const ID = "0befabb7-1111-4222-8333-444455556666";
const ENTORNO = { ...process.env, GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" };
const git = (dir, ...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: ENTORNO, stdio: ["ignore", "pipe", "pipe"] }).trim();

// `exigirAppCerrada` pregunta por el puerto de la app con `lsof`: aquí nada escucha.
const BIN_FALSO = mkdtempSync(join(tmpdir(), "recorrido-bin-"));
writeFileSync(join(BIN_FALSO, "lsof"), "#!/bin/sh\nexit 1\n");
chmodSync(join(BIN_FALSO, "lsof"), 0o755);
after(() => rmSync(BIN_FALSO, { recursive: true, force: true }));
const ENTORNO_ACTO = { ...ENTORNO, PATH: `${BIN_FALSO}:${process.env.PATH}` };

/** Un repositorio con el código de HEAD (sin el auxiliar del acto en la etiqueta anterior) y dos etiquetas. */
function checkout(t) {
  const raiz = realpathSync(mkdtempSync(join(tmpdir(), "recorrido-")));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  // The code under test is this working tree, copied without git and without the household folders the
  // real checkout keeps (they are git-ignored and private); the judge reads root files at import time.
  const FUERA = new Set([".git", "data", "config", "output", "hogares", "hogar-actual"]);
  cpSync(RAIZ, raiz, { recursive: true, filter: (origen) => !FUERA.has(relative(RAIZ, origen).split(sep)[0]) });
  git(raiz, "init", "-q");
  // The household and its marker are git-ignored, as in a real checkout.
  writeFileSync(join(raiz, ".gitignore"), "data/\nconfig/\noutput/\nhogares/\nhogar-actual\n");
  // The previous tag predates the act: neither its script nor its library exists there.
  rmSync(join(raiz, "scripts/version-registrar.mjs"));
  rmSync(join(raiz, "scripts/lib/version-registrar-tag.mjs"));
  git(raiz, "add", "-A");
  git(raiz, "commit", "-q", "-m", "codigo anterior");
  git(raiz, "tag", "-a", "v1.3", "-m", "versión anterior");
  // The new tag brings the act back, exactly as the current code has it.
  execFileSync("cp", [join(RAIZ, "scripts/version-registrar.mjs"), join(raiz, "scripts/version-registrar.mjs")]);
  execFileSync("cp", [join(RAIZ, "scripts/lib/version-registrar-tag.mjs"), join(raiz, "scripts/lib/version-registrar-tag.mjs")]);
  git(raiz, "add", "-A");
  git(raiz, "commit", "-q", "-m", "codigo nuevo");
  git(raiz, "tag", "-a", "v1.4", "-m", "versión nueva");
  git(raiz, "checkout", "-q", "--detach", "v1.3");
  return raiz;
}

/** The household of a migrated installation: the marker names one unit, its folders sit under `hogares/<id>`, and the
 * installation's record stays in the code folder's `data` (the folder the phone gate reads). */
function hogarMigrado(raiz, registro) {
  for (const carpeta of ["data", "config", "output"]) mkdirSync(join(raiz, `hogares/${ID}`, carpeta), { recursive: true, mode: 0o700 });
  writeFileSync(join(raiz, "hogar-actual"), `${ID}\n`);
  // The gate reads the record only when it is private (0600) and its folder is 0700.
  mkdirSync(join(raiz, "data"), { recursive: true, mode: 0o700 });
  writeFileSync(join(raiz, "data", "version-instalada.json"), JSON.stringify(registro), { mode: 0o600 });
}

const registroAnterior = (commit) => ({ formato: 1, fase: "instalada", actual: { version: "v1.3", commit }, anterior: null, servicios: [], instalada_en: "2026-12-01T00:00:00.000Z" });

/** Runs the real phone gate of the checkout on the code folder's data, as a fresh process. */
function juezDelTelefono(raiz) {
  const script = `import { exigirVersionHogar } from ${JSON.stringify(pathToFileURL(join(raiz, "scripts/lib/hogar-receptor.mjs")).href)};\nexigirVersionHogar(process.argv[2]);\n`;
  const dir = mkdtempSync(join(tmpdir(), "recorrido-juez-"));
  try {
    writeFileSync(join(dir, "juez.mjs"), script);
    return spawnSync(process.execPath, [join(dir, "juez.mjs"), join(raiz, "data")], { encoding: "utf8" }).status;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("a migrated household changed by hand to a tag without the act is refused, and the act makes the real gate accept it", (t) => {
  const raiz = checkout(t);
  const c3 = git(raiz, "rev-parse", "v1.3^{commit}");
  hogarMigrado(raiz, registroAnterior(c3));
  // Before the change the household runs v1.3 and the phone gate accepts it.
  assert.equal(juezDelTelefono(raiz), 0);
  // The change by hand: checkout of v1.4 with the record still naming v1.3 (no act yet): the gate refuses.
  git(raiz, "checkout", "-q", "--detach", "v1.4");
  assert.equal(juezDelTelefono(raiz), 1);
  // The act, run from the checkout folder, records v1.4 where the gate reads it, and the real gate accepts it.
  const r = spawnSync(process.execPath, [join(RAIZ, "scripts/version-registrar.mjs"), "v1.4"], { cwd: raiz, encoding: "utf8", env: ENTORNO_ACTO });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(join(raiz, "data/version-instalada.json"), "utf8")).actual.version, "v1.4");
  assert.equal(existsSync(join(raiz, `hogares/${ID}/data/version-instalada.json`)), false);
  assert.equal(juezDelTelefono(raiz), 0);
});
