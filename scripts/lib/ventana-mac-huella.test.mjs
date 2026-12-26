// ventana-mac-huella.test — the Mac window while the household opens. Intent: with the household in the encrypted volume,
// the window does not show «finco tardó demasiado en abrir.» when the fingerprint takes longer than its wait for the entry
// link, and that wait still runs once the household is open. It runs the window's harness (`tests/herramientas/ventana-mac`)
// with `servidor-huella.sh`, which prints the lines `scripts/volumen.mjs abrir` prints, read here from their one source;
// the touch is a pause the length of `HUELLA_S`. Only a Mac has AppKit to compile the harness.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LINEAS_DE_APERTURA } from "./volumen-hogar.mjs";
import { compilarArnes } from "../../tests/herramientas/ventana-mac/compilar-arnes.mjs";

const ARNES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "herramientas", "ventana-mac");
const enMac = process.platform === "darwin";
// The window's wait for the entry link in these runs, and a touch that outlasts it by twice as much.
const PLAZO_S = 5;
const HUELLA_S = 10;
let temporal, binario;

async function puertoLibre() {
  const s = createServer();
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  const { port } = s.address();
  await new Promise((ok) => s.close(ok));
  return port;
}

before(() => {
  if (!enMac) return;
  temporal = mkdtempSync(join(tmpdir(), "ventana-huella-"));
  binario = join(temporal, "arnes");
  const compilado = compilarArnes(binario);
  assert.equal(compilado.status, 0, compilado.stderr);
});
after(() => { if (temporal) rmSync(temporal, { recursive: true, force: true }); });

async function correr(escenario, extra = {}) {
  const carpeta = join(temporal, escenario);
  mkdirSync(carpeta);
  const env = {
    ...process.env, PUERTO_FALSO: String(await puertoLibre()), FC_PLAZO_ENTRADA: String(PLAZO_S), FC_HUELLA_S: String(HUELLA_S),
    FC_LINEA_EMPIEZA: LINEAS_DE_APERTURA.empieza, FC_LINEA_ABIERTO: LINEAS_DE_APERTURA.abierto, ...extra,
  };
  try {
    const r = spawnSync(binario, [escenario, join(ARNES, "servidor-huella.sh"), join(ARNES, "apagar-falso.sh"), carpeta, `arnes-huella-${process.pid}`], { env, encoding: "utf8", timeout: 120_000 });
    assert.equal(r.status, 0, `${escenario}: ${r.stdout}${r.stderr}`);
    return JSON.parse(r.stdout);
  } finally { spawnSync(join(ARNES, "apagar-falso.sh"), { env }); }
}

test("a touch slower than the wait for the entry link shows no failure, and finco opens after it", { skip: !enMac && "needs AppKit", timeout: 300_000 }, async () => {
  const r = await correr("huella-lenta");
  assert.deepEqual(r.fallos, [], "no failure notice while the household opened");
  assert.equal(r.cargo, true, "the page loaded once the household was open");
});

test("once the household is open, a server that prints no entry link still gets the notice, after the touch", { skip: !enMac && "needs AppKit", timeout: 300_000 }, async () => {
  const r = await correr("huella-sin-entrada", { FC_TRAS_HUELLA: "nada" });
  assert.equal(r.fallos.length, 1, JSON.stringify(r.fallos));
  assert.ok(r.fallos[0].startsWith("finco tardó demasiado en abrir."), r.fallos[0]);
  assert.ok(r.segundosHastaElFallo >= HUELLA_S, `the notice came ${r.segundosHastaElFallo} s after the start, during the touch`);
});
