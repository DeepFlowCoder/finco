// Intent: «Exportar mis datos» writes one plain zip of data/, config/ and output/ with a fingerprint list and
// rereads it; «Importar una carpeta o un .zip» refuses what is unsafe BEFORE writing, swaps the household by
// rename, puts the old one back if the swap fails and migrates an older ledger with a restore point
// (SCR-560, task goal items 2 to 9). Synthetic households only; no real data.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

// A lock root of this file's own: the captain's real one stays untouched.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "datos-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { openLedger, migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { listarPuntos, verificarPunto } from "./restauracion-disco.mjs";
import { escribirZip, abrirZip, S_IFLNK } from "./datos-zip.mjs";
import { carpetaSincronizada, excluida, perfilesAprendidos, FORMATO, LIBRO, MANIFIESTO } from "./datos-hogar.mjs";
import { exportarDatos, nombreDelZip } from "./datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen, juzgarNombre } from "./datos-importar.mjs";
import { leerImportacion } from "./acciones/datos.mjs";
import { paginaRegistro, panelDeDatos } from "./app-local/pantallas/registro.mjs";
import { juzgarPagina } from "./lenguaje-claro.mjs";

const base = mkdtempSync(join(tmpdir(), "datos-"));
after(() => rmSync(base, { recursive: true, force: true }));
const AHORA = new Date("2026-12-14T18:00:00Z");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const sinApp = () => {};
let n = 0;
const carpeta = (nombre) => { const d = join(base, `${nombre}-${n++}`); mkdirSync(d, { recursive: true }); return d; };
const poner = (p, texto, modo = 0o600) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, texto, { mode: modo }); };

/** Everything under data/config/output (excluded files too) as path → sha256: «the household did not change». */
function foto(raiz) {
  const m = new Map();
  for (const t of ["data", "config", "output", "antes-de-importar"]) {
    if (!existsSync(join(raiz, t))) continue;
    for (const e of readdirSync(join(raiz, t), { recursive: true, withFileTypes: true })) {
      const p = join(e.parentPath, e.name);
      if (e.isFile()) m.set(p.slice(raiz.length), sha(readFileSync(p)));
    }
  }
  return m;
}
const sinTemporales = (raiz) => assert.deepEqual(readdirSync(raiz).filter((f) => f.startsWith(".finco-")), []);

/** A synthetic household. `hasta` stops the ledger's migrations early to stand for an older finco. */
function hogar({ nombre = "hogar", hasta = null, filas = 3, conWal = false } = {}) {
  const raiz = carpeta(nombre);
  const db = openLedger(join(raiz, LIBRO));
  if (hasta) {
    const dir = mkdtempSync(join(base, "migraciones-"));
    for (const f of readdirSync(MIGRACIONES_DEL_CODIGO).filter((x) => x.endsWith(".sql")).sort().slice(0, hasta)) cpSync(join(MIGRACIONES_DEL_CODIGO, f), join(dir, f));
    migrate(db, dir);
  } else migrate(db, MIGRACIONES_DEL_CODIGO);
  db.exec("CREATE TABLE prueba_sintetica (marca TEXT)");
  for (let i = 0; i < filas; i++) db.prepare("INSERT INTO prueba_sintetica VALUES (?)").run(`fila-${i}`);
  if (conWal) db.exec("PRAGMA wal_autocheckpoint=0; PRAGMA journal_mode=WAL; INSERT INTO prueba_sintetica VALUES ('solo-en-el-wal')");
  poner(join(raiz, "data/presupuesto.json"), '{"sintetico":true}');
  poner(join(raiz, "data/estados_cuenta/banco-inventado/2026-01.pdf"), Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 1, 2, 3, 255]));
  poner(join(raiz, "config/preferencias.json"), '{"sintetico":1}');
  poner(join(raiz, "output/reporte.txt"), "reporte sintético\n".repeat(50));
  // What stays with this installation:
  poner(join(raiz, "data/tablero/sesiones.json"), "sesion-de-este-aparato");
  poner(join(raiz, "data/asesor/clave"), "clave-de-este-aparato");
  poner(join(raiz, "data/version-instalada.json"), "registro-de-este-aparato");
  poner(join(raiz, "data/invocaciones-escritura.log"), "bitacora");
  return { raiz, db };
}
const cerrar = (h) => h.db.close();
const librosIguales = (a, b) => {
  const x = new DatabaseSync(a, { readOnly: true }), y = new DatabaseSync(b, { readOnly: true });
  try { return JSON.stringify(x.prepare("SELECT marca FROM prueba_sintetica ORDER BY rowid").all()) === JSON.stringify(y.prepare("SELECT marca FROM prueba_sintetica ORDER BY rowid").all()); } finally { x.close(); y.close(); }
};

/** Writes a zip the way the export does, from `{ruta: texto}`, with its fingerprint list; `retocar` can break the list. */
function zipDe(destino, archivos, { manifiesto = {}, extras = [] } = {}) {
  const lista = Object.entries(archivos).map(([ruta, bytes]) => ({ ruta, bytes: Buffer.from(bytes) }));
  const m = { formato: FORMATO, finco: { version: "v1.5" }, libro: null, creado_en: AHORA.toISOString(), archivos: lista.map((a) => ({ ruta: a.ruta, bytes: a.bytes.length, sha256: sha(a.bytes) })), ...manifiesto };
  escribirZip(destino, [
    { nombre: MANIFIESTO, bytes: Buffer.from(JSON.stringify(m)), modo: 0o644, mtimeMs: AHORA.getTime() },
    ...lista.map((a) => ({ nombre: a.ruta, bytes: a.bytes, modo: 0o600, mtimeMs: AHORA.getTime() })),
    ...extras,
  ]);
  return destino;
}

// ── round trip ─────────────────────────────────────────────────────────────────────────────────

test("export then import into an empty home gives the same files, and both ends say «iguales»", async () => {
  const h = hogar({ nombre: "origen" });
  const zip = join(carpeta("salida"), nombreDelZip("2026-12-14"));
  const e = await exportarDatos({ raiz: h.raiz, destino: zip, ahora: AHORA });
  cerrar(h);
  assert.equal(nombreDelZip("2026-12-14"), "finco-datos-2026-12-14.zip");
  assert.equal(e.texto, `${e.archivos} archivos, iguales a tu libro`);
  assert.equal(e.igualesAlLibro, true);

  const z = abrirZip(zip);
  const manifiesto = JSON.parse(z.leer(z.entradas.find((x) => x.nombre === MANIFIESTO)).toString());
  const nombres = z.entradas.map((x) => x.nombre);
  z.cerrar();
  assert.equal(manifiesto.formato, 1);
  assert.deepEqual(manifiesto.archivos.map((a) => Object.keys(a)), manifiesto.archivos.map(() => ["ruta", "bytes", "sha256"]));
  for (const fuera of ["data/tablero/sesiones.json", "data/asesor/clave", "data/version-instalada.json", "data/invocaciones-escritura.log"]) assert.ok(!nombres.includes(fuera), fuera);
  for (const dentro of [LIBRO, "data/presupuesto.json", "config/preferencias.json", "output/reporte.txt", "data/estados_cuenta/banco-inventado/2026-01.pdf"]) assert.ok(nombres.includes(dentro), dentro);

  const destino = carpeta("destino");
  const antes = foto(destino);
  const r = await importarDatos({ origen: zip, raiz: destino, ahora: AHORA, comprobarApp: sinApp });
  assert.equal(r.texto, `${e.archivos} archivos, iguales al .zip`);
  assert.equal(antes.size, 0);
  for (const f of ["data/presupuesto.json", "config/preferencias.json", "output/reporte.txt", "data/estados_cuenta/banco-inventado/2026-01.pdf"]) {
    assert.equal(sha(readFileSync(join(destino, f))), sha(readFileSync(join(h.raiz, f))), f);
  }
  assert.ok(librosIguales(join(h.raiz, LIBRO), join(destino, LIBRO)));
  assert.ok(!existsSync(join(destino, "data/tablero")), "sessions never travel");
  assert.ok(existsSync(join(destino, "data/ultima-importacion.json")));
  sinTemporales(destino);
});

test("a file that changes between writing the zip and rereading it fails the export's own check", async () => {
  const h = hogar({ nombre: "origen" });
  const destino = join(carpeta("salida"), "x.zip");
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino, ahora: AHORA, antesDeRelear: () => writeFileSync(join(h.raiz, "data/presupuesto.json"), '{"cambio":true}') }), { codigo: "datos-cambio-en-curso" });
  assert.ok(!existsSync(destino), "no half-checked zip is left at the destination");
  cerrar(h);
});

test("the export refuses a destination inside the household, and says when the folder syncs", async () => {
  const h = hogar({ nombre: "origen" });
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino: join(h.raiz, "data", "x.zip") }), { codigo: "datos-destino-dentro" });
  cerrar(h);
  const casa = carpeta("casa");
  mkdirSync(join(casa, "Library/Mobile Documents/com~apple~CloudDocs"), { recursive: true });
  mkdirSync(join(casa, "Library/CloudStorage/Dropbox"), { recursive: true });
  mkdirSync(join(casa, "Documents"), { recursive: true });
  const sin = () => false;
  assert.equal(carpetaSincronizada(join(casa, "Library/Mobile Documents/com~apple~CloudDocs/x.zip"), { casa, iCloudEscritorio: sin }), "iCloud Drive");
  assert.equal(carpetaSincronizada(join(casa, "Library/CloudStorage/Dropbox/x.zip"), { casa, iCloudEscritorio: sin }), "Dropbox");
  assert.equal(carpetaSincronizada(join(casa, "Documents/x.zip"), { casa, iCloudEscritorio: sin }), null);
  assert.match(carpetaSincronizada(join(casa, "Documents/x.zip"), { casa, iCloudEscritorio: () => true }), /iCloud Drive/);
});

test("perfiles.json travels only when it differs from the app's own", () => {
  const raiz = carpeta("perfiles");
  const paquete = carpeta("paquete");
  poner(join(raiz, "perfiles.json"), '{"reglas":1}');
  poner(join(paquete, "Contents/Resources/codigo/perfiles.json"), '{"reglas":1}');
  assert.equal(perfilesAprendidos(raiz, { paquete }), null);
  poner(join(raiz, "perfiles.json"), '{"reglas":2}');
  assert.equal(perfilesAprendidos(raiz, { paquete }).toString(), '{"reglas":2}');
});

// ── rejections: each one says why and writes nothing ────────────────────────────────────────────

async function rechaza(origen, codigo, { raiz = null } = {}) {
  const destino = raiz ?? hogar({ nombre: "vivo" }).raiz;
  const antes = foto(destino);
  assert.throws(() => inspeccionarOrigen({ origen, raiz: destino }), { codigo });
  await assert.rejects(importarDatos({ origen, raiz: destino, ahora: AHORA, comprobarApp: sinApp }), { codigo });
  assert.deepEqual(foto(destino), antes, "the household is byte-identical after a refusal");
  sinTemporales(destino);
}
const LIBRO_SANO = () => { const h = hogar({ nombre: "para-libro" }); const b = readFileSync(join(h.raiz, LIBRO)); cerrar(h); return b; };

test("refuses absolute paths, .. paths and odd names before writing", async () => {
  for (const [nombre, codigo] of [["/etc/finco.txt", "datos-ruta-absoluta"], ["C:/finco.txt", "datos-ruta-absoluta"], ["data/../../fuera.txt", "datos-ruta-fuera"], ["data\\x.txt", "datos-ruta-fuera"]]) {
    const zip = join(carpeta("zips"), "x.zip");
    escribirZip(zip, [{ nombre: "data/a.txt", bytes: Buffer.from("a"), modo: 0o600 }, { nombre, bytes: Buffer.from("b"), modo: 0o600 }]);
    await rechaza(zip, codigo);
  }
  assert.doesNotThrow(() => juzgarNombre("data/ok/a.txt"));
});

test("refuses symlinks and special files in a zip and in a folder", async () => {
  const enlace = join(carpeta("zips"), "enlace.zip");
  escribirZip(enlace, [{ nombre: "data/a.txt", bytes: Buffer.from("a"), modo: 0o600 }, { nombre: "data/b", bytes: Buffer.from("/etc/passwd"), modo: S_IFLNK | 0o777 }]);
  await rechaza(enlace, "datos-enlace");
  const especial = join(carpeta("zips"), "especial.zip");
  escribirZip(especial, [{ nombre: "data/a.txt", bytes: Buffer.from("a"), modo: 0o600 }, { nombre: "data/tuberia", bytes: Buffer.alloc(0), modo: 0o010000 | 0o600 }]);
  await rechaza(especial, "datos-archivo-especial");
  const dir = carpeta("origen-carpeta");
  poner(join(dir, "data/a.txt"), "a");
  symlinkSync("/etc/hosts", join(dir, "data/enlace"));
  await rechaza(dir, "datos-enlace");
});

test("refuses a changed fingerprint, an extra file and a zip that is not a zip", async () => {
  const zip = zipDe(join(carpeta("zips"), "x.zip"), { "data/a.txt": "a" }, { manifiesto: { archivos: [{ ruta: "data/a.txt", bytes: 1, sha256: "0".repeat(64) }] } });
  await rechaza(zip, "datos-huella-distinta");
  const extra = zipDe(join(carpeta("zips"), "y.zip"), { "data/a.txt": "a" }, { extras: [{ nombre: "data/sobra.txt", bytes: Buffer.from("s"), modo: 0o600 }] });
  await rechaza(extra, "datos-huella-distinta");
  const basura = join(carpeta("zips"), "z.zip");
  writeFileSync(basura, "no soy un zip, pero soy largo, muy largo, tan largo como una cabecera");
  await rechaza(basura, "datos-zip-invalido");
});

test("refuses a ledger that fails integrity_check or foreign_key_check, and one newer than the code", async () => {
  const roto = zipDe(join(carpeta("zips"), "roto.zip"), { [LIBRO]: Buffer.from("SQLite format 3\0".padEnd(4096, "x")) });
  await rechaza(roto, "datos-libro-invalido");

  const dir = carpeta("libros");
  const fk = join(dir, "fk.sqlite");
  const d1 = openLedger(fk); d1.exec("PRAGMA foreign_keys=OFF; CREATE TABLE p (id INTEGER PRIMARY KEY); CREATE TABLE c (p INTEGER REFERENCES p(id)); INSERT INTO c VALUES (7)"); d1.close();
  await rechaza(zipDe(join(carpeta("zips"), "fk.zip"), { [LIBRO]: readFileSync(fk) }), "datos-libro-invalido");

  const nuevo = join(dir, "nuevo.sqlite");
  const d2 = openLedger(nuevo); migrate(d2, MIGRACIONES_DEL_CODIGO);
  d2.prepare("INSERT INTO _migraciones (nombre, aplicada_en) VALUES ('9999_del_futuro.sql', 'x')").run(); d2.close();
  await rechaza(zipDe(join(carpeta("zips"), "nuevo.zip"), { [LIBRO]: readFileSync(nuevo) }), "datos-libro-nuevo");
});

test("refuses a format newer than this code and a source with no data/", async () => {
  await rechaza(zipDe(join(carpeta("zips"), "f2.zip"), { "data/a.txt": "a" }, { manifiesto: { formato: FORMATO + 1 } }), "datos-formato-nuevo");
  await rechaza(zipDe(join(carpeta("zips"), "sin.zip"), { "config/a.txt": "a" }), "datos-sin-datos");
});

test("refuses to import the household that is already in use", async () => {
  const h = hogar({ nombre: "vivo" });
  cerrar(h);
  await rechaza(join(h.raiz, "data"), "datos-origen-dentro", { raiz: h.raiz });
});

test("a refusal before writing leaves a usable import: the same source with a fixed list imports", async () => {
  const libro = LIBRO_SANO();
  const zip = zipDe(join(carpeta("zips"), "bueno.zip"), { [LIBRO]: libro, "data/a.txt": "a" });
  const r = await importarDatos({ origen: zip, raiz: carpeta("vacio"), ahora: AHORA, comprobarApp: sinApp });
  assert.equal(r.archivos, 2);
});

// ── the summary shows counts, never contents ────────────────────────────────────────────────────

test("inspecting reports count, bytes, version and the ledger's date, writes nothing and leaks no content", async () => {
  const h = hogar({ nombre: "origen" });
  poner(join(h.raiz, "data/presupuesto.json"), '{"contenido":"CANARIO-SECRETO"}');
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: h.raiz, destino: zip, ahora: AHORA });
  cerrar(h);
  const vivo = hogar({ nombre: "vivo" });
  const antes = foto(vivo.raiz);
  const r = inspeccionarOrigen({ origen: zip, raiz: vivo.raiz });
  assert.deepEqual(foto(vivo.raiz), antes);
  assert.equal(r.origen, "zip");
  assert.equal(r.fecha, AHORA.toISOString());
  assert.equal(r.libro.numero, readdirSync(MIGRACIONES_DEL_CODIGO).filter((x) => x.endsWith(".sql")).sort().at(-1).slice(0, 4));
  assert.equal(r.libro.pendientes, 0);
  assert.ok(r.archivos >= 5 && r.bytes > 0);
  assert.equal(r.enUso.libro, true);
  assert.ok(!JSON.stringify(r).includes("CANARIO"));
  cerrar(vivo);
});

// ── the swap ────────────────────────────────────────────────────────────────────────────────────

test("importing over a home in use saves a zip first, keeps this installation's own files and swaps the rest", async () => {
  const o = hogar({ nombre: "origen", filas: 5 });
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: o.raiz, destino: zip, ahora: AHORA });
  cerrar(o);
  const v = hogar({ nombre: "vivo", filas: 1 });
  poner(join(v.raiz, "data/solo-en-el-viejo.txt"), "viejo");
  cerrar(v);
  const viejo = foto(v.raiz);
  const r = await importarDatos({ origen: zip, raiz: v.raiz, ahora: AHORA, comprobarApp: sinApp });
  assert.ok(r.antes && r.antes.startsWith(join(realpathSync(v.raiz), "antes-de-importar")));
  assert.ok(!existsSync(join(v.raiz, "data/solo-en-el-viejo.txt")));
  assert.equal(readFileSync(join(v.raiz, "data/tablero/sesiones.json"), "utf8"), "sesion-de-este-aparato");
  assert.equal(readFileSync(join(v.raiz, "data/version-instalada.json"), "utf8"), "registro-de-este-aparato");
  assert.ok(librosIguales(join(o.raiz, LIBRO), join(v.raiz, LIBRO)));
  // The saved zip brings the old household back: import it elsewhere and compare.
  const vuelta = carpeta("vuelta");
  await importarDatos({ origen: r.antes, raiz: vuelta, ahora: AHORA, comprobarApp: sinApp });
  assert.equal(readFileSync(join(vuelta, "data/solo-en-el-viejo.txt"), "utf8"), "viejo");
  assert.ok(viejo.has("/data/solo-en-el-viejo.txt"));
  sinTemporales(v.raiz);
});

test("a swap that fails halfway puts every folder back", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: o.raiz, destino: zip, ahora: AHORA });
  cerrar(o);
  for (const paso of ["data-fuera", "data-dentro", "config-fuera", "config-dentro", "output-fuera"]) {
    const v = hogar({ nombre: "vivo" });
    cerrar(v);
    const antes = foto(v.raiz);
    await assert.rejects(importarDatos({ origen: zip, raiz: v.raiz, ahora: AHORA, comprobarApp: sinApp, ganchos: { alCambiar: (p) => { if (p === paso) throw new Error("falla simulada"); } } }), { codigo: "datos-cambio-fallido" }, paso);
    const despues = foto(v.raiz);
    for (const [ruta, huella] of antes) assert.equal(despues.get(ruta), huella, `${paso}: ${ruta} restored`);
    assert.ok(!despues.has("/data/ultima-importacion.json"), `${paso}: nothing of the import stayed`);
    sinTemporales(v.raiz);
  }
});

test("an older ledger (an earlier finco) migrates on import and keeps a restore point of the ledger as it came", async () => {
  const o = hogar({ nombre: "viejo", hasta: 30, filas: 4 });
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: o.raiz, destino: zip, ahora: AHORA });
  cerrar(o);
  const r = inspeccionarOrigen({ origen: zip, raiz: carpeta("vacio") });
  assert.ok(r.libro.pendientes > 0);
  const destino = carpeta("destino");
  const imp = await importarDatos({ origen: zip, raiz: destino, ahora: AHORA, comprobarApp: sinApp });
  assert.ok(imp.migrado && imp.migrado.a > imp.migrado.de);
  const db = new DatabaseSync(join(destino, LIBRO), { readOnly: true });
  try {
    const nombres = db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all().map((x) => x.nombre);
    assert.deepEqual(nombres, readdirSync(MIGRACIONES_DEL_CODIGO).filter((x) => x.endsWith(".sql")).sort());
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM prueba_sintetica").get().n, 4);
  } finally { db.close(); }
  const puntos = listarPuntos({ raizDatos: join(destino, "data") });
  assert.equal(puntos.length, 1);
  assert.ok(puntos[0].ok);
  verificarPunto({ raizDatos: join(destino, "data"), id: puntos[0].id });
  const registro = JSON.parse(readFileSync(join(destino, "data/ultima-importacion.json"), "utf8"));
  assert.deepEqual(registro.migrado, imp.migrado);
});

test("a finco folder with data/ imports, including rows still in the ledger's WAL", async () => {
  const o = hogar({ nombre: "carpeta-finco", conWal: true });
  // The folder is copied while the source's connection is open, as a folder of an app that was not closed.
  const copia = carpeta("copia-de-carpeta");
  cpSync(o.raiz, copia, { recursive: true });
  assert.ok(existsSync(join(copia, `${LIBRO}-wal`)), "the synthetic source really has a WAL");
  cerrar(o);
  const destino = carpeta("destino");
  const r = await importarDatos({ origen: copia, raiz: destino, ahora: AHORA, comprobarApp: sinApp });
  assert.match(r.texto, /archivos, iguales a la carpeta$/);
  const db = new DatabaseSync(join(destino, LIBRO), { readOnly: true });
  try { assert.equal(db.prepare("SELECT COUNT(*) AS n FROM prueba_sintetica WHERE marca='solo-en-el-wal'").get().n, 1); } finally { db.close(); }
  assert.ok(!existsSync(join(destino, "data/asesor/clave")) || readFileSync(join(destino, "data/asesor/clave"), "utf8") !== "clave-de-este-aparato");
  assert.ok(!existsSync(join(destino, `${LIBRO}-wal`)));
});

test("a zip wrapped in one folder (as the Finder makes it) imports", async () => {
  const libro = LIBRO_SANO();
  const zip = join(carpeta("zips"), "finder.zip");
  escribirZip(zip, [
    { nombre: "finco-datos/data/base_datos/ledger.sqlite", bytes: libro, modo: 0o600 },
    { nombre: "finco-datos/data/a.txt", bytes: Buffer.from("a"), modo: 0o600 },
    { nombre: "__MACOSX/finco-datos/data/._a.txt", bytes: Buffer.from("x"), modo: 0o600 },
  ]);
  const r = await importarDatos({ origen: zip, raiz: carpeta("vacio"), ahora: AHORA, comprobarApp: sinApp });
  assert.equal(r.archivos, 2);
});

test("the exclusion list keeps this installation's files out and ordinary data in", () => {
  for (const x of ["data/tablero/sesiones.json", "data/asesor/clave", "data/restauracion/id/manifiesto.json", "data/version-instalada.json", "data/base_datos/ledger.sqlite-wal", "data/x.log", "data/.finco-mudanza-1/a", "data/asesor/bitacora.jsonl", "data/ultima-importacion.json"]) assert.ok(excluida(x), x);
  for (const x of ["data/base_datos/ledger.sqlite", "data/presupuesto.json", "config/preferencias.json", "output/a.html", "data/asesor/propuestas.json"]) assert.ok(!excluida(x), x);
});

test("the zip itself: stored and deflated entries read back, and a damaged byte is caught", () => {
  const zip = join(carpeta("zips"), "z.zip");
  const grande = Buffer.from("abc".repeat(1000));
  escribirZip(zip, [{ nombre: "a.txt", bytes: grande, modo: 0o644 }, { nombre: "b.bin", bytes: Buffer.from([1, 2, 3]), modo: 0o600 }, { nombre: "vacio.txt", bytes: Buffer.alloc(0), modo: 0o600 }]);
  const z = abrirZip(zip);
  assert.deepEqual(z.entradas.map((e) => e.metodo), [8, 0, 0]);
  assert.deepEqual(z.leer(z.entradas[0]), grande);
  assert.equal(z.leer(z.entradas[2]).length, 0);
  z.cerrar();
  const bytes = readFileSync(zip);
  bytes[bytes.indexOf(Buffer.from([1, 2, 3]))] = 9;
  writeFileSync(zip, bytes);
  const d = abrirZip(zip);
  assert.throws(() => d.leer(d.entradas[1]), { codigo: "zip-invalido" });
  d.cerrar();
  assert.ok(lstatSync(zip).isFile());
});

// ── the screens: Tus datos and the welcome ──────────────────────────────────────────────────────

const estadoVacio = (datos) => ({ fichas: { prestamo: [], tarjeta: [], cuenta: [] }, retiradas: { tarjeta: [], prestamo: [] }, ...(datos ? { datos } : {}) });

test("Tu registro offers Exportar, Importar and, when empty, «Ya tengo datos de finco»; a phone gets none of it", () => {
  const mac = paginaRegistro(estadoVacio({ importacion: null }));
  for (const t of ['href="finco-ventana:exportar">Exportar mis datos<', 'href="finco-ventana:importar">Importar una carpeta o un .zip<', 'href="finco-ventana:importar">Ya tengo datos de finco<']) assert.ok(mac.includes(t), t);
  const telefono = paginaRegistro(estadoVacio(null));
  assert.ok(!telefono.includes("finco-ventana:"), "the links belong to the Mac window only");
  assert.deepEqual(juzgarPagina(mac), []);
});

test("after an import Tu registro says «N archivos, iguales al .zip» and «Lo que falta»", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: o.raiz, destino: zip, ahora: AHORA });
  cerrar(o);
  const destino = carpeta("destino");
  const r = await importarDatos({ origen: zip, raiz: destino, ahora: AHORA, comprobarApp: sinApp });
  const registro = leerImportacion(destino);
  assert.equal(registro.archivos, r.archivos);
  const html = panelDeDatos({ datos: { importacion: registro } });
  assert.ok(html.includes(`${r.archivos} archivos, iguales al .zip`));
  assert.match(html, /<b>Lo que falta<\/b><ul><li>Tus teléfonos/);
  assert.deepEqual(juzgarPagina(paginaRegistro({ ...estadoVacio({ importacion: registro }) })), []);
  writeFileSync(join(destino, "data/ultima-importacion.json"), '{"formato":1,"archivos":"muchos"}');
  assert.equal(leerImportacion(destino), null, "an unreadable record says nothing");
});
