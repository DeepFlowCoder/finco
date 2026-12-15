// tanda: rapida
// Intent (FIC-228): from finco.app installed with the .dmg, «Aparatos» finds the Tailscale program and turns the phone
// door on. The app runs with the package's PATH (instalador/preparar.sh), which holds no Tailscale, so the package's
// `bin/tailscale` (instalador/tailscale.sh) runs the person's own from where Tailscale installs it. This runs that real
// script with FC_TAILSCALE_CANDIDATES pointing at stand-ins in a temporary folder, never at this computer's Tailscale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { nombreDeLaTailnet } from "./acciones/aparatos.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const GUION = fileURLToPath(new URL("../../instalador/tailscale.sh", import.meta.url));

function paquete(t) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-tailscale-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const bin = join(raiz, "finco.app", "Contents", "Resources", "bin");
  mkdirSync(bin, { recursive: true });
  copyFileSync(GUION, join(bin, "tailscale"));
  chmodSync(join(bin, "tailscale"), 0o755);
  // Homebrew's, the «Install CLI» launcher's and the app's own binary, in a Terminal's order; nothing installed yet.
  const [homebrew, lanzador, app] = ["opt/homebrew/bin/tailscale", "usr/local/bin/tailscale", "Applications/Tailscale.app/Contents/MacOS/Tailscale"].map((r) => join(raiz, r));
  const instalar = (lugar, cuerpo) => {
    mkdirSync(dirname(lugar), { recursive: true });
    writeFileSync(lugar, `#!/bin/sh\n${cuerpo}\n`, { mode: 0o755 });
  };
  const env = { PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, FC_TAILSCALE_CANDIDATES: [homebrew, lanzador, app].join(":") };
  const correr = (args) => spawnSync("tailscale", args, { env, encoding: "utf8" });
  return { raiz, homebrew, lanzador, app, instalar, env, correr };
}

test("FIC-228: the package's tailscale runs the one Tailscale installed, with the same arguments, answer and exit status, in a Terminal's order", (t) => {
  const p = paquete(t);
  const argumentos = join(p.raiz, "argumentos");
  p.instalar(p.app, `printf '%s\\n' "$@" > '${argumentos}'; echo app; exit 3`);
  const r = p.correr(["serve", "--http=8094", "dos palabras"]);
  assert.equal(r.status, 3, r.stderr);
  assert.equal(r.stdout, "app\n");
  assert.equal(readFileSync(argumentos, "utf8"), "serve\n--http=8094\ndos palabras\n");
  p.instalar(p.lanzador, "echo lanzador");
  assert.equal(p.correr(["version"]).stdout, "lanzador\n");
  p.instalar(p.homebrew, "echo homebrew");
  assert.equal(p.correr(["version"]).stdout, "homebrew\n");
});

test("FIC-228: with no Tailscale installed it exits 127 and «Aparatos» names the program missing; once installed, it is found with no restart", async (t) => {
  const p = paquete(t);
  const r = p.correr(["status", "--json"]);
  assert.equal(r.status, 127);
  assert.match(r.stderr, /no encuentro el programa de Tailscale en esta Mac/);
  assert.deepEqual(await nombreDeLaTailnet({ env: p.env }), { nombre: null, motivo: "sin-programa" });
  p.instalar(p.app, "echo 'failed to connect to local tailscaled' >&2; exit 1");
  assert.deepEqual(await nombreDeLaTailnet({ env: p.env }), { nombre: null, motivo: "sin-nombre" }, "installed but disconnected is another fix");
  p.instalar(p.app, `printf '{"BackendState":"Running","Self":{"DNSName":"${NOMBRE_SINT}.","UserID":7},"User":{"7":{"LoginName":"${CUENTA_SINT}"}}}'`);
  assert.deepEqual(await nombreDeLaTailnet({ env: p.env }), { nombre: NOMBRE_SINT, motivo: null });
});
