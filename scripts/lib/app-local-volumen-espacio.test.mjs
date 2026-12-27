// Intent: «Tu registro» › «Tus datos» offers «Comprobar si cabe en el volumen cifrado». Following it reports a verdict from file metadata
// and the free space, leaves the whole install exactly as it was, and copies nothing, not even to a temporary folder that is gone before
// the answer comes back. On a phone the same query does nothing. Invented households only.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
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
const arbol = (dir) => readdirSync(dir).sort().flatMap((nombre) => {
  const ruta = join(dir, nombre);
  const t = lstatSync(ruta);
  return [[relative(h.raiz, ruta), t.mode, t.size, t.mtimeMs, t.ino], ...(t.isDirectory() ? arbol(ruta) : [])];
});

test("«Tus datos» offers the check, and following it reports the verdict without changing the install", async () => {
  const sin = await ver({});
  assert.match(sin, /<a class="reg-volver" href="\/registro\?volumen=comprobar#tus-datos">Comprobar si cabe en el volumen cifrado<\/a>/);
  assert.doesNotMatch(sin, /data-volumen=/, "nothing is measured until the person asks");
  const antes = arbol(h.raiz);
  const con = await ver({ volumen: "comprobar" });
  assert.match(con, /data-volumen="cabe"[^>]*>Tu hogar cabe en el volumen cifrado: \d+ archivos, [\d.]+ (KB|MB) \(con margen, 256\.\d MB\) de 64\.0 GB del volumen, y el disco tiene [\d.]+ (MB|GB) libres\. No moví, copié ni borré nada\./);
  assert.deepEqual(arbol(h.raiz), antes);
});
