// The single-unit household layout. Intent: the captain asked to start with the migration and review it separately
// ("Empezar por la migración y revisarla por separado"): a synthetic existing install is migrated, local
// permissions and history stay in place, an interrupted migration reopens as one complete household without mixing,
// and a write in progress is never lost. Every install here is synthetic; no real household is read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openLedger, migrate, abrirLedgerLectura } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { crearPunto, listarPuntos, ARCHIVOS_RESTAURABLES } from "./restauracion-disco.mjs";
import { ARCHIVO_PUNTERO, DIARIO_DE_MIGRACION, DIR_GENERACIONES, dirDeGeneracion, dirRetenida, esRetenido, leerPuntero, migrarHogar, raizHogar, rutaHogar } from "./hogar-unidad.mjs";

const CLI = fileURLToPath(new URL("../hogar-unidad.mjs", import.meta.url));
const AUTOR = { quien: "titular", dispositivo: "mac", via: "terminal", acto: "prueba", entidad: "modelo" };

// What an existing install holds: household files (they move) and the installation's own state (it stays).
const DEL_HOGAR = {
  "data/base_datos/ledger.sqlite": "libro-sintetico",
  "data/estados_cuenta/banco-a/2026-01.pdf": "pdf-sintetico",
  "data/reclasificaciones.json": '{"sintetico":1}',
  "data/onboarding/sesiones.jsonl": '{"s":1}\n',
  "config/oraculo-cuentas.json": '{"cuentas":[]}',
  "output/tablero.html": "<p>sintetico</p>",
};
const DE_LA_INSTALACION = {
  "data/hogar/sesiones.json": '{"telefono":"A","revocada":true}',
  "data/tablero/sesiones.json": "{}",
  "data/asesor/clave": "clave-sintetica",
  "data/asesor/bitacora.jsonl": '{"pregunta":1}\n',
  "data/restauracion/2026-01-01-manual-x/manifiesto.json": "{}",
  "data/version-instalada.json": '{"formato":1}',
  "data/invocaciones-escritura.log": '{"comando":"x"}\n',
};

function escribir(raiz, archivos) {
  for (const [rel, texto] of Object.entries(archivos)) {
    mkdirSync(dirname(join(raiz, rel)), { recursive: true });
    writeFileSync(join(raiz, rel), texto);
  }
}
function instalacion(fn) {
  const raiz = mkdtempSync(join(tmpdir(), "hogar-unidad-"));
  escribir(raiz, { ...DEL_HOGAR, ...DE_LA_INSTALACION });
  try { return fn(raiz); } finally { rmSync(raiz, { recursive: true, force: true }); }
}
function archivos(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? archivos(join(dir, e.name), base) : [join(dir, e.name).slice(base.length + 1)]);
}
const contenido = (raiz, rel) => readFileSync(join(raiz, rel), "utf8");

test("an install in the legacy layout resolves to itself: paths come back exactly as before", () => instalacion((raiz) => {
  assert.equal(raizHogar(raiz), raiz);
  assert.equal(rutaHogar("data/base_datos/ledger.sqlite"), "data/base_datos/ledger.sqlite");
  assert.equal(rutaHogar("data/base_datos/ledger.sqlite", raiz), join(raiz, "data/base_datos/ledger.sqlite"));
  assert.equal(leerPuntero(raiz), null);
}));

test("migrating moves the household into one generation named by a pointer, and the folders it leaves are gone", () => instalacion((raiz) => {
  assert.equal(migrarHogar(raiz), true);
  const id = leerPuntero(raiz);
  const unidad = dirDeGeneracion(raiz, id);
  assert.equal(raizHogar(raiz), unidad);
  for (const [rel, texto] of Object.entries(DEL_HOGAR)) {
    assert.equal(contenido(unidad, rel), texto, rel);
    assert.equal(existsSync(join(raiz, rel)), false, `${rel} must not stay in two places`);
  }
  assert.equal(existsSync(join(raiz, "config")), false);
  assert.equal(existsSync(join(raiz, "output")), false);
  assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), false);
  assert.equal(rutaHogar("data/base_datos/ledger.sqlite", raiz), join(unidad, "data/base_datos/ledger.sqlite"));
  assert.equal(migrarHogar(raiz), false, "a migrated install has nothing left to migrate");
}));

test("local permissions and history stay in place: same path, bytes and file identity after the migration", () => instalacion((raiz) => {
  const antes = Object.keys(DE_LA_INSTALACION).map((rel) => { const s = statSync(join(raiz, rel)); return [rel, s.ino, s.mtimeMs]; });
  migrarHogar(raiz);
  for (const [rel, ino, mtimeMs] of antes) {
    const s = statSync(join(raiz, rel));
    assert.equal(contenido(raiz, rel), DE_LA_INSTALACION[rel], rel);
    assert.equal(s.ino, ino, `${rel} was moved or rewritten`);
    assert.equal(s.mtimeMs, mtimeMs, rel);
    assert.equal(rutaHogar(rel, raiz), join(raiz, rel), `${rel} must resolve to the installation, not to a generation`);
  }
  assert.deepEqual(archivos(join(raiz, "data")).sort(), Object.keys(DE_LA_INSTALACION).map((r) => r.slice("data/".length)).sort());
}));

test("which paths stay with the installation is one pure rule", () => {
  for (const rel of Object.keys(DE_LA_INSTALACION)) assert.equal(esRetenido(rel), true, rel);
  for (const rel of Object.keys(DEL_HOGAR)) assert.equal(esRetenido(rel), false, rel);
  assert.equal(esRetenido("config/hogar/x"), false);
  assert.equal(esRetenido("data"), false);
});

test("an interruption after any number of moves reopens as ONE complete household, never a mix", () => {
  const total = Object.keys(DEL_HOGAR).length;
  const entradas = (() => { let n = 0; instalacion((raiz) => { migrarHogar(raiz, { alMover: () => n++ }); }); return n; })();
  assert.ok(entradas >= 5, "the synthetic install must have several entries to interrupt between");
  for (let corte = 0; corte <= entradas; corte++) {
    instalacion((raiz) => {
      let movidas = 0;
      const interrumpida = () => migrarHogar(raiz, { alMover: () => { if (++movidas === corte) throw new Error("interrupcion-sintetica"); } });
      if (corte === 0) { /* an interruption before any move: the journal alone */ writeFileSync(join(raiz, DIARIO_DE_MIGRACION), JSON.stringify({ formato: 1, id: "11111111-2222-4333-8444-555555555555" })); }
      else assert.throws(interrumpida, /interrupcion-sintetica/);
      assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), true, `cut ${corte}: the journal marks the move as unfinished`);
      assert.equal(leerPuntero(raiz), null, `cut ${corte}: no pointer before the last move`);

      const unidad = raizHogar(raiz); // reopening is what finishes it
      assert.notEqual(unidad, raiz, `cut ${corte}`);
      for (const [rel, texto] of Object.entries(DEL_HOGAR)) {
        assert.equal(contenido(unidad, rel), texto, `cut ${corte}: ${rel}`);
        assert.equal(existsSync(join(raiz, rel)), false, `cut ${corte}: ${rel} left behind`);
      }
      for (const [rel, texto] of Object.entries(DE_LA_INSTALACION)) assert.equal(contenido(raiz, rel), texto, `cut ${corte}: ${rel}`);
      assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), false, `cut ${corte}`);
      assert.equal(archivos(unidad).length, total, `cut ${corte}: the generation holds exactly the household`);
      assert.deepEqual(readdirSync(join(raiz, DIR_GENERACIONES)), [leerPuntero(raiz)], `cut ${corte}: one generation`);
    });
  }
});

test("an entry that exists in both the old folders and the new generation is refused, not merged", () => instalacion((raiz) => {
  assert.throws(() => migrarHogar(raiz, { alMover: () => { throw new Error("interrupcion-sintetica"); } }), /interrupcion-sintetica/);
  const id = JSON.parse(readFileSync(join(raiz, DIARIO_DE_MIGRACION), "utf8")).id;
  // The same entry reappears in the legacy folder (a stale writer, or a copy restored by hand).
  escribir(raiz, { "data/estados_cuenta/banco-b/2026-02.pdf": "otro" });
  mkdirSync(join(dirDeGeneracion(raiz, id), "data/estados_cuenta"), { recursive: true });
  assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-mezclado");
  assert.equal(leerPuntero(raiz), null, "no pointer is written over a mixed household");
  assert.equal(contenido(raiz, "data/estados_cuenta/banco-b/2026-02.pdf"), "otro");
}));

test("a pointer to a generation that is missing is refused instead of falling back to the old folders", () => instalacion((raiz) => {
  writeFileSync(join(raiz, ARCHIVO_PUNTERO), "11111111-2222-4333-8444-555555555555\n");
  assert.throws(() => raizHogar(raiz), (e) => e.codigo === "hogar-incompleto");
  writeFileSync(join(raiz, ARCHIVO_PUNTERO), "../../etc\n");
  assert.throws(() => raizHogar(raiz), (e) => e.codigo === "hogar-puntero-invalido");
}));

test("a write lock held by another act stops the migration before anything moves", () => instalacion((raiz) => {
  const candado = tomarCandados([join(raiz, "data", ARCHIVOS_RESTAURABLES[0])], AUTOR);
  try { assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-escritura-en-curso"); }
  finally { candado.liberar(); }
  for (const [rel, texto] of Object.entries(DEL_HOGAR)) assert.equal(contenido(raiz, rel), texto, rel);
  assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), false);
  assert.equal(leerPuntero(raiz), null);
}));

test("a writer that already holds a household file open keeps writing into the migrated household", () => instalacion((raiz) => {
  const ruta = join(raiz, "data/reclasificaciones.json");
  const fd = openSync(ruta, "a");
  try {
    migrarHogar(raiz);
    writeSync(fd, "\n// escrito-durante-la-migracion");
    assert.equal(fstatSync(fd).nlink, 1);
  } finally { closeSync(fd); }
  assert.equal(contenido(raizHogar(raiz), "data/reclasificaciones.json"), '{"sintetico":1}\n// escrito-durante-la-migracion');
}));

test("a household folder that is a link is not migrated", () => instalacion((raiz) => {
  rmSync(join(raiz, "output"), { recursive: true });
  const fuera = mkdtempSync(join(tmpdir(), "hogar-fuera-"));
  symlinkSync(fuera, join(raiz, "output"));
  try {
    assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-no-migrable");
    assert.equal(contenido(raiz, "data/reclasificaciones.json"), DEL_HOGAR["data/reclasificaciones.json"]);
    assert.equal(leerPuntero(raiz), null);
  } finally { rmSync(fuera, { recursive: true, force: true }); }
}));

test("restore points keep living with the installation while the ledger they copy lives in the generation", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "hogar-unidad-"));
  try {
    const libro = join(raiz, "data", ARCHIVOS_RESTAURABLES[0]);
    const db = openLedger(libro);
    migrate(db, MIGRACIONES_DEL_CODIGO);
    db.exec("CREATE TABLE marca_sintetica (v TEXT); INSERT INTO marca_sintetica VALUES ('antes');");
    db.close();
    escribir(raiz, DE_LA_INSTALACION);
    migrarHogar(raiz);
    const datos = rutaHogar("data", raiz);
    assert.equal(dirRetenida(datos), join(raiz, "data"));
    const punto = await crearPunto({ raizDatos: datos, motivo: "manual" });
    assert.equal(existsSync(join(raiz, "data", "restauracion", punto.id, "manifiesto.json")), true);
    assert.equal(existsSync(join(datos, "restauracion")), false, "no second set of restore points inside the generation");
    assert.deepEqual(listarPuntos({ raizDatos: datos }).filter((p) => p.ok).map((p) => p.id), [punto.id]);
    const copia = abrirLedgerLectura(join(raiz, "data", "restauracion", punto.id, "contenido", ARCHIVOS_RESTAURABLES[0]));
    try { assert.deepEqual(copia.prepare("SELECT v FROM marca_sintetica").all().map((f) => f.v), ["antes"]); } finally { copia.close(); }
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("the CLI prints where a household file is now, and refuses anything outside the household", () => instalacion((raiz) => {
  const correr = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: raiz, encoding: "utf8" });
  assert.equal(correr("ruta", "data/reclasificaciones.json").stdout.trim(), "data/reclasificaciones.json");
  migrarHogar(raiz);
  assert.equal(correr("ruta", "data/reclasificaciones.json").stdout.trim(), join(realpathSync(raizHogar(raiz)), "data/reclasificaciones.json"));
  assert.equal(correr("ruta", "data/hogar/sesiones.json").stdout.trim(), "data/hogar/sesiones.json");
  for (const mala of [["ruta", "../x"], ["ruta", "data/../../x"], ["ruta", "scripts/lib"], ["ruta"], ["migrar", "extra"], ["--bd", "x"]]) assert.equal(correr(...mala).status, 2, mala.join(" "));
}));
