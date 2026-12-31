// Intent: lsof(8) exits 1 both for «nobody listens» and for a failed search, so a port that could not be asked about is «NO COMPROBADO»:
// no shell script signals a process, takes a Serve rule down or tells the window the app is closed on that answer (review of the
// two-installation change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "..", "..");
const NO_COMPROBADO = /NO COMPROBADO/;

function entorno(t) {
  const dir = mkdtempSync(join(tmpdir(), "no-comprobado-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin"), registro = join(dir, "llamadas");
  mkdirSync(bin);
  const programa = (n, cuerpo) => { writeFileSync(join(bin, n), `#!/bin/sh\necho "${n} $*" >> '${registro}'\n${cuerpo}\n`); chmodSync(join(bin, n), 0o755); };
  programa("lsof", "echo 'lsof: WARNING: can not search the sockets' >&2; exit 1");
  programa("tailscale", "exit 0");
  programa("kill", "exit 0");
  const llamadas = () => { try { return readFileSync(registro, "utf8"); } catch { return ""; } };
  const correr = (guion, ...args) => spawnSync("bash", [guion, ...args], { cwd: RAIZ, encoding: "utf8", timeout: 60000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  return { dir, correr, llamadas };
}

test("ops/app.sh: estado and cerrar say «no comprobado» and signal nothing when lsof cannot answer", (t) => {
  const e = entorno(t);
  const estado = e.correr(join(RAIZ, "ops/app.sh"), "estado");
  assert.equal(estado.status, 1);
  assert.match(estado.stdout, /^NO COMPROBADO/);
  assert.doesNotMatch(estado.stdout, /OCUPADO POR OTRO|apagada/);
  const cerrar = e.correr(join(RAIZ, "ops/app.sh"), "cerrar");
  assert.equal(cerrar.status, 1);
  assert.match(cerrar.stderr + cerrar.stdout, NO_COMPROBADO);
  assert.doesNotMatch(e.llamadas(), /^kill /m);
});

test("ops/formulario.sh cerrar neither signals nor takes the Serve rule down when lsof cannot answer", (t) => {
  const e = entorno(t);
  const r = e.correr(join(RAIZ, "ops/formulario.sh"), "cerrar");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, NO_COMPROBADO);
  assert.doesNotMatch(e.llamadas(), /^(kill|tailscale) /m);
  const estado = e.correr(join(RAIZ, "ops/formulario.sh"), "estado");
  assert.match(estado.stdout, NO_COMPROBADO);
  assert.doesNotMatch(estado.stdout, /ENCENDIDO/);
});

test("the package's «apagar» fails, closing nothing, when the app's port cannot be asked about", (t) => {
  const e = entorno(t);
  const paquete = join(e.dir, "finco.app");
  mkdirSync(join(paquete, "Contents/Resources/programas"), { recursive: true });
  writeFileSync(join(paquete, "Contents/Resources/preparar.sh"), `USO='${RAIZ}'\n`);
  copyFileSync(join(RAIZ, "instalador/apagar.sh"), join(paquete, "Contents/Resources/programas/apagar"));
  const r = e.correr(join(paquete, "Contents/Resources/programas/apagar"));
  assert.equal(r.status, 1);
  assert.doesNotMatch(e.llamadas(), /^kill /m);
});
