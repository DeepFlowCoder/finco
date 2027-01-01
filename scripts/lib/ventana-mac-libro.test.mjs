// ventana-mac-libro.test — the Mac window's Go menu in a shared book. Intent: ⌘1 to ⌘4 follow the household's kind each
// page of finco says (`x-finco-hogar`, `app-local/rutas/libro.mjs`): a shared book's cards, sheets and «Tu registro», with
// «Aparatos», which no page of the book links to, each opening the page it names, and the finance destinations again once a
// page says another kind. It runs the window's harness (`tests/herramientas/ventana-mac`, scenario «libro») on its synthetic
// server, whose pages carry that header; that the app's own pages carry it is checked in `libro-mac.test.mjs`. Only a Mac
// has AppKit to compile the harness.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compilarArnes } from "../../tests/herramientas/ventana-mac/compilar-arnes.mjs";
import { destinosDeLaVentana } from "../../tests/herramientas/ventana-mac/destinos.mjs";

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
  temporal = mkdtempSync(join(tmpdir(), "ventana-libro-"));
  binario = join(temporal, "arnes");
  const compilado = compilarArnes(binario);
  assert.equal(compilado.status, 0, compilado.stderr);
});
after(() => { if (temporal) rmSync(temporal, { recursive: true, force: true }); });

test("the Go menu takes a shared book's cards, sheets, «Tu registro» and «Aparatos» once a page says the household is one, and the finance destinations again after", { skip: !enMac && "needs AppKit", timeout: 300_000 }, async () => {
  const carpeta = join(temporal, "libro");
  mkdirSync(carpeta);
  const env = { ...process.env, PUERTO_FALSO: String(await puertoLibre()) };
  let r;
  try {
    r = spawnSync(binario, ["libro", join(ARNES, "servidor-falso.sh"), join(ARNES, "apagar-falso.sh"), carpeta, `arnes-libro-${process.pid}`], { env, encoding: "utf8", timeout: 120_000 });
  } finally { spawnSync(join(ARNES, "apagar-falso.sh"), { env }); }
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  const x = JSON.parse(r.stdout);
  const menu = (lista) => destinosDeLaVentana(lista).map(([nombre], i) => `${nombre}|${i + 1}`);
  assert.equal(x.cargo, true, "the first page loaded");
  const soloDelLibro = destinosDeLaVentana("sinEnlaceEnElLibro");
  assert.deepEqual(x.menuAntes, menu("destinos"), "a page that says no kind leaves the finance destinations");
  assert.deepEqual(x.delLibroAntes, [], "a finance household's menu shows no «Aparatos» of its own");
  assert.equal(x.cargoLibro, true, "the book's cards loaded");
  assert.deepEqual(x.menuLibro, menu("destinosDelLibro"));
  assert.deepEqual(x.delLibro, soloDelLibro.map(([nombre]) => nombre), "a shared book's menu leads to «Aparatos»");
  assert.deepEqual(x.abiertas, [...destinosDeLaVentana("destinosDelLibro").reverse(), ...soloDelLibro].map(([, ruta]) => ruta), "each item opens the page it names");
  assert.equal(x.cargoTablero, true, "the finance page loaded");
  assert.deepEqual(x.menuDespues, menu("destinos"));
  assert.deepEqual(x.delLibroDespues, []);
});
