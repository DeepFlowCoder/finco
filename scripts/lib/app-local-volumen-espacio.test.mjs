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
const h = hogarContador({ base });
const ctx = () => ({
  rutas: { db: h.libro, sesiones: join(h.raiz, "s.jsonl"), local: join(h.raiz, "local.json"), store: join(h.raiz, "recl.json"), sesion: join(h.raiz, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
  hoy: "2026-01-20", apagar() {}, raiz: h.raiz,
});
const ver = async (consulta) => {
  const r = await manejar({ metodo: "GET", ruta: RUTAS.registro, consulta, cuerpo: {}, ctx: ctx() });
  assert.equal(r.codigo, 200);
  return String(r.cuerpo);
};
const arbol = (dir, raiz = h.raiz) => readdirSync(dir).sort().flatMap((nombre) => {
  const ruta = join(dir, nombre);
  const t = lstatSync(ruta);
  return [[relative(raiz, ruta), t.mode, t.size, t.mtimeMs, t.ino], ...(t.isDirectory() ? arbol(ruta, raiz) : [])];
});

/** What the click puts in the temporary folder `tmp`: every name that appears there, even one removed before the response comes back. The household sits inside it, because under `node --test` the ledger must be under the temporary folder. */
async function conVigilanciaDeTemporales(tmp, fn) {
  const antes = process.env.TMPDIR;
  const vistos = new Set();
  const w = watch(tmp, (_, nombre) => { if (nombre) vistos.add(nombre); });
  process.env.TMPDIR = tmp;
  try { await fn(); await new Promise((ok) => setTimeout(ok, 150)); } finally { w.close(); if (antes === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = antes; }
  return [...vistos];
}

test("«Tus datos» offers the check, and following it reports the verdict without changing the install", async () => {
  const sin = await ver({});
  assert.match(sin, /<a class="reg-volver" href="\/registro\?volumen=comprobar#tus-datos">Comprobar si cabe en el volumen cifrado<\/a>/);
  assert.doesNotMatch(sin, /data-volumen=/, "nothing is measured until the person asks");
  const antes = arbol(h.raiz);
  const con = await ver({ volumen: "comprobar" });
  assert.match(con, /data-volumen="cabe"[^>]*>Tu hogar cabe en el volumen cifrado: \d+ archivos, [\d.]+ (KB|MB) \(con margen, 256\.\d MB\) de 64\.0 GB del volumen, y el disco tiene [\d.]+ (MB|GB) libres\. No moví, copié ni borré nada\./);
  assert.deepEqual(arbol(h.raiz), antes);
});

test("on a household with a ledger and no accounts the check copies nothing, not even to a temporary folder that is gone by the end", async () => {
  const tmp = mkdtempSync(join(base, "tmp-"));
  const vacio = join(tmp, "casa");
  mkdirSync(vacio);
  const db = openLedger(join(vacio, LIBRO));
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.close();
  mkdirSync(join(vacio, "antes-de-importar"));
  writeFileSync(join(vacio, "antes-de-importar", "respaldo.zip"), Buffer.alloc(3000, 7));
  const vista = async (consulta) => {
    const c = { ...ctx(), raiz: vacio, rutas: { ...ctx().rutas, db: join(vacio, LIBRO) } };
    const r = await manejar({ metodo: "GET", ruta: RUTAS.registro, consulta, cuerpo: {}, ctx: c });
    assert.equal(r.codigo, 200);
    return String(r.cuerpo);
  };
  const ordinaria = await conVigilanciaDeTemporales(tmp, () => vista({}));
  assert.ok(ordinaria.some((nombre) => nombre.startsWith("finco-importar-")), "control: the ordinary welcome does copy the ledger to a temporary folder, and the watcher sees it");
  const antes = arbol(vacio, vacio);
  let pagina = "";
  const temporales = await conVigilanciaDeTemporales(tmp, async () => { pagina = await vista({ volumen: "comprobar" }); });
  assert.deepEqual(temporales, []);
  assert.match(pagina, /data-volumen="cabe"/);
  assert.deepEqual(arbol(vacio, vacio), antes);
});
