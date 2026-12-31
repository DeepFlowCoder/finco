// The model chosen for Tu CFO lives in the advisor folder, which is household data: once the encrypted volume is active it
// sits inside the volume (FINC-71 part volumen-cifrado, (4)), and with the volume unmounted nothing may read or write it
// outside. Every installation is invented, under a temporary root.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ARCHIVO_PUNTERO, DIR_GENERACIONES } from "../hogar-unidad.mjs";
import { rutasDelVolumen } from "../volumen-estado.mjs";
import { readCfoModel, saveCfoModel } from "./cfo-model.mjs";

const ID = "11111111-2222-4333-8444-555555555555";
let base;
before(() => { base = mkdtempSync(join(tmpdir(), "cfo-model-")); });
after(() => rmSync(base, { recursive: true, force: true }));

function installation(active) {
  const root = mkdtempSync(join(base, "inst-"));
  mkdirSync(join(root, "data"), { recursive: true });
  mkdirSync(join(root, DIR_GENERACIONES));
  writeFileSync(join(root, ARCHIVO_PUNTERO), ID + "\n");
  mkdirSync(rutasDelVolumen(root).dir);
  writeFileSync(rutasDelVolumen(root).estado, JSON.stringify({ formato: 1, activo: active }));
  return root;
}

test("with the volume active and not mounted, the model is neither read nor saved outside it", () => {
  const root = installation(true);
  const advisor = join(root, "data", "asesor");
  assert.equal(readCfoModel(advisor), null);
  assert.throws(() => saveCfoModel(advisor, "opus"), /hogar-cerrado|El hogar está cerrado/);
  assert.equal(existsSync(advisor), false, "the advisor folder must not be recreated in clear");
  assert.equal(existsSync(join(root, "hogares", "_retenido")), false, "nothing is written under the empty mount point");
});

test("without an active volume the model is saved and read in data/asesor", () => {
  const root = installation(false);
  const advisor = join(root, "data", "asesor");
  assert.equal(readCfoModel(advisor), "opus", "the first model of the CFO is Opus (FC-Entry 116)");
  assert.equal(saveCfoModel(advisor, "sonnet"), true);
  assert.equal(readCfoModel(advisor), "sonnet", "a saved choice is respected");
  assert.equal(saveCfoModel(advisor, "default"), true);
  assert.equal(readCfoModel(advisor), "default", "choosing «default» again is a choice too, not the absence of one");
});
