// ventana-mac-arnes-biblioteca.test — the Mac window's harness writes nothing under the real ~/Library (its binary used to leave
// WebKit, Caches, HTTPStorages and Preferences entries named after itself). It compiles the harness
// and runs two scenarios that load a page, with a binary and a window-frame name no one else uses, then looks for
// entries with those names in the four folders. Only a Mac has AppKit to compile it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ARNES = join(RAIZ, "tests", "herramientas", "ventana-mac");
const CARPETAS = ["Caches", "WebKit", "HTTPStorages", "Preferences"];

async function puertoLibre() {
  const s = createServer();
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  const { port } = s.address();
  await new Promise((ok) => s.close(ok));
  return port;
}

const entradasCon = (marca) => CARPETAS.flatMap((c) => {
  const dir = join(homedir(), "Library", c);
  return existsSync(dir) ? readdirSync(dir).filter((n) => n.includes(marca)).map((n) => join(c, n)) : [];
});

test("the window harness leaves no entry in the real ~/Library", { skip: process.platform !== "darwin" && "needs AppKit", timeout: 300_000 }, async () => {
  const marca = `arnes-biblioteca-${process.pid}`;
  const temporal = mkdtempSync(join(tmpdir(), "arnes-biblioteca-"));
  try {
    const fuentes = ["Datos", "Destino", "Ventana", "Versiones"].map((n) => join("scripts", "ventana-mac", `${n}.swift`));
    const binario = join(temporal, marca);
    const compilado = spawnSync("swiftc", ["-O", "-swift-version", "5", ...fuentes, join("tests", "herramientas", "ventana-mac", "main.swift"), "-o", binario], { cwd: RAIZ, encoding: "utf8" });
    assert.equal(compilado.status, 0, compilado.stderr);
    for (const escenario of ["marco-guardar", "descarga"]) {
      const carpeta = join(temporal, escenario);
      spawnSync("mkdir", [carpeta]);
      const env = { ...process.env, PUERTO_FALSO: String(await puertoLibre()) };
      const corrida = spawnSync(binario, [escenario, join(ARNES, "servidor-falso.sh"), join(ARNES, "apagar-falso.sh"), carpeta, marca], { env, encoding: "utf8", timeout: 120_000 });
      spawnSync(join(ARNES, "apagar-falso.sh"), { env });
      assert.equal(JSON.parse(corrida.stdout).cargo, true, `${escenario}: the page did not load; ${corrida.stdout}`);
    }
    assert.deepEqual(entradasCon(marca), []);
  } finally {
    rmSync(temporal, { recursive: true, force: true });
  }
});
