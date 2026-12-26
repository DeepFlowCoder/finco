// Where the household and what stays with the installation resolve once the encrypted volume exists. Intent: FINC-71 part
// volumen-cifrado, (4): inside the volume go hogares/, the 30 restore points and the retained data/ entries that hold
// household data (restauracion, asesor, personas.json and the write-act logs); and (3): an unmounted mount point is the closed household, so nothing is written
// there. Every installation is invented, under a temporary root; the mounted case is measured in volumen-mac.test.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { cambiosDesde, historial, marcaHistorial } from "./version-registro.mjs";
import { join } from "node:path";
import { ARCHIVO_PUNTERO, DIR_GENERACIONES, dirRetenida, exigirFueraDeHogarCerrado, hogarCerrado, raizHogar, rutaHogar } from "./hogar-unidad.mjs";
import { dirRetenidaDeInstalacion, estaMontado, leerEstadoVolumen, marcarUso, rutasDelVolumen, volumenActivo } from "./volumen-estado.mjs";

const ID = "11111111-2222-4333-8444-555555555555";
let base;
before(() => { base = mkdtempSync(join(tmpdir(), "volumen-estado-")); });
after(() => rmSync(base, { recursive: true, force: true }));

/** An installation with a pointer, an empty mount point and a volume state of `activo`, or none when `activo` is null. */
function instalacion(activo) {
  const raiz = mkdtempSync(join(base, "inst-"));
  mkdirSync(join(raiz, "data"), { recursive: true });
  mkdirSync(join(raiz, DIR_GENERACIONES));
  writeFileSync(join(raiz, ARCHIVO_PUNTERO), ID + "\n");
  if (activo !== null) {
    mkdirSync(rutasDelVolumen(raiz).dir);
    writeFileSync(rutasDelVolumen(raiz).estado, JSON.stringify({ formato: 1, activo }));
  }
  return raiz;
}

test("the retained household entries (restore points, advisor log, personas.json, write logs) resolve into the volume once it is active, and every other retained entry stays in data/", () => {
  const raiz = instalacion(true);
  const dentro = join(raiz, "hogares", "_retenido");
  assert.equal(dirRetenidaDeInstalacion(raiz, "restauracion"), dentro);
  assert.equal(dirRetenidaDeInstalacion(raiz, "asesor"), dentro);
  for (const fuera of ["version-instalada.json", "hogar", "tablero", "trabajos-pendientes.json"]) assert.equal(dirRetenidaDeInstalacion(raiz, fuera), join(raiz, "data"), fuera);
  assert.equal(dirRetenida(join(raiz, "hogares", ID, "data"), "restauracion"), dentro);
  assert.equal(dirRetenida(join(raiz, "hogares", ID, "data"), "version-instalada.json"), join(raiz, "data"));
});

test("without an active volume nothing moves: a created but unused volume, and no volume, resolve exactly as before", () => {
  for (const activo of [false, null]) {
    const raiz = instalacion(activo);
    assert.equal(dirRetenidaDeInstalacion(raiz, "restauracion"), join(raiz, "data"));
    assert.equal(dirRetenida(join(raiz, "hogares", ID, "data"), "restauracion"), join(raiz, "data"));
    assert.equal(hogarCerrado(raiz), true, "the pointer names a missing generation either way (the existing rule)");
  }
  assert.equal(volumenActivo(instalacion(null)), false);
});

test("an active volume that is not mounted is the closed household: resolvers refuse, and nothing may be written under the mount point", () => {
  const raiz = instalacion(true);
  mkdirSync(join(raiz, "hogares", ID, "data"), { recursive: true }); // even a plain folder at the generation's place does not make it open
  assert.equal(estaMontado(raiz), false);
  assert.equal(hogarCerrado(raiz), true);
  assert.throws(() => raizHogar(raiz), { codigo: "hogar-cerrado" });
  assert.throws(() => rutaHogar("data/base_datos/ledger.sqlite", raiz), { codigo: "hogar-cerrado" });
  assert.throws(() => exigirFueraDeHogarCerrado(join(raiz, "hogares", "_retenido", "restauracion", "punto")), { codigo: "hogar-cerrado" });
  assert.equal(existsSync(join(raiz, "hogares", "_retenido")), false, "the guard creates nothing");
});

test("the guard on the retained folder lets an inactive volume's installation through", () => {
  const raiz = instalacion(false);
  exigirFueraDeHogarCerrado(join(raiz, "hogares", "_retenido", "restauracion", "punto"));
});

test("a state file that is not ours is an error, never «no volume»", () => {
  const raiz = instalacion(true);
  writeFileSync(rutasDelVolumen(raiz).estado, "{\"formato\":2}");
  assert.throws(() => leerEstadoVolumen(raiz), { codigo: "volumen-estado-ilegible" });
  assert.throws(() => raizHogar(raiz), { codigo: "volumen-estado-ilegible" });
});

test("the «in use» marker is made once, then refreshed at most every ten seconds, and only where a volume exists", () => {
  const raiz = instalacion(true);
  const { uso } = rutasDelVolumen(raiz);
  marcarUso(raiz, { ahora: 1_000_000 });
  assert.equal(statSync(uso).mode & 0o777, 0o600);
  utimesSync(uso, 1000, 1000); // mtime 1,000,000 ms
  marcarUso(raiz, { ahora: 1_005_000 });
  assert.equal(statSync(uso).mtimeMs, 1_000_000, "5 s later: left alone");
  marcarUso(raiz, { ahora: 1_012_000 });
  assert.equal(statSync(uso).mtimeMs, 1_012_000, "12 s later: refreshed");
  const sinVolumen = instalacion(null);
  marcarUso(sinVolumen);
  assert.equal(existsSync(rutasDelVolumen(sinVolumen).dir), false);
});

test("with the volume active and unmounted nothing may be created under the mount point, whatever its name", () => {
  // Intent: FINC-123 «estado-cerrado»: a new generation or a journal recovery would land in clear under the mount point.
  const raiz = instalacion(true);
  assert.throws(() => exigirFueraDeHogarCerrado(join(raiz, "hogares", "22222222-3333-4444-8555-666666666666", "data")), { codigo: "hogar-cerrado" });
  assert.throws(() => exigirFueraDeHogarCerrado(join(raiz, "hogares", "cualquier-cosa")), { codigo: "hogar-cerrado" });
  assert.doesNotThrow(() => exigirFueraDeHogarCerrado(join(instalacion(false), "hogares", "22222222-3333-4444-8555-666666666666", "data")), "an inactive volume leaves the installation as it was");
});

test("the write-act history that «Volver» counts is read from the volume once it is active, and from data/ otherwise", () => {
  // Intent: FINC-71 part volumen-cifrado, (4): the write-act logs are retained household data (review FINC-210, rebase onto main).
  const linea = (quien) => JSON.stringify({ escrito: true, quien }) + "\n";
  for (const [activo, carpeta] of [[true, ["hogares", "_retenido"]], [false, ["data"]]]) {
    const raiz = instalacion(activo);
    const aqui = join(raiz, ...carpeta), otra = join(raiz, activo ? "data" : "hogares", activo ? "" : "_retenido");
    mkdirSync(aqui, { recursive: true });
    mkdirSync(otra, { recursive: true });
    writeFileSync(join(aqui, "invocaciones-escritura.log"), linea("titular"));
    writeFileSync(join(otra, "invocaciones-escritura.log"), linea("titular") + linea("titular") + linea("titular"));
    assert.equal(historial(join(raiz, "data")).toString(), linea("titular"), `the log of ${activo ? "the volume" : "data/"} is the one read`);
    const marca = marcaHistorial(Buffer.from(linea("titular")));
    appendFileSync(join(aqui, "invocaciones-escritura.log"), linea("otra"));
    assert.equal(cambiosDesde(join(raiz, "data"), marca), "Desde la instalación hubo 1 cambios registrados: 0 tuyos, 1 de otra persona y 0 sin autor.");
  }
});
