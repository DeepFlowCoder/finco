// tanda: rapida
// PR 4 del asesor: página/acto sobre propuestas sintéticas. Ningún dato de `data/`.

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { hablarConServidor } from "./asesor/probar.mjs";
import { abrirPropuestas } from "./asesor/propuestas-disco.mjs";
import { propuestasAsesor } from "./acciones/propuestas-asesor.mjs";
import { paginaPropuestasAsesor } from "./app-local/pantallas/propuestas-asesor.mjs";
import { VERSION_APP, validarEstado, RUTAS } from "./app-local/contrato.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { instruccionesDelCFO, NOMBRE_DEL_PROYECTO, PASOS_DE_LA_JUNTA } from "./asesor/junta.mjs";
import { juzgarPagina } from "./lenguaje-claro.mjs";

const RAIZ = resolve(import.meta.dirname, "../..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const HOY = hoyLocal();
const AHORA = new Date();
const node = (args, input = "") => spawnSync(process.execPath, args, { cwd: RAIZ, encoding: "utf8", input });

function modelo(dir) {
  const db = join(dir, "ledger.sqlite"), sesiones = join(dir, "sesiones.jsonl");
  for (const args of [
    ["set-tarjeta", "--etiqueta", "tarjeta-sintetica", "--institucion", "banco-sintetico", "--saldo", "1200"],
    ["set-prestamo", "--etiqueta", "prestamo-sintetico", "--tasa", "12"],
  ]) {
    const r = node([MANT, ...args, "--db", db, "--store", sesiones]);
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  }
  return { db, sesiones, bitacora: join(dir, "asesor") };
}

async function propuestas(m) {
  const uno = await hablarConServidor({ dbPath: m.db, bitacora: m.bitacora, hoy: HOY, llamadas: [["siguiente-pregunta", { bloque: "deuda" }]] });
  const preguntas = JSON.parse(uno.respuestas.find((x) => x.id === 3).result.content[0].text).preguntas;
  const de = (id) => preguntas.find((p) => p.pregunta_id === id);
  await hablarConServidor({ dbPath: m.db, bitacora: m.bitacora, hoy: HOY, llamadas: [["proponer-cambio", { respuestas: [
    { pregunta_id: "prestamo-plazo", huella_identidad: de("prestamo-plazo").huella_identidad, deuda: de("prestamo-plazo").deuda, respuesta: 14 },
    { pregunta_id: "prestamo-monto", huella_identidad: de("prestamo-monto").huella_identidad, deuda: de("prestamo-monto").deuda, respuesta: "la-tengo" },
  ] }]] });
  return abrirPropuestas({ dir: m.bitacora }).listar().map((x) => x.propuesta);
}

test("§ID-ASESOR · ver, simular y aplicar releen la propuesta; la cifra va por stdin y el hijo acusa JSON", async () => {
  const dir = mkdtempSync(join(tmpdir(), "app-asesor-"));
  try {
    const m = modelo(dir);
    const ps = await propuestas(m);
    const plazo = ps.find((p) => p.pregunta_id === "prestamo-plazo");
    const monto = ps.find((p) => p.pregunta_id === "prestamo-monto");
    const rutas = { db: m.db, sesiones: m.sesiones };
    const base = { bitacora: m.bitacora, rutas, hoy: HOY, ahora: AHORA };

    const vistos = propuestasAsesor.ver({ bitacora: m.bitacora, ahora: AHORA });
    assert.equal(vistos.propuestas.length, 2);
    assert.deepEqual(vistos.junta, { nombre: NOMBRE_DEL_PROYECTO, instrucciones: instruccionesDelCFO(), sobres: PASOS_DE_LA_JUNTA.length }, "la junta viaja por la acción, no por la ruta");
    const estado = { version: VERSION_APP, pagina: "asesor-propuestas", propuestas: vistos.propuestas, junta: vistos.junta, simulacion: null, acuse: null, huecos: [] };
    assert.deepEqual(validarEstado(estado), []);
    const html = paginaPropuestasAsesor(estado);
    assert.match(html, new RegExp(`action="${RUTAS.asesorPropuestasSimular}"`));
    assert.doesNotMatch(html, new RegExp(`action="${RUTAS.asesorPropuestasAplicar}"`), "sin simulación no hay botón de aplicar");

    const conCifra = propuestasAsesor.simular({ ...base, id: monto.id, cifras: { monto: "777.00" } });
    assert.equal(conCifra.ok, true);
    assert.ok(conCifra.argv.includes("--json"));
    assert.equal(conCifra.argv[conCifra.argv.indexOf("--monto") + 1], "-");
    // The script path and the household files sit under the checkout and temp folders, whose names
    // can hold 777 (a folder named after a task code); only the other arguments can carry the amount.
    const ownPaths = [MANT, m.db, m.sesiones];
    assert.doesNotMatch(conCifra.argv.filter((a) => !ownPaths.includes(a)).join(" "), /777/);
    assert.equal(conCifra.stdin, "777.00\n");

    const plan = propuestasAsesor.simular({ ...base, id: plazo.id });
    assert.equal(plan.ok, true);
    const antes = readFileSync(m.sesiones, "utf8");
    const aplicado = await propuestasAsesor.aplicar({ ...base, id: plazo.id }, { token: plan.token });
    assert.equal(aplicado.ok, true, JSON.stringify(aplicado));
    assert.equal(aplicado.acuse.accion, "set-prestamo");
    assert.notEqual(readFileSync(m.sesiones, "utf8"), antes);
    assert.equal(abrirPropuestas({ dir: m.bitacora }).leer(plazo.id).propuesta.estado, "aplicada");

    const viejo = await propuestasAsesor.aplicar({ ...base, id: monto.id, cifras: { monto: "777.00" } }, { token: "0".repeat(64) });
    assert.equal(viejo.motivo, "simulacion-caducada");
    assert.equal(abrirPropuestas({ dir: m.bitacora }).leer(monto.id).propuesta.estado, "pendiente");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("la pantalla del asesor trae las instrucciones de la junta del CFO, sin comandos", () => {
  const instrucciones = instruccionesDelCFO();
  const estado = { version: VERSION_APP, pagina: "asesor-propuestas", propuestas: [], junta: { nombre: NOMBRE_DEL_PROYECTO, instrucciones, sobres: PASOS_DE_LA_JUNTA.length }, simulacion: null, acuse: null, huecos: [] };
  assert.deepEqual(validarEstado(estado), []);
  assert.deepEqual(validarEstado({ ...estado, junta: { nombre: 1 } }), ["asesor-propuestas.junta:forma"]);
  const html = paginaPropuestasAsesor(estado);
  assert.ok(html.includes(instrucciones.split("\n")[0]));
  assert.match(html, new RegExp(`${PASOS_DE_LA_JUNTA.length} sobres de los 150`));
  assert.deepEqual(juzgarPagina(html), []);
});
