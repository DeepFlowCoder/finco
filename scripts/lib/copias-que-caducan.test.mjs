// tanda: rapida
// Intent: deleted data stays readable in restore points and pre-import zips, so the delete confirmation and «Tu registro» say for
// how long, and antes-de-importar/ is pruned to the restore points' retention, oldest first, never the copy the import just made
// (task goal, R4/D6-05). Synthetic files only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync, symlinkSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RETENCION_RESTAURACION } from "./restauracion-disco.mjs";
import { avisoDeCopias, podarAntesDeImportar } from "./copias-que-caducan.mjs";
import { paginaBaja } from "./app-local/pantallas/baja.mjs";
import { panelDeDatos } from "./app-local/pantallas/registro.mjs";

const carpetaConZips = (n) => {
  const c = mkdtempSync(join(tmpdir(), "copias-"));
  for (let i = 0; i < n; i++) {
    const p = join(c, `finco-antes-2026-01-01-${String(1000 + i)}.zip`);
    writeFileSync(p, "x");
    utimesSync(p, new Date(2026, 0, 1, 0, i), new Date(2026, 0, 1, 0, i));
  }
  return c;
};

test("the notice states the real retention number and that the copies are in the clear", () => {
  assert.match(avisoDeCopias(), new RegExp(`las ${RETENCION_RESTAURACION} más recientes`));
  assert.match(avisoDeCopias(), /en claro/);
  assert.match(avisoDeCopias(), /copias del hogar[^.]*no caducan[^.]*hasta que tú las borres/, "household copies are kept until the person deletes them");
});

test("«Tu registro» data panel carries the notice", () => {
  assert.ok(panelDeDatos({ datos: { importacion: null } }).includes("data-copias"));
});

test("the delete confirmation carries the notice", () => {
  const html = paginaBaja({ entidad: "tarjeta", etiqueta: "Alfa sint", opciones: {}, simulacion: { ok: true, etiqueta: "Alfa sint", baja: "quitar", token: "t".repeat(8),
    borra: { marcas: [], slots: 0, sesiones: 0, retiradas: 0, snapshots: 0 }, huecos: [], cuentan: { antes: 1, despues: 0 },
    antes: { deuda_total: 0, libre_en: null, pide: { n: 0 }, orden: { filas: [] } }, despues: { deuda_total: 0, libre_en: null, pide: { n: 0 }, orden: { filas: [] } } }, accion: "quitar" });
  assert.match(String(html), /data-copias/);
});

test("pruning keeps the newest retention-count zips, drops the oldest first and keeps the one just made", () => {
  const c = carpetaConZips(RETENCION_RESTAURACION + 5);
  const nueva = join(c, "finco-antes-2026-01-01-0000-nueva.zip");
  writeFileSync(nueva, "x");
  utimesSync(nueva, new Date(2020, 0, 1), new Date(2020, 0, 1)); // oldest by clock: still protected
  const n = podarAntesDeImportar({ carpeta: c, conservar: nueva });
  const quedan = readdirSync(c);
  assert.equal(n, 6);
  assert.equal(quedan.length, RETENCION_RESTAURACION);
  assert.ok(quedan.includes("finco-antes-2026-01-01-0000-nueva.zip"));
  for (let i = 0; i < 6; i++) assert.ok(!quedan.includes(`finco-antes-2026-01-01-${1000 + i}.zip`), `oldest ${i} removed`);
  rmSync(c, { recursive: true, force: true });
});

test("pruning leaves links and files that are not finco copies alone", () => {
  const c = carpetaConZips(RETENCION_RESTAURACION + 1);
  writeFileSync(join(c, "notas.txt"), "x");
  symlinkSync("/nonexistent", join(c, "finco-antes-enlace.zip"));
  podarAntesDeImportar({ carpeta: c });
  const quedan = readdirSync(c);
  assert.ok(quedan.includes("notas.txt") && quedan.includes("finco-antes-enlace.zip"));
  assert.equal(quedan.filter((f) => f.endsWith(".zip") && !f.includes("enlace")).length, RETENCION_RESTAURACION);
  rmSync(c, { recursive: true, force: true });
});
