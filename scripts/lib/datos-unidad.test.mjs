// «Tus datos» on a household that lives in a generation behind a pointer (SCR-849 §6, on top of FC-Entry 088): the export
// reads the generation, the import replaces it as a whole with one rename of the pointer and puts the old one back if
// that fails, and what stays with the installation is never touched. Synthetic data only.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { openLedger, migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { LIBRO } from "./datos-hogar.mjs";
import { abrirZip } from "./datos-zip.mjs";
import { exportarDatos } from "./datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen } from "./datos-importar.mjs";
import { leerPuntero, migrarHogar, raizHogar } from "./hogar-unidad.mjs";
import { leerImportacion } from "./acciones/datos.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { listarPuntos } from "./restauracion-disco.mjs";

process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "datos-unidad-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));
const base = mkdtempSync(join(tmpdir(), "datos-unidad-"));
after(() => rmSync(base, { recursive: true, force: true }));
const AHORA = new Date("2026-12-15T18:00:00Z");
const sha = (b) => createHash("sha256").update(b).digest("hex");
let n = 0;
const carpeta = (nombre) => { const d = join(base, `${nombre}-${n++}`); mkdirSync(d, { recursive: true }); return d; };
const poner = (p, texto) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, texto, { mode: 0o600 }); };
const importa = (o) => importarDatos({ ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: o.origen, raiz: o.raiz }).sello, ...o });

/** A household with one ledger table whose rows say which household it is, and the state that belongs to the installation. */
function hogar(nombre, marca) {
  const raiz = carpeta(nombre);
  const db = openLedger(join(raiz, LIBRO));
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.exec("CREATE TABLE prueba_sintetica (marca TEXT)");
  for (let i = 0; i < 3; i++) db.prepare("INSERT INTO prueba_sintetica VALUES (?)").run(`${marca}-${i}`);
  db.close();
  poner(join(raiz, "data/presupuesto.json"), `{"de":"${marca}"}`);
  poner(join(raiz, "config/preferencias.json"), `{"de":"${marca}"}`);
  poner(join(raiz, "output/reporte.txt"), `reporte de ${marca}\n`);
  poner(join(raiz, "data/tablero/sesiones.json"), "sesion-de-este-aparato");
  poner(join(raiz, "data/asesor/clave"), "clave-de-este-aparato");
  poner(join(raiz, "data/version-instalada.json"), '{"actual":{"version":"v1.6"},"anterior":null}');
  return raiz;
}
const enUnidad = (nombre, marca) => { const r = hogar(nombre, marca); migrarHogar(r); return r; };
const filas = (raiz) => { const d = new DatabaseSync(join(raizHogar(raiz), LIBRO), { readOnly: true }); try { return d.prepare("SELECT marca FROM prueba_sintetica ORDER BY rowid").all().map((f) => f.marca); } finally { d.close(); } };
const archivos = (dir) => new Map(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [join(e.parentPath, e.name).slice(dir.length), sha(readFileSync(join(e.parentPath, e.name)))]));
const propias = (raiz) => archivos(join(raiz, "data"));
const sinTemporales = (raiz) => assert.deepEqual(readdirSync(raiz).filter((f) => f.startsWith(".finco-")), []);

async function zipDe(raiz) {
  const zip = join(carpeta("salida"), "origen.zip");
  await exportarDatos({ raiz, destino: zip, ahora: AHORA });
  return zip;
}

test("a unit household exports its own generation and leaves the installation's state out", async () => {
  const o = enUnidad("origen", "origen");
  const zip = await zipDe(o);
  const z = abrirZip(zip);
  const nombres = z.entradas.map((e) => e.nombre);
  z.cerrar();
  assert.ok(nombres.includes("data/presupuesto.json") && nombres.includes("config/preferencias.json") && nombres.includes(LIBRO));
  assert.ok(!nombres.some((r) => r.startsWith("data/tablero") || r.startsWith("data/asesor") || r === "data/version-instalada.json"));
  assert.ok(!nombres.some((r) => r.startsWith("hogares/")));
});

test("importing into a unit household flips the pointer once, keeps the installation's state and keeps the old generation", async () => {
  const o = enUnidad("origen", "origen");
  const zip = await zipDe(o);
  const v = enUnidad("vivo", "vivo");
  const viejo = leerPuntero(v);
  const propiasAntes = propias(v);
  const r = await importa({ origen: zip, raiz: v });
  assert.equal(r.texto, "4 archivos, iguales al .zip");
  assert.notEqual(leerPuntero(v), viejo);
  assert.deepEqual(filas(v), ["origen-0", "origen-1", "origen-2"]);
  assert.equal(readFileSync(join(raizHogar(v), "data/presupuesto.json"), "utf8"), '{"de":"origen"}');
  assert.deepEqual(readdirSync(join(v, "hogares")).sort(), [leerPuntero(v), viejo].sort(), "the earlier household stays until the person deletes it");
  for (const [ruta, huella] of propiasAntes) if (!ruta.startsWith("/base_datos") && ruta !== "/presupuesto.json") assert.equal(propias(v).get(ruta), huella, `${ruta} stayed`);
  const nueva = archivos(raizHogar(v));
  assert.ok(![...nueva.keys()].some((r) => r.startsWith("/data/tablero") || r.startsWith("/data/asesor") || r === "/data/version-instalada.json"), "nothing of the installation is in the new generation");
  assert.ok(readdirSync(join(v, "antes-de-importar")).some((f) => f.endsWith(".zip")));
  assert.equal(leerImportacion(v).archivos, r.archivos);
  sinTemporales(v);
});

test("an import that fails before the pointer changes leaves the old household in force and no restore point", async () => {
  const zip = await zipDe(enUnidad("origen", "origen"));
  const v = enUnidad("vivo", "vivo");
  const viejo = leerPuntero(v);
  const antes = archivos(join(v, "hogares", viejo));
  await assert.rejects(importa({ origen: zip, raiz: v, ganchos: { alCambiar: (p) => { if (p === "antes-del-puntero") throw new Error("falla simulada"); } } }), { codigo: "datos-cambio-fallido" });
  assert.equal(leerPuntero(v), viejo);
  assert.ok(readdirSync(join(v, "hogares")).includes(viejo));
  assert.deepEqual(archivos(join(v, "hogares", viejo)), antes);
  assert.deepEqual(filas(v), ["vivo-0", "vivo-1", "vivo-2"]);
  assert.deepEqual(listarPuntos({ raizDatos: join(v, "data") }), [], "no restore point of a ledger that was never installed");
  sinTemporales(v);
});

test("a writer that kept the path of the replaced generation is refused instead of writing where nobody reads", async () => {
  const zip = await zipDe(enUnidad("origen", "origen"));
  const v = enUnidad("vivo", "vivo");
  const viejo = join(v, "hogares", leerPuntero(v), "data/presupuesto.json");
  await importa({ origen: zip, raiz: v });
  assert.throws(() => tomarCandados([viejo], { quien: "titular", dispositivo: "mac", via: "terminal", acto: "prueba", entidad: "modelo" }), { codigo: "hogar-migrado" });
  const vigente = join(raizHogar(v), "data/presupuesto.json");
  tomarCandados([vigente], { quien: "titular", dispositivo: "mac", via: "terminal", acto: "prueba", entidad: "modelo" }).liberar();
});

test("importing into an install that still keeps its three folders makes it a unit first, then replaces it with one pointer change", async () => {
  const zip = await zipDe(enUnidad("origen", "origen"));
  const v = hogar("vivo", "vivo");
  assert.equal(leerPuntero(v), null);
  await importa({ origen: zip, raiz: v });
  assert.ok(leerPuntero(v), "the install now has a pointer");
  assert.equal(readdirSync(join(v, "hogares")).length, 2, "the migrated household and the imported one are both kept");
  assert.deepEqual(filas(v), ["origen-0", "origen-1", "origen-2"]);
  assert.ok(!existsSync(join(v, "config")) && !existsSync(join(v, "output")), "no household folder is left beside the unit");
  assert.equal(readFileSync(join(v, "data/tablero/sesiones.json"), "utf8"), "sesion-de-este-aparato");
});

test("an origin inside the household that finco already uses is refused, in a generation too", async () => {
  const v = enUnidad("vivo", "vivo");
  await assert.rejects(async () => inspeccionarOrigen({ origen: join(raizHogar(v)), raiz: v }), { codigo: "datos-origen-dentro" });
  await assert.rejects(async () => inspeccionarOrigen({ origen: join(raizHogar(v), "data"), raiz: v }), { codigo: "datos-origen-dentro" });
  assert.ok(existsSync(join(v, "hogares")));
});

test("an import refused for a stale seal leaves an install without a pointer exactly as it was", async () => {
  const zip = await zipDe(enUnidad("origen", "origen"));
  const v = hogar("vivo", "vivo");
  const antes = propias(v);
  await assert.rejects(importarDatos({ origen: zip, raiz: v, sello: "0".repeat(64), ahora: AHORA, comprobarApp: () => {} }), { codigo: "datos-cambio-origen" });
  assert.equal(leerPuntero(v), null, "finco must not refuse older versions because of an import that changed nothing");
  assert.ok(!existsSync(join(v, "hogares")));
  assert.deepEqual(propias(v), antes);
  assert.deepEqual(filas(v), ["vivo-0", "vivo-1", "vivo-2"]);
});
