// tanda: rapida
// Tests del ARNÉS de ejecución de la página de huecos (2026-09-21). PUROS en el sentido de
// que no tocan `data/`, `config/` ni la base real: corren hijos `node -e` sintéticos y miden
// que un hijo lento NO pueda congelar el receptor, que fue el cuelgue real.
//
// POR QUÉ EXISTE. La página de huecos dejó de responder 5m21s con el puerto tomado y el
// navegador esperando: `listarCandidatos` y `ejecutarCierre` corrían sus hijos con
// `execFileSync`, y un extractor trabado bloqueaba el hilo del servidor entero. El arreglo
// pasa por `execFile` asíncrono + un TECHO por hijo + `cancelarEjecuciones` al apagar. Un
// hijo lento se corta y se NOMBRA (`tiempo-agotado`), nunca se hereda como un proceso que
// deja al puerto ocupado.
//
// Correr: node --test scripts/lib/verificar-receptor-ejecucion.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { correr, cancelarEjecuciones } from "./verificar-receptor.mjs";

test("correr devuelve la salida de un hijo que termina bien", async () => {
  const r = await correr(["-e", "process.stdout.write('hola-receptor')"], { esperaMs: 5000 });
  assert.equal(r.ok, true);
  assert.match(r.salida, /hola-receptor/);
});

test("correr NO bloquea el hilo: un hijo lento se corta por techo y vuelve nombrado", async () => {
  const t0 = Date.now();
  const r = await correr(["-e", "setTimeout(() => {}, 8000)"], { esperaMs: 150 });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "tiempo-agotado");
  assert.ok(Date.now() - t0 < 2500, "volvió por el techo, no esperó al hijo");
});

test("cancelarEjecuciones mata lo que este receptor arrancó y deja de esperarlo", async () => {
  // Un hijo que viviría minutos. Cancelarlo tiene que hacer que la promesa de `correr`
  // RESUELVA (con `ok:false`), no que el apagado se cuelgue esperándolo.
  const pendiente = correr(["-e", "setInterval(() => {}, 1000)"], { esperaMs: 60000 });
  cancelarEjecuciones();
  const r = await pendiente;
  assert.equal(r.ok, false);
});
