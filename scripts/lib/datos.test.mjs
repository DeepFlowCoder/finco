// Intent: «Exportar mis datos» writes one plain zip of data/, config/ and output/ with a fingerprint list and
// rereads it; «Importar una carpeta o un .zip» refuses what is unsafe BEFORE writing, swaps the household
// through a journal, puts the old one back if the swap fails and migrates an older ledger with a restore point
// (SCR-560, task goal items 2 to 9). Synthetic households only; no real data.
import { fileURLToPath } from "node:url";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { abrirVentana, enrolar } from "./sesiones-telefono.mjs";
import { escribirSesiones } from "./sesiones-disco.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

// A lock root of this file's own: the captain's real one stays untouched.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "datos-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { openLedger, migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { RETENCION_RESTAURACION, listarPuntos, verificarPunto } from "./restauracion-disco.mjs";
import { escribirZip, abrirZip, S_IFLNK } from "./datos-zip.mjs";
import { exigirTamanos, leerRegular } from "./datos-hogar.mjs";
import { MAXIMO_ARCHIVO, MAXIMO_TOTAL } from "./datos-zip.mjs";
import { carpetaSincronizada, excluida, perfilesAprendidos, FORMATO, LIBRO, MANIFIESTO } from "./datos-hogar.mjs";
import { exportarDatos, nombreDelZip } from "./datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen, juzgarNombre } from "./datos-importar.mjs";
import { leerPuntero, raizHogar, rutaHogar } from "./hogar-unidad.mjs";
import { MIGRACIONES_DE_V1_4 } from "../../tests/herramientas/migraciones-v1-4.mjs";
import { leerImportacion } from "./acciones/datos.mjs";
import { paginaRegistro, panelDeDatos } from "./app-local/pantallas/registro.mjs";
import { juzgarPagina } from "./lenguaje-claro.mjs";

const base = mkdtempSync(join(tmpdir(), "datos-"));
after(() => rmSync(base, { recursive: true, force: true }));
const AHORA = new Date("2026-12-14T18:00:00Z");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const sinApp = () => {};
/** What the window does: inspect, then import with the sello that was shown. `selloDe` overrides it for the stale cases. */
const importa = (o) => importarDatos({ ahora: AHORA, comprobarApp: sinApp, sello: inspeccionarOrigen({ origen: o.origen, raiz: o.raiz }).sello, ...o });
let n = 0;
const carpeta = (nombre) => { const d = join(base, `${nombre}-${n++}`); mkdirSync(d, { recursive: true }); return d; };
const poner = (p, texto, modo = 0o600) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, texto, { mode: modo }); };

/** Everything under data/config/output (excluded files too) as path → sha256: «the household did not change», wherever it lives. */
function foto(raiz) {
  const m = new Map();
  const lugares = (t) => [...new Set([join(raizHogar(raiz), t), join(raiz, t)])];
  for (const t of ["data", "config", "output"]) {
    for (const d of lugares(t)) {
      if (!existsSync(d)) continue;
      for (const e of readdirSync(d, { recursive: true, withFileTypes: true })) {
        const p = join(e.parentPath, e.name);
        if (e.isFile() ) m.set(`/${t}${p.slice(d.length)}`, sha(readFileSync(p)));
      }
    }
  }
  if (existsSync(join(raiz, "antes-de-importar"))) for (const e of readdirSync(join(raiz, "antes-de-importar"), { withFileTypes: true })) if (e.isFile()) m.set(`/antes-de-importar/${e.name}`, sha(readFileSync(join(raiz, "antes-de-importar", e.name))));
  return m;
}
const sinTemporales = (raiz) => assert.deepEqual(readdirSync(raiz).filter((f) => f.startsWith(".finco-")), []);

/** A synthetic household. `hasta` stops the ledger's migrations early to stand for an older finco. */
function hogar({ nombre = "hogar", hasta = null, filas = 3, conWal = false, en = null } = {}) {
  const raiz = en ?? carpeta(nombre);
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
  poner(join(raiz, "data/version-instalada.json"), '{"actual":{"version":"v1.5"},"anterior":null}');
  poner(join(raiz, "data/invocaciones-escritura.log"), "bitacora");
  poner(join(raiz, "data/hogar/personas.json"), '["titular"]');
  poner(join(raiz, "data/hogar/titular/sesiones.json"), "acceso-de-este-aparato");
  poner(join(raiz, "data/asesor/bitacora.jsonl"), "consulta-1\n");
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
  poner(join(h.raiz, 'data/ocultar-montos'), 'montos ocultos\n');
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
  for (const fuera of ["data/ocultar-montos", "data/tablero/sesiones.json", "data/hogar/personas.json", "data/hogar/titular/sesiones.json", "data/asesor/clave", "data/asesor/bitacora.jsonl", "data/version-instalada.json", "data/invocaciones-escritura.log"]) assert.ok(!nombres.includes(fuera), fuera);
  for (const dentro of [LIBRO, "data/presupuesto.json", "config/preferencias.json", "output/reporte.txt", "data/estados_cuenta/banco-inventado/2026-01.pdf"]) assert.ok(nombres.includes(dentro), dentro);

  const destino = carpeta("destino");
  const antes = foto(destino);
  const r = await importa({ origen: zip, raiz: destino });
  assert.equal(r.texto, `${e.archivos} archivos, iguales al .zip`);
  assert.equal(antes.size, 0);
  for (const f of ["data/presupuesto.json", "config/preferencias.json", "output/reporte.txt", "data/estados_cuenta/banco-inventado/2026-01.pdf"]) {
    assert.equal(sha(readFileSync(rutaHogar(f, destino))), sha(readFileSync(join(h.raiz, f))), f);
  }
  assert.ok(librosIguales(join(h.raiz, LIBRO), rutaHogar(LIBRO, destino)));
  assert.ok(!existsSync(rutaHogar("data/tablero", destino)), "sessions never travel");
  assert.ok(existsSync(rutaHogar("data/ultima-importacion.json", destino)));
  assert.equal(existsSync(join(destino, 'data/ocultar-montos')), false, 'a hidden source never hides a visible installation');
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
  await assert.rejects(importarDatos({ origen, raiz: destino, ahora: AHORA, comprobarApp: sinApp, sello: "0".repeat(64) }), { codigo });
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
  const sinManifiesto = carpeta("sin-manifiesto");
  poner(join(sinManifiesto, "config/a.txt"), "a");
  await rechaza(sinManifiesto, "datos-sin-datos");
});

test("refuses to import the household that is already in use", async () => {
  const h = hogar({ nombre: "vivo" });
  cerrar(h);
  await rechaza(join(h.raiz, "data"), "datos-origen-dentro", { raiz: h.raiz });
});

test("a refusal before writing leaves a usable import: the same source with a fixed list imports", async () => {
  const libro = LIBRO_SANO();
  const zip = zipDe(join(carpeta("zips"), "bueno.zip"), { [LIBRO]: libro, "data/a.txt": "a" });
  const r = await importa({ origen: zip, raiz: carpeta("vacio") });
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
  // The date shown is the LEDGER's, which the export recorded apart from the day it was made.
  const z = abrirZip(zip);
  const man = JSON.parse(z.leer(z.entradas.find((x) => x.nombre === MANIFIESTO)).toString());
  z.cerrar();
  assert.equal(r.fecha, man.libro.fecha);
  assert.notEqual(r.fecha, man.creado_en);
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
  poner(rutaHogar("data/solo-en-el-viejo.txt", v.raiz), "viejo");
  cerrar(v);
  poner(join(v.raiz, 'data/ocultar-montos'), 'montos ocultos\n');
  const viejo = foto(v.raiz);
  const r = await importa({ origen: zip, raiz: v.raiz });
  assert.ok(r.antes && r.antes.startsWith(join(realpathSync(v.raiz), "antes-de-importar")));
  assert.ok(!existsSync(rutaHogar("data/solo-en-el-viejo.txt", v.raiz)));
  assert.equal(readFileSync(rutaHogar("data/tablero/sesiones.json", v.raiz), "utf8"), "sesion-de-este-aparato");
  assert.equal(JSON.parse(readFileSync(rutaHogar("data/version-instalada.json", v.raiz), "utf8")).actual.version, "v1.5");
  assert.ok(librosIguales(join(o.raiz, LIBRO), rutaHogar(LIBRO, v.raiz)));
  assert.equal(readFileSync(join(v.raiz, 'data/ocultar-montos'), 'utf8'), 'montos ocultos\n', 'a visible source never reveals a hidden installation');
  // The saved zip brings the old household back: import it elsewhere and compare.
  const vuelta = carpeta("vuelta");
  await importa({ origen: r.antes, raiz: vuelta });
  assert.equal(readFileSync(rutaHogar("data/solo-en-el-viejo.txt", vuelta), "utf8"), "viejo");
  assert.ok(viejo.has("/data/solo-en-el-viejo.txt"));
  sinTemporales(v.raiz);
});

test("an import prunes antes-de-importar/ to the restore points' retention, oldest first, and keeps the copy it just made", async () => {
  const o = hogar({ nombre: "origen", filas: 2 });
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: o.raiz, destino: zip, ahora: AHORA }); cerrar(o);
  const v = hogar({ nombre: "vivo", filas: 1 }); cerrar(v);
  const dir = join(v.raiz, "antes-de-importar");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (let i = 0; i < RETENCION_RESTAURACION + 4; i++) {
    const p = join(dir, `finco-antes-2020-01-01-${String(1000 + i)}.zip`);
    writeFileSync(p, "viejo"); utimesSync(p, new Date(2020, 0, 1, 0, i), new Date(2020, 0, 1, 0, i));
  }
  const r = await importa({ origen: zip, raiz: v.raiz });
  const quedan = readdirSync(dir).sort();
  assert.equal(quedan.length, RETENCION_RESTAURACION); assert.ok(existsSync(r.antes), "the copy this import made stays");
  for (let i = 0; i < 5; i++) assert.ok(!quedan.includes(`finco-antes-2020-01-01-${1000 + i}.zip`), `oldest ${i} pruned`);
  assert.ok(quedan.includes(`finco-antes-2020-01-01-${1000 + 5}.zip`));
  sinTemporales(v.raiz);
});

test("an import that fails before the pointer changes leaves the household as it was, with no new generation and no restore point", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: o.raiz, destino: zip, ahora: AHORA });
  cerrar(o);
  const v = hogar({ nombre: "vivo" });
  cerrar(v);
  const antes = foto(v.raiz);
  await assert.rejects(importa({ origen: zip, raiz: v.raiz, ganchos: { alCambiar: (p) => { if (p === "antes-del-puntero") throw new Error("falla simulada"); } } }), { codigo: "datos-cambio-fallido" });
  const despues = foto(v.raiz);
  for (const [ruta, huella] of antes) assert.equal(despues.get(ruta), huella, `${ruta} as it was`);
  assert.ok(!despues.has("/data/ultima-importacion.json"), "nothing of the import stayed");
  assert.equal(readdirSync(join(v.raiz, "hogares")).length, 2, "the built generation stays until the person deletes it: nothing is deleted on its own");
  assert.deepEqual(listarPuntos({ raizDatos: rutaHogar("data", v.raiz) }), [], "no restore point of a ledger that was never installed");
  sinTemporales(v.raiz);
});

test("a GENERIC older ledger (the first 30 current migrations, no published version) migrates on import and keeps a restore point of the ledger as it came", async () => {
  const o = hogar({ nombre: "viejo", hasta: 30, filas: 4 });
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: o.raiz, destino: zip, ahora: AHORA });
  cerrar(o);
  const r = inspeccionarOrigen({ origen: zip, raiz: carpeta("vacio") });
  assert.ok(r.libro.pendientes > 0);
  const destino = carpeta("destino");
  const imp = await importa({ origen: zip, raiz: destino });
  assert.ok(imp.migrado && imp.migrado.a > imp.migrado.de);
  const db = new DatabaseSync(rutaHogar(LIBRO, destino), { readOnly: true });
  try {
    const nombres = db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all().map((x) => x.nombre);
    assert.deepEqual(nombres, readdirSync(MIGRACIONES_DEL_CODIGO).filter((x) => x.endsWith(".sql")).sort());
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM prueba_sintetica").get().n, 4);
  } finally { db.close(); }
  const puntos = listarPuntos({ raizDatos: rutaHogar("data", destino) });
  assert.equal(puntos.length, 1);
  assert.ok(puntos[0].ok);
  verificarPunto({ raizDatos: rutaHogar("data", destino), id: puntos[0].id });
  // The point holds the ledger as it ARRIVED: 30 migrations and its four rows, not the migrated one.
  const punto = new DatabaseSync(join(destino, "data/restauracion", puntos[0].id, "contenido/base_datos/ledger.sqlite"), { readOnly: true });
  try {
    assert.equal(punto.prepare("SELECT COUNT(*) AS n FROM _migraciones").get().n, 30);
    assert.equal(punto.prepare("SELECT COUNT(*) AS n FROM prueba_sintetica").get().n, 4);
  } finally { punto.close(); }
  const registro = JSON.parse(readFileSync(rutaHogar("data/ultima-importacion.json", destino), "utf8"));
  assert.deepEqual(registro.migrado, imp.migrado);
});

const nombresDeV1_4 = MIGRACIONES_DE_V1_4.map(([n]) => n);
test("a v1.4 household folder imports: the installed ledger and the restore point both hold its 52 migrations and its known rows", async () => {
  const actuales = readdirSync(MIGRACIONES_DEL_CODIGO).filter((x) => x.endsWith(".sql")).sort();
  for (const [nombre, huella] of MIGRACIONES_DE_V1_4) assert.equal(sha(readFileSync(join(MIGRACIONES_DEL_CODIGO, nombre))).slice(0, 16), huella, `${nombre} is not the v1.4 file`);
  const o = hogar({ nombre: "v1-4", hasta: MIGRACIONES_DE_V1_4.length, filas: 4 });
  cerrar(o);
  const destino = carpeta("destino");
  const imp = await importa({ origen: o.raiz, raiz: destino });
  assert.equal(imp.migrado === null, actuales.length === MIGRACIONES_DE_V1_4.length, "a migration is reported exactly when newer ones exist");
  const marcas = ["fila-0", "fila-1", "fila-2", "fila-3"];
  const leer = (ruta) => {
    const db = new DatabaseSync(ruta, { readOnly: true });
    try { return { nombres: db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all().map((x) => x.nombre), marcas: db.prepare("SELECT marca FROM prueba_sintetica ORDER BY rowid").all().map((x) => x.marca) }; } finally { db.close(); }
  };
  const instalado = leer(rutaHogar(LIBRO, destino));
  assert.deepEqual(instalado.nombres.slice(0, nombresDeV1_4.length), nombresDeV1_4);
  assert.deepEqual(instalado.marcas, marcas);
  const puntos = listarPuntos({ raizDatos: rutaHogar("data", destino) });
  assert.equal(puntos.length, 1);
  assert.ok(puntos[0].ok);
  const punto = leer(join(destino, "data/restauracion", puntos[0].id, "contenido/base_datos/ledger.sqlite"));
  assert.deepEqual(punto.nombres, nombresDeV1_4);
  assert.deepEqual(punto.marcas, marcas);
});

test("a folder whose files were last written in a second's last half millisecond imports, dates kept", async () => {
  const o = hogar({ nombre: "medio-milisegundo" });
  cerrar(o);
  const segundo = Math.floor(Date.now() / 1000) - 60;
  for (const r of ["data/presupuesto.json", "config/preferencias.json"]) utimesSync(join(o.raiz, r), segundo, segundo + 0.9996);
  const destino = carpeta("destino");
  const imp = await importa({ origen: o.raiz, raiz: destino });
  assert.equal(imp.ok, true);
  for (const r of ["data/presupuesto.json", "config/preferencias.json"]) {
    assert.equal(readFileSync(rutaHogar(r, destino), "utf8"), readFileSync(join(o.raiz, r), "utf8"));
    assert.equal(Math.round(lstatSync(rutaHogar(r, destino)).mtimeMs), Math.round(lstatSync(join(o.raiz, r)).mtimeMs), `${r} keeps its date to the millisecond`);
  }
});

test("a finco folder with data/ imports, including rows still in the ledger's WAL", async () => {
  const o = hogar({ nombre: "carpeta-finco", conWal: true });
  // The folder is copied while the source's connection is open, as a folder of an app that was not closed.
  const copia = carpeta("copia-de-carpeta");
  cpSync(o.raiz, copia, { recursive: true });
  assert.ok(existsSync(join(copia, `${LIBRO}-wal`)), "the synthetic source really has a WAL");
  cerrar(o);
  const destino = carpeta("destino");
  const r = await importa({ origen: copia, raiz: destino });
  assert.match(r.texto, /archivos, iguales a la carpeta$/);
  const db = new DatabaseSync(rutaHogar(LIBRO, destino), { readOnly: true });
  try { assert.equal(db.prepare("SELECT COUNT(*) AS n FROM prueba_sintetica WHERE marca='solo-en-el-wal'").get().n, 1); } finally { db.close(); }
  assert.ok(!existsSync(rutaHogar("data/asesor/clave", destino)) || readFileSync(rutaHogar("data/asesor/clave", destino), "utf8") !== "clave-de-este-aparato");
  assert.ok(!existsSync(rutaHogar(`${LIBRO}-wal`, destino)));
});

test("a zip wrapped in one folder (as the Finder makes it) imports", async () => {
  const libro = LIBRO_SANO();
  const zip = join(carpeta("zips"), "finder.zip");
  const lista = [["data/base_datos/ledger.sqlite", libro], ["data/a.txt", Buffer.from("a")]];
  const manifiesto = { formato: FORMATO, finco: { version: "v1.5" }, libro: null, creado_en: AHORA.toISOString(), archivos: lista.map(([ruta, b]) => ({ ruta, bytes: b.length, sha256: sha(b) })) };
  escribirZip(zip, [
    { nombre: "finco-datos/finco-datos.json", bytes: Buffer.from(JSON.stringify(manifiesto)), modo: 0o600 },
    { nombre: "finco-datos/data/base_datos/ledger.sqlite", bytes: libro, modo: 0o600 },
    { nombre: "finco-datos/data/a.txt", bytes: Buffer.from("a"), modo: 0o600 },
    { nombre: "__MACOSX/finco-datos/data/._a.txt", bytes: Buffer.from("x"), modo: 0o600 },
  ]);
  const r = await importa({ origen: zip, raiz: carpeta("vacio") });
  assert.equal(r.archivos, 2);
});

test("the exclusion list keeps this installation's files out and ordinary data in", () => {
  for (const x of ["data/tablero/sesiones.json", "data/asesor/clave", "data/restauracion/id/manifiesto.json", "data/version-instalada.json", "data/base_datos/ledger.sqlite-wal", "data/x.log", "data/.finco-mudanza-1/a", "data/asesor/bitacora.jsonl", "data/ultima-importacion.json", "data/asesor/propuestas.json", "data/asesor/junta.json", "data/version-oferta.json", "data/hogar/personas.json", "data/hogar/titular/atajo-llaves.json", "data/presupuesto.json.tmp-4242", "data/.version-0a1b2c", "data/.oferta-0a1b2c", "DATA/Tablero/x", "Data/Hogar/Personas.json", "data/BASE_DATOS/LEDGER.SQLITE-WAL"]) assert.ok(excluida(x), x);
  for (const x of ["data/base_datos/ledger.sqlite", "data/presupuesto.json", "config/preferencias.json", "output/a.html"]) assert.ok(!excluida(x), x);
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

test("Tu registro offers Exportar, Importar and, when empty, «Trae tus datos»; a phone gets none of it", () => {
  const mac = paginaRegistro(estadoVacio({ importacion: null }));
  for (const t of ['href="finco-ventana:exportar">Exportar mis datos<', 'href="finco-ventana:importar">Importar una carpeta o un .zip<', 'href="finco-ventana:importar">Trae tus datos<']) assert.ok(mac.includes(t), t);
  const enlace = (c) => paginaRegistro(estadoVacio({ importacion: null, copias: c })).includes("finco-ventana:borrarcopia");
  assert.deepEqual([enlace(undefined), enlace(0), enlace(null), enlace(1)], [false, false, false, true], "the link needs an administrator and an eligible copy; a failed read is not a copy");
  assert.ok(!paginaRegistro(estadoVacio(null)).includes("finco-ventana:"), "the links belong to the Mac window only");
  assert.deepEqual(juzgarPagina(mac), []);
});

test("after an import Tu registro says «N archivos, iguales al .zip» and «Lo que falta»", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: o.raiz, destino: zip, ahora: AHORA });
  cerrar(o);
  const destino = carpeta("destino");
  const r = await importa({ origen: zip, raiz: destino });
  const registro = leerImportacion(destino);
  assert.equal(registro.archivos, r.archivos);
  const html = panelDeDatos({ datos: { importacion: registro } });
  assert.ok(html.includes(`${r.archivos} archivos, iguales al .zip`));
  assert.match(html, /<b>Lo que falta<\/b><ul><li>Tus teléfonos/);
  assert.deepEqual(juzgarPagina(paginaRegistro({ ...estadoVacio({ importacion: registro }) })), []);
  writeFileSync(rutaHogar("data/ultima-importacion.json", destino), '{"formato":1,"archivos":"muchos"}');
  assert.equal(leerImportacion(destino), null, "an unreadable record says nothing");
});

test("a household of one file is «1 archivo, igual …» on export, import and «Última importación»", async () => {
  const solo = carpeta("solo-libro");
  const db = openLedger(join(solo, LIBRO));
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.close();
  const zip = join(carpeta("salida"), "x.zip");
  const e = await exportarDatos({ raiz: solo, destino: zip, ahora: AHORA });
  assert.deepEqual([e.archivos, e.texto], [1, "1 archivo, igual a tu libro"]);
  const destino = carpeta("destino");
  const r = await importa({ origen: zip, raiz: destino });
  assert.deepEqual([r.archivos, r.texto], [1, "1 archivo, igual al .zip"]);
  assert.ok(panelDeDatos({ datos: { importacion: leerImportacion(destino) } }).includes("Última importación: 1 archivo, igual al .zip ("));
  assert.equal((await importa({ origen: solo, raiz: carpeta("destino") })).texto, "1 archivo, igual a la carpeta");
});

// ── confirmation, exclusions, recovery and hostile inputs ────────────────────────────────────────────────────────

const exportar = async (h, nombre = "x.zip") => { const zip = join(carpeta("salida"), nombre); await exportarDatos({ raiz: h.raiz, destino: zip, ahora: AHORA }); return zip; };

test("phone access and the local history stay where they are: never exported, never imported, never deleted", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const v = hogar({ nombre: "vivo" });
  // A real, live pairing of the destination: the same state «Aparatos» reads.
  const ventana = abrirVentana({ codigo: "123456", ahora: new Date() });
  const enrolado = enrolar({ ventana, tecleado: "123456", ip: "100.64.0.9", quienEs: () => ({ id: "nodo-1", nombre: "iPhone" }), sesiones: [], ahora: new Date() });
  assert.equal(enrolado.ok, true);
  escribirSesiones(rutaHogar("data/hogar/titular/sesiones.json", v.raiz), enrolado.sesiones);
  const sesionesAntes = readFileSync(rutaHogar("data/hogar/titular/sesiones.json", v.raiz), "utf8");
  poner(rutaHogar("data/asesor/bitacora.jsonl", v.raiz), "consulta-propia-1\nconsulta-propia-2\n");
  poner(rutaHogar("data/invocaciones-escritura.log", v.raiz), "historia-propia");
  cerrar(v);
  const r = await importa({ origen: zip, raiz: v.raiz });
  assert.equal(readFileSync(rutaHogar("data/hogar/titular/sesiones.json", v.raiz), "utf8"), sesionesAntes);
  assert.equal(readFileSync(rutaHogar("data/asesor/bitacora.jsonl", v.raiz), "utf8"), "consulta-propia-1\nconsulta-propia-2\n");
  assert.equal(readFileSync(rutaHogar("data/invocaciones-escritura.log", v.raiz), "utf8"), "historia-propia");
  assert.ok(existsSync(rutaHogar("data/hogar/personas.json", v.raiz)) === true, "the destination's own phone list is carried over");
  assert.equal(readFileSync(rutaHogar("data/hogar/personas.json", v.raiz), "utf8"), '["titular"]');
  // «Lo que falta» reads the real state: this home kept its phone access, so it does not say they are missing.
  assert.ok(!r.falta.some((f) => f.includes("teléfonos")));
  // A destination whose only pairing was revoked has no usable device: it is told so too.
  const revocado = carpeta("revocado");
  escribirSesiones(join(revocado, "data/hogar/titular/sesiones.json"), enrolado.sesiones.map((x) => ({ ...x, revocada_en: new Date().toISOString(), revocada_motivo: "revocar" })));
  poner(join(revocado, "data/hogar/personas.json"), '["titular"]');
  assert.ok((await importa({ origen: zip, raiz: revocado })).falta.some((f) => f.includes("teléfonos")));
  // A destination with no phone access is told so.
  const vacio = carpeta("vacio");
  assert.ok((await importa({ origen: zip, raiz: vacio })).falta.some((f) => f.includes("teléfonos")));
});

test("an exported folder, with its fingerprint list, imports and says «a la carpeta»", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const dir = carpeta("exportada");
  const z = abrirZip(zip);
  for (const e of z.entradas) poner(join(dir, e.nombre), z.leer(e));
  z.cerrar();
  const r = await importa({ origen: dir, raiz: carpeta("destino") });
  assert.match(r.texto, /archivos, iguales a la carpeta$/);
  // A folder file that no longer matches its fingerprint is refused before anything is written.
  writeFileSync(join(dir, "config/preferencias.json"), '{"cambiado":1}');
  await rechaza(dir, "datos-huella-distinta");
});

test("a learned perfiles.json travels in the zip when it differs from the app's, and is reported, not applied", async () => {
  const o = hogar({ nombre: "origen" });
  const paquete = carpeta("paquete");
  poner(join(paquete, "Contents/Resources/codigo/perfiles.json"), '{"reglas":"de-la-app"}');
  poner(join(o.raiz, "perfiles.json"), '{"reglas":"aprendidas"}');
  process.env.FC_PAQUETE = paquete;
  let zip;
  try { zip = await exportar(o); } finally { delete process.env.FC_PAQUETE; }
  cerrar(o);
  const z = abrirZip(zip);
  assert.ok(z.entradas.some((e) => e.nombre === "perfiles.json"));
  z.cerrar();
  const destino = carpeta("destino");
  assert.equal(inspeccionarOrigen({ origen: zip, raiz: destino }).reglasAprendidas, true);
  const r = await importa({ origen: zip, raiz: destino });
  assert.ok(!existsSync(join(destino, "perfiles.json")), "the rules are not applied by themselves");
  assert.ok(r.falta.some((f) => f.includes("perfiles.json")));
});

test("names are judged as the volume knows them: case and Unicode variants cannot slip past the rules", async () => {
  const libro = LIBRO_SANO();
  const man = (rutas) => ({ archivos: rutas.map(([ruta, b]) => ({ ruta, bytes: b.length, sha256: sha(b) })) });
  // `Data/Tablero/…` is the same folder as `data/tablero/…` on this volume: it stays excluded.
  const t = Buffer.from("sesion"), a = Buffer.from("a");
  const zip = zipDe(join(carpeta("zips"), "caso.zip"), { "data/a.txt": a, "Data/Tablero/sesiones.json": t, "DATA/Hogar/personas.json": t, "Data/Base_Datos/Ledger.sqlite": libro }, { manifiesto: man([["data/a.txt", a], ["Data/Tablero/sesiones.json", t], ["DATA/Hogar/personas.json", t], ["Data/Base_Datos/Ledger.sqlite", libro]]) });
  const vacio = carpeta("vacio");
  const r = inspeccionarOrigen({ origen: zip, raiz: vacio });
  assert.equal(r.archivos, 2, "the ledger under another case is THE ledger; the excluded variants are not taken");
  assert.equal(r.libro.numero, readdirSync(MIGRACIONES_DEL_CODIGO).filter((x) => x.endsWith(".sql")).sort().at(-1).slice(0, 4), "and it is judged");
  await importa({ origen: zip, raiz: vacio });
  assert.ok(!existsSync(rutaHogar("data/tablero", vacio)) && !existsSync(rutaHogar("data/hogar", vacio)));
  // Two names that are one file here (case, or NFC against NFD) are refused.
  for (const par of [["data/A.txt", "data/a.txt"], ["data/\u00e9.txt", "data/e\u0301.txt"]]) {
    const dup = join(carpeta("zips"), "dup.zip");
    escribirZip(dup, par.map((nombre) => ({ nombre, bytes: Buffer.from("x"), modo: 0o600 })));
    await rechaza(dup, "datos-zip-invalido");
  }
});

test("a zip without finco's fingerprint list is refused, and so is one that is too large to read safely", async () => {
  const sin = join(carpeta("zips"), "sin-lista.zip");
  escribirZip(sin, [{ nombre: "data/a.txt", bytes: Buffer.from("a"), modo: 0o600 }]);
  await rechaza(sin, "datos-formato-invalido");
  const grande = zipDe(join(carpeta("zips"), "grande.zip"), { "data/a.txt": "a" });
  const b = readFileSync(grande);
  // The central directory's size field of data/a.txt claims 3 GB.
  const cd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  b.writeUInt32LE(3 * 2 ** 30, cd + 24);
  writeFileSync(grande, b);
  await rechaza(grande, "datos-demasiado-grande");
});

test("a pipe is refused as the source, and a zip made on macOS that declares a link is refused", async () => {
  const tuberia = join(carpeta("zips"), "tuberia");
  execFileSync("mkfifo", [tuberia]);
  await rechaza(tuberia, "datos-archivo-especial");
  const zip = join(carpeta("zips"), "mac.zip");
  escribirZip(zip, [{ nombre: "data/a.txt", bytes: Buffer.from("a"), modo: 0o600 }, { nombre: "data/b", bytes: Buffer.from("/etc/passwd"), modo: S_IFLNK | 0o777 }]);
  const b = readFileSync(zip);
  for (let i = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); i >= 0; i = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), i + 1)) b[i + 5] = 19;
  writeFileSync(zip, b);
  await rechaza(zip, "datos-enlace");
  const dir = carpeta("con-enlaces");
  poner(join(dir, "data/a.txt"), "a");
  symlinkSync("/etc/hosts", join(dir, "finco-datos.json"));
  await rechaza(dir, "datos-enlace");
});

test("what was confirmed is what is imported: a changed source or a household that now has data needs a new look", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const destino = carpeta("destino");
  const visto = inspeccionarOrigen({ origen: zip, raiz: destino });
  await assert.rejects(importarDatos({ origen: zip, raiz: destino, comprobarApp: sinApp }), { codigo: "datos-sin-confirmacion" });
  // The destination gained data after the confirmation: the second «sí» was never given for this.
  poner(rutaHogar("data/nuevo.json", destino), "{}");
  await assert.rejects(importarDatos({ origen: zip, raiz: destino, comprobarApp: sinApp, sello: visto.sello }), { codigo: "datos-cambio-origen" });
  rmSync(rutaHogar("data/nuevo.json", destino));
  // The source was swapped for another one at the same path.
  const otro = hogar({ nombre: "otro", filas: 9 });
  const zip2 = await exportar(otro, "y.zip");
  cerrar(otro);
  cpSync(zip2, zip);
  await assert.rejects(importarDatos({ origen: zip, raiz: destino, comprobarApp: sinApp, sello: visto.sello }), { codigo: "datos-cambio-origen" });
  assert.equal(foto(destino).size, 0, "nothing was written");
});

test("the zip of the old household and the swap happen under ONE lock, and two saved zips never collide", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const v = hogar({ nombre: "vivo" });
  cerrar(v);
  let intento = null;
  const r1 = await importa({ origen: zip, raiz: v.raiz, ganchos: { alCambiar: (p) => {
    if (p !== "antes-del-puntero") return;
    intento = exportarDatos({ raiz: v.raiz, destino: join(carpeta("otra"), "z.zip"), ahora: AHORA }).then(() => "no se bloqueó", (e) => e.codigo);
  } } });
  const bloqueado = await intento;
  assert.equal(bloqueado, "datos-escritura-en-curso", "nobody can write between the saved zip and the swap");
  // A second import in the same minute saves a second zip next to the first, never over it.
  const r2 = await importa({ origen: zip, raiz: v.raiz });
  assert.notEqual(r1.antes, r2.antes);
  assert.ok(existsSync(r1.antes) && existsSync(r2.antes));
});

test("the export's own reread catches a new file, a changed ledger row and a swapped profile, and refuses a home with no data/", async () => {
  const h = hogar({ nombre: "origen" });
  const destino = () => join(carpeta("salida"), "x.zip");
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino: destino(), ahora: AHORA, antesDeRelear: () => poner(join(h.raiz, "data/nuevo.txt"), "n") }), { codigo: "datos-cambio-en-curso" });
  rmSync(join(h.raiz, "data/nuevo.txt"));
  h.db.prepare("UPDATE prueba_sintetica SET marca='cambiada' WHERE marca='fila-0'").run();
  const antes = new DatabaseSync(join(h.raiz, LIBRO), { readOnly: true });
  antes.close();
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino: destino(), ahora: AHORA, antesDeRelear: () => h.db.prepare("UPDATE prueba_sintetica SET marca='otra' WHERE marca='cambiada'").run() }), { codigo: "datos-cambio-en-curso" });
  // A learned profile replaced between the read and the reread.
  const paquete = carpeta("paquete-reread");
  poner(join(paquete, "Contents/Resources/codigo/perfiles.json"), '{"reglas":"de-la-app"}');
  poner(join(h.raiz, "perfiles.json"), '{"reglas":"una"}');
  process.env.FC_PAQUETE = paquete;
  try {
    await assert.rejects(exportarDatos({ raiz: h.raiz, destino: destino(), ahora: AHORA, antesDeRelear: () => poner(join(h.raiz, "perfiles.json"), '{"reglas":"otra"}') }), { codigo: "datos-cambio-en-curso" });
  } finally { delete process.env.FC_PAQUETE; }
  rmSync(join(h.raiz, "perfiles.json"));
  cerrar(h);
  const solo = carpeta("solo-config");
  poner(join(solo, "config/a.json"), "{}");
  await assert.rejects(exportarDatos({ raiz: solo, destino: destino(), ahora: AHORA }), { codigo: "datos-nada-que-exportar" });
  const enlazada = carpeta("enlazada");
  const fuera = carpeta("fuera");
  mkdirSync(join(fuera, "data"), { recursive: true });
  symlinkSync(join(fuera, "data"), join(enlazada, "data"));
  await assert.rejects(exportarDatos({ raiz: enlazada, destino: destino(), ahora: AHORA }), { codigo: "datos-enlace" });
});

test("the program end to end on a synthetic home: inspect, then import only with the sello it printed", async (t) => {
  const arbol = carpeta("arbol");
  const aqui = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  cpSync(join(aqui, "scripts"), join(arbol, "scripts"), { recursive: true });
  cpSync(join(aqui, "db"), join(arbol, "db"), { recursive: true });
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const env = { ...process.env };
  const corre = (...a) => spawnSync(process.execPath, [join(arbol, "scripts/datos.mjs"), ...a], { encoding: "utf8", env, cwd: arbol });
  const uno = (r) => JSON.parse(r.stdout.trim().split("\n").at(-1));
  assert.equal(uno(corre("aviso-destino", join(carpeta("x"), "z.zip"))).ok, true);
  const visto = uno(corre("inspeccionar", zip));
  assert.equal(visto.ok, true);
  assert.ok(!JSON.stringify(visto).includes("fila-"), "no content leaves the program");
  assert.match(visto.resumen.sello, /^[0-9a-f]{64}$/);
  const sin = corre("importar", zip);
  assert.equal(sin.status, 2, "importing without the sello is a usage error");
  // `lsof` is the only stand-in: it says nobody listens on finco's port, so a real finco on this Mac cannot make the test refuse.
  const shim = carpeta("shim");
  poner(join(shim, "lsof"), '#!/bin/sh\nexit 1\n', 0o755);
  env.PATH = `${shim}:${process.env.PATH}`;
  const mal = uno(corre("importar", zip, "0".repeat(64)));
  assert.deepEqual([mal.ok, mal.codigo], [false, "datos-cambio-origen"]);
  assert.ok(!existsSync(rutaHogar("data/presupuesto.json", arbol)), "nothing written by the refusal");
  const bien = uno(corre("importar", zip, visto.resumen.sello));
  assert.equal(bien.ok, true);
  assert.match(bien.texto, /archivos, iguales al \.zip$/);
  assert.equal(readFileSync(rutaHogar("data/presupuesto.json", arbol), "utf8"), '{"sintetico":true}');
});

test("the program tells the person why the household cannot be used, in the household's own words", async () => {
  const arbol = carpeta("arbol-hogar-roto");
  const aqui = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  cpSync(join(aqui, "scripts"), join(arbol, "scripts"), { recursive: true });
  cpSync(join(aqui, "db"), join(arbol, "db"), { recursive: true });
  poner(join(arbol, "hogar-actual"), "no-es-un-id\n");
  const shim = carpeta("shim-hogar");
  poner(join(shim, "lsof"), '#!/bin/sh\nexit 1\n', 0o755);
  const r = spawnSync(process.execPath, [join(arbol, "scripts/datos.mjs"), "importar", carpeta("origen-vacio"), "0".repeat(64)], { encoding: "utf8", env: { ...process.env, PATH: `${shim}:${process.env.PATH}` }, cwd: arbol });
  const dicho = JSON.parse(r.stdout.trim().split("\n").at(-1));
  assert.deepEqual([dicho.ok, dicho.codigo], [false, "hogar-puntero-invalido"]);
  assert.match(dicho.texto, /puntero del hogar/);
});

// ── recovery, bounds and the real program ───────────────────────────────────────────────────────────

// «Import and keep what was there» also holds for a home with only settings or reports.
test("a destination with only a setting and a report is saved before it is replaced, and a failed change leaves it as it was", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = join(carpeta("salida"), "x.zip");
  await exportarDatos({ raiz: o.raiz, destino: zip, ahora: AHORA });
  cerrar(o);
  const solo = () => {
    const v = carpeta("solo-ajustes");
    poner(join(v, "config/ajuste-local.json"), '{"mio":true}');
    poner(join(v, "output/informe-local.txt"), "informe local\n");
    return v;
  };
  const v = solo();
  const r = await importa({ origen: zip, raiz: v });
  assert.ok(r.antes, "the safety copy is not skipped");
  const z = abrirZip(r.antes);
  try {
    const guardado = new Map(z.entradas.map((e) => [e.nombre, z.leer(e).toString()]));
    assert.equal(guardado.get("config/ajuste-local.json"), '{"mio":true}');
    assert.equal(guardado.get("output/informe-local.txt"), "informe local\n");
  } finally { z.cerrar?.(); }
  const w = solo();
  const antes = foto(w);
  await assert.rejects(importa({ origen: zip, raiz: w, ganchos: { alCambiar: (p) => { if (p === "antes-del-puntero") throw new Error("falla simulada"); } } }), { codigo: "datos-cambio-fallido" });
  const despues = foto(w);
  for (const [ruta, huella] of antes) assert.equal(despues.get(ruta), huella, ruta);
  // «Restaurar»: the safety copy of that home has a manifest and no data/, and it comes back whole.
  const destino = carpeta("restaurado");
  poner(rutaHogar("config/otro.json", destino), '{"otro":true}');
  const vista = inspeccionarOrigen({ origen: r.antes, raiz: destino });
  assert.equal(vista.libro, null, "the preview says there is no ledger");
  const volvio = await importa({ origen: r.antes, raiz: destino });
  assert.equal(readFileSync(rutaHogar("config/ajuste-local.json", destino), "utf8"), '{"mio":true}');
  assert.equal(readFileSync(rutaHogar("output/informe-local.txt", destino), "utf8"), "informe local\n");
  assert.ok(!existsSync(rutaHogar("config/otro.json", destino)), "the replaced household is gone from the live folder");
  assert.ok(volvio.antes, "what was there is saved before it is replaced");
  // A person's own export still refuses such a home: it could not be imported back as a household of data.
  await assert.rejects(exportarDatos({ raiz: solo(), destino: join(carpeta("salida"), "y.zip"), ahora: AHORA }), { codigo: "datos-nada-que-exportar" });
});

test("an origin with data but no ledger imports without creating one, and says so", async () => {
  const a = Buffer.from("solo datos");
  const zip = zipDe(join(carpeta("zips"), "sin-libro.zip"), { "data/a.txt": a });
  const destino = carpeta("destino");
  const r = await importa({ origen: zip, raiz: destino });
  assert.ok(!existsSync(rutaHogar(LIBRO, destino)), "a missing ledger is not created by the check");
  assert.ok(r.falta.some((f) => f.includes("libro")));
  assert.equal(readFileSync(rutaHogar("data/a.txt", destino), "utf8"), "solo datos");
});

test("recovery touches only the staging folders finco made: a folder that merely looks like one stays", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const v = hogar({ nombre: "vivo" });
  poner(join(v.raiz, ".finco-importar-ajeno/nota.txt"), "no es de finco");
  cerrar(v);
  await importa({ origen: zip, raiz: v.raiz });
  assert.equal(readFileSync(join(v.raiz, ".finco-importar-ajeno/nota.txt"), "utf8"), "no es de finco");
});

/** Runs an import in its own process and kills it, with `process.exit`, at the step `paso` of the swap. */
function interrumpida(zip, raiz, paso) {
  const aqui = dirname(fileURLToPath(import.meta.url));
  const guion = `
    import { importarDatos, inspeccionarOrigen } from ${JSON.stringify(pathToFileURL(join(aqui, "datos-importar.mjs")).href)};
    const [origen, raiz, paso] = process.argv.slice(1);
    const { sello } = inspeccionarOrigen({ origen, raiz });
    await importarDatos({ origen, raiz, sello, comprobarApp: () => {}, ganchos: { alCambiar: (p) => { if (p === paso) process.exit(9); } } });`;
  return spawnSync(process.execPath, ["--input-type=module", "-e", guion, zip, raiz, paso], { encoding: "utf8" });
}

test("an import killed after the pointer changed opens as the new household, and the next import keeps it", async () => {
  const o = hogar({ nombre: "origen", filas: 5 });
  const zip = await exportar(o);
  cerrar(o);
  const v = hogar({ nombre: "vivo", filas: 1 });
  cerrar(v);
  const r = interrumpida(zip, v.raiz, "puntero");
  assert.equal(r.status, 9, "the process died right after the pointer changed");
  // An ordinary opening sees one complete household: the new one, with its ledger.
  assert.equal(new DatabaseSync(rutaHogar(LIBRO, v.raiz), { readOnly: true }).prepare("SELECT count(*) AS n FROM prueba_sintetica").get().n, 5);
  poner(rutaHogar("data/escrito-despues.txt", v.raiz), "despues del cambio");
  assert.equal(readdirSync(join(v.raiz, "hogares")).length, 2, "the old generation is still there");
  // Whatever import comes next finishes this one first (a stale seal stops it right after); it never puts the old household back over what was written since.
  await assert.rejects(importarDatos({ origen: zip, raiz: v.raiz, sello: "0".repeat(64), comprobarApp: sinApp }), { codigo: "datos-cambio-origen" });
  assert.equal(readFileSync(rutaHogar("data/escrito-despues.txt", v.raiz), "utf8"), "despues del cambio");
  assert.equal(readdirSync(join(v.raiz, "hogares")).length, 2, "both generations stay: finco deletes none on its own");
  assert.equal(listarPuntos({ raizDatos: rutaHogar("data", v.raiz) }).length, 1, "the restore point of the ledger as received was kept");
  assert.equal(readdirSync(v.raiz).filter((f) => f.startsWith(".finco-importar-")).length, 0);
});

test("an import killed before the pointer changed is taken back by the next one: the old household stays and both generations are kept", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const v = hogar({ nombre: "vivo", filas: 1 });
  poner(rutaHogar("data/solo-en-el-viejo.txt", v.raiz), "viejo");
  cerrar(v);
  const r = interrumpida(zip, v.raiz, "antes-del-puntero");
  assert.equal(r.status, 9);
  assert.equal(readdirSync(join(v.raiz, "hogares")).length, 2, "the new generation was left by the dead process");
  await assert.rejects(importarDatos({ origen: zip, raiz: v.raiz, sello: "0".repeat(64), comprobarApp: sinApp }), { codigo: "datos-cambio-origen" });
  assert.equal(readFileSync(rutaHogar("data/solo-en-el-viejo.txt", v.raiz), "utf8"), "viejo");
  assert.equal(readdirSync(join(v.raiz, "hogares")).length, 2, "the generation that never opened is kept too");
  assert.deepEqual(listarPuntos({ raizDatos: rutaHogar("data", v.raiz) }), [], "no restore point of a ledger that was never installed");
});

test("the confirmation also covers what the person was shown, not only the bytes", async () => {
  const a = Buffer.from("a");
  const uno = zipDe(join(carpeta("zips"), "v1.zip"), { "data/a.txt": a }, { manifiesto: { finco: { version: "v1.5" } } });
  const dos = zipDe(join(carpeta("zips"), "v2.zip"), { "data/a.txt": a }, { manifiesto: { finco: { version: "v1.6" } } });
  const destino = carpeta("destino");
  assert.notEqual(inspeccionarOrigen({ origen: uno, raiz: destino }).sello, inspeccionarOrigen({ origen: dos, raiz: destino }).sello);
  const raro = zipDe(join(carpeta("zips"), "v3.zip"), { "data/a.txt": a }, { manifiesto: { finco: { version: { x: 1 } } } });
  assert.equal(inspeccionarOrigen({ origen: raro, raiz: destino }).version, null, "a version that is not a version string is not shown");
});

test("an export refuses names the importer could not bring back, and files too large to write safely", async () => {
  const h = hogar({ nombre: "origen" });
  poner(join(h.raiz, "data/con\\barra.txt"), "x");
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino: join(carpeta("salida"), "x.zip"), ahora: AHORA }), { codigo: "datos-nombre-no-exportable" });
  rmSync(join(h.raiz, "data/con\\barra.txt"));
  const grande = join(h.raiz, "data/grande.bin");
  writeFileSync(grande, "");
  truncateSync(grande, 2 ** 30 + 1);
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino: join(carpeta("salida"), "y.zip"), ahora: AHORA }), { codigo: "datos-demasiado-grande" });
  cerrar(h);
});

test("a central directory too large to read safely is refused before it is allocated", () => {
  const MIB = 2 ** 20;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(100 * MIB, 12);
  const zip = join(carpeta("zips"), "central.zip");
  writeFileSync(zip, Buffer.concat([Buffer.alloc(100 * MIB), eocd]));
  assert.throws(() => abrirZip(zip), { codigo: "zip-grande", message: /lista de archivos/ });
});

test("when the sync check cannot be made the answer is «could not check», never «not synced»", () => {
  const casa = carpeta("casa");
  mkdirSync(join(casa, "Desktop"), { recursive: true });
  const path = process.env.PATH;
  process.env.PATH = "";
  try { assert.throws(() => carpetaSincronizada(join(casa, "Desktop", "x.zip"), { casa }), { codigo: "datos-sin-comprobar" }); }
  finally { process.env.PATH = path; }
});

test("a folder that links out is not followed when it holds the saved zips", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const v = hogar({ nombre: "vivo" });
  const fuera = carpeta("fuera-de-finco");
  symlinkSync(fuera, join(v.raiz, "antes-de-importar"));
  cerrar(v);
  await assert.rejects(importa({ origen: zip, raiz: v.raiz }), { codigo: "datos-enlace" });
  assert.deepEqual(readdirSync(fuera), [], "nothing was written through the link");
});

test("a journal that cannot be read moves and deletes nothing: both generations stay for the next recovery", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const v = hogar({ nombre: "vivo", filas: 1 });
  cerrar(v);
  assert.equal(interrumpida(zip, v.raiz, "puntero").status, 9);
  const prep = join(v.raiz, readdirSync(v.raiz).find((f) => f.startsWith(".finco-importar-")));
  writeFileSync(join(prep, "diario.json"), "{ esto no es un diario");
  const generaciones = readdirSync(join(v.raiz, "hogares")).sort();
  await assert.rejects(importa({ origen: zip, raiz: v.raiz }), { codigo: "datos-recuperacion-pendiente" });
  assert.deepEqual(readdirSync(join(v.raiz, "hogares")).sort(), generaciones, "neither generation was deleted");
  assert.ok(existsSync(join(prep, "diario.json")), "the folder with the journal is kept");
});

test("an export is written only where the person approved: a destination that now classifies differently is not written", async () => {
  const h = hogar({ nombre: "origen" });
  const zip = join(carpeta("salida"), "x.zip");
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino: zip, ahora: AHORA, sincroniza: () => "Dropbox", autorizada: null }), { codigo: "datos-destino-cambio" });
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino: zip, ahora: AHORA, sincroniza: () => null, autorizada: "Dropbox" }), { codigo: "datos-destino-cambio" });
  assert.equal(existsSync(zip), false);
  const e = await exportarDatos({ raiz: h.raiz, destino: zip, ahora: AHORA, sincroniza: () => "Dropbox", autorizada: "Dropbox" });
  cerrar(h);
  assert.equal(e.sincronizada, "Dropbox");
  assert.ok(existsSync(zip));
});

test("a destination folder that cannot be resolved is «could not check», never taken as it was written", () => {
  assert.throws(() => carpetaSincronizada(join(carpeta("casa"), "no-existe", "x.zip")), { codigo: "datos-sin-comprobar" });
});

test("the object actually opened is judged: a linked zip, and a file reached through a linked folder, are refused", () => {
  const d = carpeta("enlaces");
  const real = join(d, "real.zip");
  zipDe(real, { "data/a.txt": "a" });
  symlinkSync(real, join(d, "enlace.zip"));
  assert.throws(() => abrirZip(join(d, "enlace.zip")), { code: "ELOOP" });
  const fuera = carpeta("fuera");
  poner(join(fuera, "dentro.txt"), "secreto");
  const base = realpathSync(carpeta("base"));
  mkdirSync(join(base, "data"));
  symlinkSync(fuera, join(base, "data/salida"));
  assert.throws(() => leerRegular(join(base, "data/salida/dentro.txt"), 1024, base), { codigo: "datos-enlace" });
  poner(join(base, "data/real.txt"), "ok");
  assert.equal(leerRegular(join(base, "data/real.txt"), 1024, base).toString(), "ok");
});

test("the confirmation covers whether the source brought its own fingerprint list", async () => {
  const o = hogar({ nombre: "origen" });
  const zip = await exportar(o);
  cerrar(o);
  const con = carpeta("con-huellas");
  const z = abrirZip(zip);
  for (const e of z.entradas) poner(join(con, e.nombre), z.leer(e));
  z.cerrar();
  const sin = carpeta("sin-huellas");
  cpSync(con, sin, { recursive: true });
  rmSync(join(sin, MANIFIESTO));
  // Same ledger date on both, so the only difference left is whether the fingerprint list was there.
  const fecha = new Date(JSON.parse(readFileSync(join(con, MANIFIESTO), "utf8")).libro.fecha);
  for (const d of [con, sin]) utimesSync(join(d, LIBRO), fecha, fecha);
  const destino = carpeta("destino");
  const a = inspeccionarOrigen({ origen: con, raiz: destino }), b = inspeccionarOrigen({ origen: sin, raiz: destino });
  assert.equal(a.conHuellas, true);
  assert.equal(b.conHuellas, false);
  assert.notEqual(a.sello, b.sello);
});

test("a refused export leaves no clear copy in the chosen folder, whether it fails on the reread or on a destination that changed", async () => {
  const h = hogar({ nombre: "origen" });
  const salida = carpeta("salida");
  const zip = join(salida, "x.zip");
  poner(join(h.raiz, "data/cambia.txt"), "antes");
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino: zip, ahora: AHORA, antesDeRelear: () => writeFileSync(join(h.raiz, "data/cambia.txt"), "despues") }), { codigo: "datos-cambio-en-curso" });
  assert.deepEqual(readdirSync(salida), [], "the temporary of the failed reread is gone");
  // The folder classifies as free when the person approved it and as syncing by the time the .zip would be published.
  let llamadas = 0;
  const sincroniza = () => (++llamadas < 3 ? null : "Dropbox");
  await assert.rejects(exportarDatos({ raiz: h.raiz, destino: zip, ahora: AHORA, sincroniza, autorizada: null }), { codigo: "datos-destino-cambio" });
  cerrar(h);
  assert.deepEqual(readdirSync(salida), [], "nothing was published and the temporary is gone");
});

test("the total that may travel is judged on sizes, without any file of that size: each file and the sum are bounded", () => {
  assert.doesNotThrow(() => exigirTamanos(Array(8).fill(MAXIMO_ARCHIVO)));
  assert.equal(MAXIMO_TOTAL, 8 * MAXIMO_ARCHIVO);
  assert.throws(() => exigirTamanos([...Array(8).fill(MAXIMO_ARCHIVO), 1]), { codigo: "datos-demasiado-grande" });
  assert.throws(() => exigirTamanos([MAXIMO_ARCHIVO + 1]), { codigo: "datos-demasiado-grande" });
});
