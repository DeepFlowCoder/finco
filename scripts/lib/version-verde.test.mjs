// Intención: «ninguna versión sale de un commit rojo» (SCR-310, parte finco-pr-barato): v1.0.5, v1.1 y v1.2
// se etiquetaron sobre commits rojos. Un tag sólo sale de un commit con la suite de main verde.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { veredictoDeVerde } from "./version-verde.mjs";

const SHA = "1277d8c1b2c3d4e5f60718293a4b5c6d7e8f9012";
const OTRO = "ea9dbdb1b2c3d4e5f60718293a4b5c6d7e8f9012";
const corrida = (extra) => ({ head_sha: SHA, head_branch: "main", event: "push", status: "completed", conclusion: "success", ...extra });

test("verde sólo con una corrida de push a main de ese commit, terminada en success", () => {
  assert.deepEqual(veredictoDeVerde([corrida()], SHA), { ok: true, motivo: "verde" });
});

test("el rojo, lo que no terminó y lo que nunca corrió en main se niegan con su motivo", () => {
  assert.equal(veredictoDeVerde([corrida({ conclusion: "failure" })], SHA).motivo, "suite-roja");
  assert.equal(veredictoDeVerde([corrida({ conclusion: "cancelled" })], SHA).motivo, "suite-roja");
  assert.equal(veredictoDeVerde([corrida({ status: "in_progress", conclusion: null })], SHA).motivo, "suite-sin-terminar");
  assert.equal(veredictoDeVerde([], SHA).motivo, "sin-corrida-de-main");
});

test("el verde de un PR, de otra rama o de otro commit no vale", () => {
  assert.equal(veredictoDeVerde([corrida({ event: "pull_request" })], SHA).ok, false);
  assert.equal(veredictoDeVerde([corrida({ head_branch: "inf/x" })], SHA).ok, false);
  assert.equal(veredictoDeVerde([corrida({ head_sha: OTRO })], SHA).ok, false);
  assert.equal(veredictoDeVerde([corrida()], "abc").motivo, "sha-invalido");
});

test("un re-run verde tras un intento rojo cuenta como verde", () => {
  assert.equal(veredictoDeVerde([corrida({ conclusion: "failure" }), corrida()], SHA).ok, true);
});

// --- CLI contra un `gh` de mentira en el PATH: lo que corre la máquina de verdad ---

function correr(subArgs, ghDevuelve) {
  const dir = mkdtempSync(join(tmpdir(), "etiquetar-"));
  writeFileSync(join(dir, "gh"), `#!/bin/sh\nprintf '%s' '${JSON.stringify(ghDevuelve)}'\n`);
  chmodSync(join(dir, "gh"), 0o755);
  return spawnSync(process.execPath, ["scripts/etiquetar.mjs", ...subArgs], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_REPO: "o/r" },
  });
}

test("CLI: `verificar` de un commit rojo sale 1 y de uno verde sale 0", () => {
  const rojo = correr(["verificar", SHA], [corrida({ conclusion: "failure" })]);
  assert.equal(rojo.status, 1);
  assert.match(rojo.stdout, /NEGADO \(suite-roja\)/);
  const verde = correr(["verificar", SHA], [corrida()]);
  assert.equal(verde.status, 0, verde.stderr);
});

// Intent: FINC-49 «nadie empuja etiquetas a mano»: the CLI makes no tag; tags come only from release.yml.
test("CLI: `crear` is refused with usage exit 2 and leaves no tag", () => {
  const r = correr(["crear", "v9.9"], []);
  assert.equal(r.status, 2);
  const tags = execFileSync("git", ["tag", "-l", "v9.9"], { encoding: "utf8" });
  assert.equal(tags, "");
});

test("CLI: uso inválido sale 2", () => {
  assert.equal(correr(["crear", "nueva"], []).status, 2);
  assert.equal(correr(["verificar"], []).status, 2);
});
