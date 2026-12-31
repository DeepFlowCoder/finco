// tanda: lenta
// Intent: the real-model run of the evaluation set is the maintainer's alone (FC-Entry 116, the task's goal): CI and a run without
// the explicit flag never start a model, and an unknown flag is refused (AGENTS.md, «Banderas de CLI»).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../../evaluar-cfo.mjs", import.meta.url));
const correr = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

test("without --modelo-real it refuses before any model starts", () => {
  const r = correr([]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--modelo-real/);
});

test("under CI it refuses even with the flag", () => {
  const r = correr(["--modelo-real"], { CI: "true" });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /no corre en CI/);
});

test("an unknown flag is refused naming it", () => {
  const r = correr(["--modelo-real", "--bd", "x"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /bandera no reconocida: --bd/);
});
