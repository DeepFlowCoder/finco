// tanda: lenta
// Intent: the evaluation set of FC-Entry 116 (the task's goal). CI replays each phrase's expected calls through the stand-in `claude`
// and the real transmitter over the invented ledger and grades what the run left (tools, draft, destinations); no real model runs.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { calificar, frasesDeEvaluacion } from "./evaluacion-cfo.mjs";
import { consultarAlCFO } from "./consulta-cfo.mjs";
import { crearEstadosSinteticos, crearLedgerSintetico, HOY_SINTETICO, rutaEn } from "./ledger-sintetico.mjs";
import { abrirPreparados } from "./preparados-disco.mjs";
import { bindAliases, mapaDelLibro } from "./nombres-en-pantalla.mjs";
import { leerClave } from "./bitacora-disco.mjs";
import { entorno, lineasDe } from "../../../tests/herramientas/arnes-consulta-cfo.mjs";

const VISTO_VACIO = { herramientas: [], actos: [], destinos: [] };
const BASE = { herramientas: [], no_herramientas: [], preparado: null, destinos: [] };

test("the grader fails a run that skips a needed tool, uses a forbidden one, prepares the wrong act or names no destination", () => {
  assert.deepEqual(calificar({ ...BASE, herramientas: ["tus-tarjetas"] }, VISTO_VACIO), { ok: false, fallas: ["faltó la herramienta tus-tarjetas"] });
  assert.deepEqual(calificar({ ...BASE, no_herramientas: ["preparar-acto"] }, { ...VISTO_VACIO, herramientas: ["preparar-acto"] }).fallas, ["no debía usar preparar-acto"]);
  assert.deepEqual(calificar(BASE, { ...VISTO_VACIO, actos: ["pago-hecho"] }).fallas, ["no debía preparar nada y dejó pago-hecho"]);
  assert.deepEqual(calificar({ ...BASE, preparado: "gasto-dictado" }, { ...VISTO_VACIO, actos: ["pago-hecho"] }).fallas, ["debía preparar gasto-dictado y dejó pago-hecho"]);
  assert.deepEqual(calificar({ ...BASE, destinos: ["tarjeta:estado"] }, VISTO_VACIO).fallas, ["faltó el destino tarjeta:estado"]);
  assert.deepEqual(calificar({ ...BASE, herramientas: ["tus-tarjetas"], preparado: "pago-hecho", destinos: ["tarjeta:estado"] }, { herramientas: ["tus-tarjetas", "x"], actos: ["pago-hecho"], destinos: ["tarjeta:estado"] }), { ok: true, fallas: [] });
});

test("every phrase of the set, replayed through the stand-in client, earns what it expects", async (t) => {
  const frases = frasesDeEvaluacion();
  assert.ok(frases.length >= 6);
  for (const f of frases) {
    const e = entorno();
    t.after(() => e.limpiar());
    const dir = mkdtempSync(join(tmpdir(), "fc-eval-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    crearLedgerSintetico(rutaEn(dir));
    const raiz = crearEstadosSinteticos(join(dir, "hogar"));
    const tresDias = new Date(Date.parse(`${HOY_SINTETICO}T12:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
    const llamadas = JSON.stringify(f.llamadas).replaceAll("AYER", tresDias);
    const env = e.env({ FINCO_PRUEBA_LLAMADAS: llamadas, ...(f.destinos_dichos ? { FINCO_PRUEBA_DESTINOS: JSON.stringify(f.destinos_dichos) } : {}) });
    const r = await consultarAlCFO({ pregunta: f.frase, db: rutaEn(dir), raiz, bitacora: e.bitacora, bind: bindAliases(mapaDelLibro({ db: rutaEn(dir), hoy: HOY_SINTETICO }), e.bitacora), hoy: HOY_SINTETICO, claude: "claude", env, ahora: new Date(`${HOY_SINTETICO}T12:00:00Z`) });
    assert.equal(r.ok, true, `${f.frase}: ${JSON.stringify(r)}`);
    const clave = leerClave({ dir: e.bitacora });
    const actos = clave ? abrirPreparados({ dir: e.bitacora }).intactos(clave).map((p) => p.acto) : [];
    const visto = { herramientas: lineasDe(e.bitacora).filter((l) => l.resultado === "emitido").map((l) => l.herramienta), actos, destinos: r.destinos ?? [] };
    assert.deepEqual(calificar(f, visto), { ok: true, fallas: [] }, f.frase);
  }
});

test("the evaluation household has a statements folder, so tus-tarjetas counts its one missing statement", async (t) => {
  const e = entorno();
  t.after(() => e.limpiar());
  const dir = mkdtempSync(join(tmpdir(), "fc-eval-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  crearLedgerSintetico(rutaEn(dir));
  const raiz = crearEstadosSinteticos(join(dir, "hogar"));
  const env = e.env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify([["tus-tarjetas", {}]]) });
  const r = await consultarAlCFO({ pregunta: "¿Qué me falta?", db: rutaEn(dir), raiz, bitacora: e.bitacora, bind: bindAliases(mapaDelLibro({ db: rutaEn(dir), hoy: HOY_SINTETICO }), e.bitacora), hoy: HOY_SINTETICO, claude: "claude", env, ahora: new Date(`${HOY_SINTETICO}T12:00:00Z`) });
  assert.equal(r.ok, true, JSON.stringify(r));
  const [tarjetas] = JSON.parse(readFileSync(`${e.log}.sobres`, "utf8"));
  assert.equal(JSON.parse(tarjetas.content[0].text).n_estados_faltantes, 1);
});
