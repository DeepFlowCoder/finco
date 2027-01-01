// ventana-mac-hogares.test — the Mac window with two households (plan of the two-households work). Intent: «Abrir» in «Tus
// hogares» stops one household's app server and opens the other's own window on its own folder, and nothing changes when that
// household cannot open; «Actualizar a vX» installs into each other household in turn and says what happened in each, also
// when the install here failed. It runs the window's harness (`tests/herramientas/ventana-mac`) with `hogares-falso.sh` in the
// place of the package's `hogares`. Only a Mac has AppKit to compile the harness.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compilarArnes } from "../../tests/herramientas/ventana-mac/compilar-arnes.mjs";

const ARNES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "herramientas", "ventana-mac");
const enMac = process.platform === "darwin";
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
  temporal = mkdtempSync(join(tmpdir(), "ventana-hogares-"));
  binario = join(temporal, "arnes");
  const compilado = compilarArnes(binario);
  assert.equal(compilado.status, 0, compilado.stderr);
});
after(() => { if (temporal) rmSync(temporal, { recursive: true, force: true }); });

async function correr(escenario) {
  const carpeta = join(temporal, escenario), estado = join(carpeta, "estado");
  mkdirSync(estado, { recursive: true });
  writeFileSync(join(estado, "oferta.json"), '{"estado":"lista","version":"v1.1","actual":"v1.0","puede_volver":false}');
  const env = {
    ...process.env, PUERTO_FALSO: String(await puertoLibre()), FC_ESTADO_VERSION: estado,
    FC_OFERTAS: join(ARNES, "ofertas-falso.sh"), FC_CAMBIAR: join(ARNES, "cambiar-falso.sh"), FC_HOGARES: join(ARNES, "hogares-falso.sh"),
  };
  try {
    const r = spawnSync(binario, [escenario, join(ARNES, "servidor-falso.sh"), join(ARNES, "apagar-falso.sh"), carpeta, `arnes-hogares-${process.pid}`], { env, encoding: "utf8", timeout: 180_000 });
    assert.equal(r.status, 0, `${escenario}: ${r.stdout}${r.stderr}`);
    return { ...JSON.parse(r.stdout), estado };
  } finally { spawnSync(join(ARNES, "apagar-falso.sh"), { env }); }
}

test("«Abrir» stops this household's server and opens the other household's own window on its folder", { skip: !enMac && "needs AppKit", timeout: 300_000 }, async () => {
  const r = await correr("hogares-cambiar");
  assert.equal(r.cargo, true);
  assert.equal(r.filaFueraNoPide, true, "a row out of range asks nothing");
  assert.deepEqual(r.avisos, ["Ese hogar todavía se está creando. Termínalo con «Terminar de crear» en «Tus hogares»."]);
  assert.equal(r.sinTerminarSigueVivo, true, "a household that cannot open leaves this one's server running");
  assert.equal(r.pidioSalirSinTerminar, false);
  const casa = join(r.estado, "casa-padres-sint");
  assert.deepEqual(r.abiertos, [`${casa}/finco.app/Contents/MacOS/finco|${casa}|Casa padres sint`]);
  assert.equal(r.pidioSalir, true);
  assert.equal(r.servidorTrasCambiar, false, "this household's app server is stopped before the other opens");
  assert.deepEqual(r.llamadas, ["args=destino 1 servidor-escuchando=si", "args=destino 2 servidor-escuchando=si"]);
});

test("«Actualizar a vX» installs into the other household after this one and says how each went", { skip: !enMac && "needs AppKit", timeout: 300_000 }, async () => {
  const r = await correr("hogares-actualizar");
  assert.equal(r.cargo, true);
  assert.equal(r.relanzoAmbos, "Ya tienes v1.1. «Casa padres sint» ya tiene v1.1.");
  assert.equal(r.avisoFalloAqui, "No se instaló v1.2. No pude hablar con GitHub. Revisa tu conexión. Sigues en v1.1. «Casa padres sint» sigue en su versión. La versión nueva no pudo actualizar una copia de tus datos en la prueba previa.");
  assert.deepEqual(r.llamadas, ["args=actualizar v1.1 servidor-escuchando=no", "args=actualizar v1.2 servidor-escuchando=no"]);
});
