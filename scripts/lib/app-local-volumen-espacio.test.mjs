// Intent: «Tu registro» › «Tus datos» offers «Comprobar si cabe en el volumen cifrado». Following it reports a verdict from file metadata
// and the free space, leaves the whole install exactly as it was, and copies nothing, not even to a temporary folder that is gone before
// the answer comes back. On a phone the same query does nothing. Invented households only.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { LIBRO } from "./datos-hogar.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { migrate, openLedger } from "./ledger.mjs";
import { hogarContador } from "../../tests/herramientas/hogar-contador.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const base = mkdtempSync(join(tmpdir(), "volumen-espacio-app-"));
after(() => rmSync(base, { recursive: true, force: true }));
const RUTAS_DE = (raiz, db) => ({ db, sesiones: join(raiz, "s.jsonl"), local: join(raiz, "local.json"), store: join(raiz, "recl.json"), sesion: join(raiz, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") });
const ver = async (raiz, db, consulta, extra = {}, metodo = "GET") => {
  const r = await manejar({ metodo, ruta: RUTAS.registro, consulta, cuerpo: {}, ctx: { rutas: RUTAS_DE(raiz, db), hoy: "2026-01-20", apagar() {}, raiz, ...extra } });
  assert.equal(r.codigo, 200);
  return String(r.cuerpo);
};
const arbol = (dir, raiz) => readdirSync(dir).sort().flatMap((nombre) => {
  const ruta = join(dir, nombre);
  const t = lstatSync(ruta);
  return [[relative(raiz, ruta), t.mode, t.size, t.mtimeMs, t.ino], ...(t.isDirectory() ? arbol(ruta, raiz) : [])];
});
// What the free disk of whoever runs the test is: the verdict is «cabe» or, on a nearly full disk, «no-cabe-en-el-disco»; both are counted the same way.
const VEREDICTO = /data-volumen="(cabe|no-cabe-en-el-disco)"[^>]*>(Tu hogar cabe en el volumen cifrado|El disco no tiene espacio para copiar tu hogar al volumen cifrado): /;

/** What the click puts in the temporary folder `tmp`: every name that appears there, even one removed before the response comes back. The household sits inside it, because under `node --test` the ledger must be under the temporary folder. */
async function conVigilanciaDeTemporales(tmp, fn) {
  const antes = process.env.TMPDIR;
  const vistos = new Set();
  const w = watch(tmp, (_, nombre) => { if (nombre) vistos.add(nombre); });
  process.env.TMPDIR = tmp;
  try { await fn(); await new Promise((ok) => setTimeout(ok, 150)); } finally { w.close(); if (antes === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = antes; }
  return [...vistos];
}

test("on a household with accounts, following the check reports a verdict, changes nothing and copies nothing", async () => {
  const tmp = mkdtempSync(join(base, "tmp-"));
  const h = hogarContador({ base: tmp });
  const sin = await ver(h.raiz, h.libro, {});
  assert.match(sin, /<a class="reg-volver" href="\/registro\?volumen=comprobar#tus-datos">Comprobar si cabe en el volumen cifrado<\/a>/);
  assert.doesNotMatch(sin, /data-volumen=/, "nothing is measured until the person asks");
  const antes = arbol(h.raiz, h.raiz);
  let pagina = "";
  const temporales = await conVigilanciaDeTemporales(tmp, async () => { pagina = await ver(h.raiz, h.libro, { volumen: "comprobar" }); });
  assert.deepEqual(temporales, []);
  assert.match(pagina, VEREDICTO);
  assert.match(pagina, /\d+ archivos|necesita [\d.]+ (KB|MB|GB) libres/);
  assert.match(pagina, /No moví, copié ni borré nada\./);
  assert.deepEqual(arbol(h.raiz, h.raiz), antes);
});

test("on a household with a ledger and no accounts the check copies nothing, and the ordinary welcome still does", async () => {
  const tmp = mkdtempSync(join(base, "tmp-"));
  const vacio = join(tmp, "casa");
  mkdirSync(vacio);
  const db = openLedger(join(vacio, LIBRO));
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.close();
  mkdirSync(join(vacio, "antes-de-importar"));
  writeFileSync(join(vacio, "antes-de-importar", "respaldo.zip"), Buffer.alloc(3000, 7));
  const vista = (consulta, extra) => ver(vacio, join(vacio, LIBRO), consulta, extra);
  const ordinaria = await conVigilanciaDeTemporales(tmp, () => vista({}));
  assert.ok(ordinaria.some((nombre) => nombre.startsWith("finco-importar-")), "control: the ordinary welcome copies the ledger to a temporary folder, and the watcher sees it");
  const antes = arbol(vacio, vacio);
  let pagina = "";
  const temporales = await conVigilanciaDeTemporales(tmp, async () => { pagina = await vista({ volumen: "comprobar" }); });
  assert.deepEqual(temporales, []);
  assert.match(pagina, VEREDICTO);
  assert.deepEqual(arbol(vacio, vacio), antes);
});

test("on a phone the query measures nothing and the welcome is the ordinary one", async () => {
  const tmp = mkdtempSync(join(base, "tmp-"));
  const vacio = join(tmp, "casa");
  mkdirSync(vacio);
  const db = openLedger(join(vacio, LIBRO));
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.close();
  let pagina = "";
  const temporales = await conVigilanciaDeTemporales(tmp, async () => { pagina = await ver(vacio, join(vacio, LIBRO), { volumen: "comprobar" }, { via: "hogar" }); });
  assert.doesNotMatch(pagina, /data-volumen=|Comprobar si cabe/);
  assert.ok(temporales.some((nombre) => nombre.startsWith("finco-importar-")), "the phone's page still decides «empty» as it always did");
});

test("a POST to the same page carries no check: no verdict, and the welcome is the ordinary one", async () => {
  const tmp = mkdtempSync(join(base, "tmp-"));
  const vacio = join(tmp, "casa");
  mkdirSync(vacio);
  const db = openLedger(join(vacio, LIBRO));
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.close();
  let pagina = "";
  const temporales = await conVigilanciaDeTemporales(tmp, async () => { pagina = await ver(vacio, join(vacio, LIBRO), { volumen: "comprobar" }, {}, "POST"); });
  assert.doesNotMatch(pagina, /data-volumen=/);
  assert.ok(temporales.some((nombre) => nombre.startsWith("finco-importar-")), "the welcome decides «empty» as it always did");
});
