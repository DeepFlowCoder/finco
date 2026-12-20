// Replaying what the closed household only recorded. Intent: FINC-71 part volumen-cifrado, (8), from FINC-121: after the
// volume opens, the pending entries the closed-household mode recorded are replayed, so the notice's promise («se hacen
// cuando lo abras») holds. Households are invented, under a temporary root.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ARCHIVO_PUNTERO, DIR_GENERACIONES } from "./hogar-unidad.mjs";
import { pendientesDe, salirSiCerrado } from "./hogar-cerrado.mjs";
import { diasDelAviso, repetirPendientes } from "./volumen-repetir.mjs";
import { conCerrojo } from "./volumen-estado.mjs";

const ID = "11111111-2222-4333-8444-555555555555";
let base;
before(() => { base = mkdtempSync(join(tmpdir(), "volumen-repetir-")); });
after(() => rmSync(base, { recursive: true, force: true }));

/** A closed household (the pointer names a generation that is not there) with the markers closed jobs left. */
function cerrado() {
  const raiz = mkdtempSync(join(base, "inst-"));
  mkdirSync(join(raiz, "data"));
  writeFileSync(join(raiz, ARCHIVO_PUNTERO), ID + "\n");
  for (const [trabajo, hoy] of [["cfo", "2026-12-01"], ["avisos", "2026-12-01"], ["avisos", "2026-12-02"], ["cfo-junta", "2026-12-02"]]) salirSiCerrado(trabajo, { raiz, hoy, salir: () => {}, log: () => {} });
  return raiz;
}
const abrir = (raiz) => { for (const c of ["data", "config", "output"]) mkdirSync(join(raiz, DIR_GENERACIONES, ID, c), { recursive: true }); };

test("while the household is closed nothing is replayed and the markers stay", () => {
  const raiz = cerrado(), corridos = [];
  const r = repetirPendientes({ raiz, correr: (_, t) => { corridos.push(t); return 0; }, log: () => {} });
  assert.equal(r.omitido, "cerrado");
  assert.deepEqual(corridos, []);
  assert.equal(pendientesDe(raiz).length, 4);
});

test("once it is open each pending job runs ONCE however many days it was due, and its markers are retired", () => {
  const raiz = cerrado(), corridos = [];
  abrir(raiz);
  repetirPendientes({ raiz, correr: (_, t) => { corridos.push(t); return 0; }, log: () => {} });
  assert.deepEqual(corridos, ["avisos", "cfo", "cfo-junta"]);
  assert.deepEqual(pendientesDe(raiz), []);
  corridos.length = 0;
  repetirPendientes({ raiz, correr: (_, t) => { corridos.push(t); return 0; }, log: () => {} });
  assert.deepEqual(corridos, [], "a second replay finds nothing to do");
});

test("a job that ends badly keeps only its own markers for the next opening", () => {
  const raiz = cerrado();
  abrir(raiz);
  repetirPendientes({ raiz, correr: (_, t) => (t === "cfo" ? 1 : 0), log: () => {} });
  assert.deepEqual(pendientesDe(raiz), [{ trabajo: "cfo", debido: "2026-12-01" }]);
});

test("a marker a job leaves while it is replayed is not retired with the ones that were read", () => {
  const raiz = cerrado();
  abrir(raiz);
  repetirPendientes({ raiz, correr: (r, t) => { if (t === "avisos") writeFileSync(join(r, "data", "trabajos-pendientes.json"), JSON.stringify([...pendientesDe(r), { trabajo: "avisos", debido: "2026-12-09" }])); return 0; }, log: () => {} });
  assert.deepEqual(pendientesDe(raiz), [{ trabajo: "avisos", debido: "2026-12-09" }]);
});

test("the markers hold only a job name and a due date", () => {
  const raiz = cerrado();
  const crudo = JSON.parse(readFileSync(join(raiz, "data", "trabajos-pendientes.json"), "utf8"));
  assert.ok(crudo.every((m) => Object.keys(m).sort().join() === "debido,trabajo"));
});

test("a job that finds the household closed again did nothing, so its markers stay", () => {
  // Intent: FINC-123 «repeticion-una-vez»: a child that exits 0 without working must not retire what it did not do.
  const raiz = cerrado();
  abrir(raiz);
  let cerro = false;
  const r = repetirPendientes({ raiz, correr: () => { cerro = true; return 0; }, cerrado: () => cerro, log: () => {} });
  assert.equal(r.corridos[0].hecho, false);
  assert.equal(pendientesDe(raiz).length, 4);
});

test("a second replay while one runs ends without running anything", () => {
  // Intent: FINC-123 «repeticion-una-vez»: two replays must not run the same job together.
  const raiz = cerrado();
  abrir(raiz);
  const corridos = [];
  const r = conCerrojo(raiz, "repetir", () => repetirPendientes({ raiz, correr: (_, t) => { corridos.push(t); return 0; }, log: () => {} }));
  assert.equal(r.omitido, "ya-corre");
  assert.deepEqual(corridos, []);
});

test("the notice replay keeps the days its agent was installed with", () => {
  // Intent: FINC-123 «avisos-configurados»: the days come from the installed plist, not a default.
  const carpeta = mkdtempSync(join(base, "agentes-"));
  assert.equal(diasDelAviso({ FC_LAUNCHAGENTS: carpeta }), null, "no plist: the script's own default");
  writeFileSync(join(carpeta, "com.finanzas-control.avisos.plist"), `<?xml version="1.0"?><plist version="1.0"><dict><key>ProgramArguments</key><array><string>/x/node</string><string>/x/scripts/avisos.mjs</string><string>--dias</string><string>7</string><string>--notificar</string></array></dict></plist>`);
  assert.equal(diasDelAviso({ FC_LAUNCHAGENTS: carpeta }), 7);
});
