// «Lo que hizo tu CFO» en «Tu semana» y su botón «Deshacer» (FIC-91, §1-D2 enmendado, FC-Entry 064).
// Hogar sintético (tests/fixtures/tablero-hogar) en un temporal; la bitácora del CFO es la de descarte.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = mkdtempSync(join(tmpdir(), "cfo-tablero-"));
process.env.FC_CANDADOS_RAIZ = join(BASE, "candados");
process.env.FC_REGISTRO_ESCRITURA = join(BASE, "invocaciones.log");
after(() => rmSync(BASE, { recursive: true, force: true }));

import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { CLASES_POR_RUTA } from "./rutas-hogar.mjs";
import { localVacio, } from "./categorizacion-local.mjs";
import { textoDeJson } from "./acciones/json-privado.mjs";
import { entradaEncadenada, huellaDeRegla } from "./cfo-actos.mjs";
import { leerHistorial } from "./cfo-disco.mjs";
import { fechaLarga } from "./fecha-palabras.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REGLA = { texto: "zorvex", categoria: "gasto.restaurantes", lado: "cargo", instituciones: ["bbva"], declarada_en: HOY };

async function hogar({ inicio = `${HOY}T13:00:00.000Z` } = {}) {
  const dir = mkdtempSync(join(BASE, "h-"));
  await sembrarHogar(join(dir, "l.sqlite"), { raiz: RAIZ, variante: "categorias" });
  const rutas = { db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") };
  writeFileSync(rutas.local, textoDeJson({ ...localVacio(), reglas: [REGLA] }));
  const entrada = entradaEncadenada(null, { acto: "regla", inicio, ref: { huella: huellaDeRegla(REGLA), categoria: REGLA.categoria } });
  writeFileSync(join(dir, "cfo-historial.jsonl"), `${JSON.stringify(entrada)}\n`);
  const ctx = { rutas, raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {} };
  return { dir, rutas, p: (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, cuerpo, consulta: {}, ctx }) };
}

test("«Tu semana» dice lo que hizo el CFO y «Deshacer» quita la regla, lo anota y no se repite", async () => {
  const { dir, rutas, p } = await hogar();
  const g = await p("GET", RUTAS.semana);
  assert.equal(g.codigo, 200, g.cuerpo.slice(0, 300));
  assert.match(g.cuerpo, /data-cfo-acto="1" data-estado="hecho"/);
  assert.match(g.cuerpo, /Volvió regla la categoría «Restaurantes»/);
  const antes = readFileSync(rutas.local, "utf8");
  const r = await p("POST", RUTAS.semanaDeshacerGuardar, { n: "1" });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  assert.match(r.cuerpo, /✓ Deshecho/);
  assert.deepEqual(JSON.parse(readFileSync(rutas.local, "utf8")).reglas, []);
  assert.notEqual(readFileSync(rutas.local, "utf8"), antes);
  const h = leerHistorial(join(dir, "cfo-historial.jsonl"));
  assert.equal(h.ok, true);
  assert.deepEqual(h.entradas.map((e) => [e.acto, e.por]), [["regla", "cfo"], ["deshacer", "capitan"]]);
  assert.match((await p("GET", RUTAS.semana)).cuerpo, /data-cfo-acto="1" data-estado="deshecho"/);
  const otra = await p("POST", RUTAS.semanaDeshacerGuardar, { n: "1" });
  assert.match(otra.cuerpo, /no se pudo deshacer/);
});

test("deshacer un acto que no existe o con un número torcido no cambia nada", async () => {
  const { dir, rutas, p } = await hogar();
  const antes = readFileSync(rutas.local, "utf8"), hist = readFileSync(join(dir, "cfo-historial.jsonl"), "utf8");
  for (const n of ["9", "0", "-1", "1 OR 1", ""]) assert.match((await p("POST", RUTAS.semanaDeshacerGuardar, { n })).cuerpo, /no se pudo deshacer/, n);
  assert.equal(readFileSync(rutas.local, "utf8"), antes);
  assert.equal(readFileSync(join(dir, "cfo-historial.jsonl"), "utf8"), hist);
});

test("una bitácora manipulada no se dibuja: la pantalla lo dice y «Deshacer» se niega", async () => {
  const { dir, p } = await hogar();
  const ruta = join(dir, "cfo-historial.jsonl");
  writeFileSync(ruta, readFileSync(ruta, "utf8").replace("gasto.restaurantes", "gasto.otra-cosa"));
  const g = await p("GET", RUTAS.semana);
  assert.match(g.cuerpo, /El historial del CFO no se pudo verificar/);
  assert.doesNotMatch(g.cuerpo, /data-cfo-acto/);
  assert.match((await p("POST", RUTAS.semanaDeshacerGuardar, { n: "1" })).cuerpo, /no se pudo deshacer/);
});

test("sin bitácora del CFO «Tu semana» no dibuja la sección, y desde el teléfono «Deshacer» es sólo del capitán", async () => {
  const { dir, p } = await hogar();
  rmSync(join(dir, "cfo-historial.jsonl"));
  assert.equal(existsSync(join(dir, "cfo-historial.jsonl")), false);
  assert.doesNotMatch((await p("GET", RUTAS.semana)).cuerpo, /Lo que hizo tu CFO/);
  assert.equal(CLASES_POR_RUTA[`POST ${RUTAS.semanaDeshacerGuardar}`], "solo-capitan");
});

test("«Tu semana» fecha el acto con el día LOCAL: de noche en la Ciudad de México no es mañana", async () => {
  const antes = process.env.TZ;
  process.env.TZ = "America/Mexico_City";
  try {
    // 03:30 UTC del día de HOY son las 21:30 del día anterior en México (sin horario de verano desde 2022).
    const { p } = await hogar({ inicio: `${HOY}T03:30:00.000Z` });
    const local = new Date(Date.parse(`${HOY}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
    const g = await p("GET", RUTAS.semana);
    assert.equal(g.codigo, 200, g.cuerpo.slice(0, 300));
    const fila = g.cuerpo.match(/data-cfo-acto="1"[\s\S]*?<\/li>/)[0];
    assert.ok(fila.includes(`title="${fechaLarga(local)}"`), `el acto sale con el día local ${local}`);
  } finally { if (antes === undefined) delete process.env.TZ; else process.env.TZ = antes; }
});
