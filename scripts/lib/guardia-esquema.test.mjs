// tanda: rapida
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openLedger, abrirLedgerLectura, migrate, exigirEscrituraSegura } from "./ledger.mjs";
import { exigirEsquemaCompatible, exigirEsquemaDeRuta, MOTIVO_ESQUEMA, MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { conEscritura } from "./escritura-real.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FUTURA = "9999_futuro_sintetico.sql";
const negativa = (e) => e.codigo === MOTIVO_ESQUEMA && /Instala.*restaura/.test(e.message) && !e.message.includes(FUTURA);
function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), "esquema-"));
  const ruta = join(dir, "l.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.prepare("INSERT INTO _migraciones VALUES (?, ?)").run(FUTURA, "sintetico");
  try { return fn({ dir, ruta, db }); }
  finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
}

test("V2: migrate rechaza el futuro ANTES de aplicar una migración pendiente", () => fixture(({ dir, ruta, db }) => {
  const m = join(dir, "migraciones");
  mkdirSync(m);
  writeFileSync(join(m, "0001_pendiente.sql"), "CREATE TABLE no_debe_existir(x);");
  const antes = readFileSync(ruta);
  assert.throws(() => migrate(db, m), negativa);
  assert.deepEqual(readFileSync(ruta), antes);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='no_debe_existir'").get(), undefined);
}));

test("V2: compara nombres completos, incluso migraciones ajenas de número MENOR", () => {
  const db = openLedger(":memory:");
  try {
    migrate(db, MIGRACIONES_DEL_CODIGO);
    db.prepare("INSERT INTO _migraciones VALUES (?, ?)").run("0000_ajena.sql", "sintetico");
    assert.throws(() => exigirEsquemaCompatible(db), negativa);
  } finally { db.close(); }
});

test("V2: apertura de escritura y sonda niegan sin cambiar bytes ni crear auxiliares", () => fixture(({ dir, ruta, db }) => {
  const antes = readFileSync(ruta);
  const nombres = readdirSync(dir);
  assert.throws(() => openLedger(ruta), negativa);
  assert.throws(() => exigirEsquemaDeRuta(ruta), negativa);
  assert.throws(() => exigirEscrituraSegura(ruta), negativa);
  assert.throws(() => exigirEscrituraSegura(db), negativa);
  assert.deepEqual(readFileSync(ruta), antes);
  assert.deepEqual(readdirSync(dir), nombres);
}));

test("V2: la lectura del futuro permanece permitida y no migra", () => fixture(({ ruta }) => {
  const antes = readFileSync(ruta);
  const db = abrirLedgerLectura(ruta);
  try { assert.ok(db.prepare("SELECT nombre FROM _migraciones WHERE nombre=?").get(FUTURA)); }
  finally { db.close(); }
  assert.deepEqual(readFileSync(ruta), antes);
}));

test("V2: un libro nuevo migra, el viejo compatible avanza y repetir es idempotente", () => {
  const db = openLedger(":memory:");
  try {
    assert.ok(migrate(db, MIGRACIONES_DEL_CODIGO) > 0);
    assert.equal(migrate(db, MIGRACIONES_DEL_CODIGO), 0);
    exigirEsquemaCompatible(db);
  } finally { db.close(); }
});

test("V2: el candado común niega ANTES del callback, también si sólo se iba a escribir JSON", () => fixture(({ dir, ruta }) => {
  const json = join(dir, "local.json");
  writeFileSync(json, "sintetico");
  const ejecutar = () => writeFileSync(json, "incorrecto");
  for (let n = 0; n < 2; n++) assert.throws(() => conEscritura([json], { db: ruta, acto: "reglas" }, ejecutar), negativa);
  assert.equal(readFileSync(json, "utf8"), "sintetico"); // segundo intento prueba que se liberó el candado
}));

test("V2: los CLI de modelo, JSON y libro rechazan con motivo y sin cambiar el estado", () => fixture(({ dir, ruta }) => {
  const store = join(dir, "s.jsonl");
  const etiquetas = join(dir, "etiquetas.json");
  writeFileSync(store, "sintetico\n");
  writeFileSync(etiquetas, "{}\n");
  const antes = [ruta, store, etiquetas].map((p) => readFileSync(p));
  for (const [cli, args] of [
    ["onboarding-mantenimiento", ["set-cuenta", "--etiqueta", "sintetica", "--store", store]],
    ["etiquetas", ["--quitar", "a".repeat(64), "--etiquetas", etiquetas]],
    ["verificar", ["descongelar", "--institucion", "sintetica", "--periodo", "2026-01"]],
  ]) {
    const r = spawnSync(process.execPath, [join(ROOT, "scripts", `${cli}.mjs`), ...args, "--db", ruta], {
      cwd: dir, encoding: "utf8", env: { ...process.env, FC_REGISTRO_ESCRITURA: join(dir, "historial.log") },
    });
    assert.notEqual(r.status, 0);
    assert.match(`${r.stdout}${r.stderr}`, /libro-mas-nuevo-que-el-codigo/);
    assert.doesNotMatch(`${r.stdout}${r.stderr}`, /9999_futuro|sintetico\n/);
    assert.deepEqual([ruta, store, etiquetas].map((p) => readFileSync(p)), antes);
  }
}));

test("V2: TODOS los POST de guardar/aplicar devuelven 409 antes de leer el formulario o llamar un hijo", () => fixture(({ dir, ruta }) => {
  const json = join(dir, "local.json");
  writeFileSync(json, "sintetico");
  const antes = readFileSync(ruta);
  const ctx = { rutas: { db: ruta, local: json }, ejecutar: () => { throw new Error("hijo invocado"); } };
  for (const [clave, url] of Object.entries(RUTAS).filter(([k]) => /Guardar$|Aplicar$/.test(k))) {
    const r = manejar({ metodo: "POST", ruta: url, cuerpo: {}, ctx });
    assert.equal(r.codigo, 409, clave);
    assert.match(r.cuerpo, /libro-mas-nuevo-que-el-codigo/);
    assert.match(r.cuerpo, /Instala la versión nueva/);
    assert.doesNotMatch(r.cuerpo, /9999_futuro/);
  }
  assert.deepEqual(readFileSync(ruta), antes);
  assert.equal(readFileSync(json, "utf8"), "sintetico");
}));

test("V2: una bandera --db vacía guarda el default que realmente usa el CLI", () => fixture(({ dir, ruta }) => {
  const base = join(dir, "data", "base_datos");
  mkdirSync(base, { recursive: true });
  copyFileSync(ruta, join(base, "ledger.sqlite"));
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "etiquetas.mjs"), "--quitar", "a".repeat(64), "--db", ""], {
    cwd: dir, encoding: "utf8", env: { ...process.env, FC_REGISTRO_ESCRITURA: join(dir, "historial.log") },
  });
  assert.equal(r.status, 1);
  assert.match(`${r.stdout}${r.stderr}`, /libro-mas-nuevo-que-el-codigo/);
  assert.deepEqual(readFileSync(join(base, "ledger.sqlite")), readFileSync(ruta));
}));

test("V2: intake, caja chica y pendientes también protegen sus archivos restaurables", () => fixture(({ dir, ruta }) => {
  const base = join(dir, "data", "base_datos");
  mkdirSync(base, { recursive: true });
  copyFileSync(ruta, join(base, "ledger.sqlite"));
  const transcript = join(ROOT, "tests", "fixtures", "onboarding", "transcript-completo.txt");
  for (const [cli, args, contenido] of [
    ["onboarding-intake", ["--transcript", transcript], ""],
    ["caja-chica", ["set", "--monto", "1"], "{}"],
    ["pendientes", ["add", "--titulo", "tarea-sintetica"], "[]"],
  ]) {
    const store = join(dir, `${cli}.json`);
    writeFileSync(store, contenido);
    const r = spawnSync(process.execPath, [join(ROOT, "scripts", `${cli}.mjs`), ...args, "--store", store], {
      cwd: dir, encoding: "utf8", env: { ...process.env, FC_REGISTRO_ESCRITURA: join(dir, "historial.log") },
    });
    assert.equal(r.status, 1, cli);
    assert.match(`${r.stdout}${r.stderr}`, /libro-mas-nuevo-que-el-codigo/, cli);
    assert.equal(readFileSync(store, "utf8"), contenido, cli);
    assert.deepEqual(readFileSync(join(base, "ledger.sqlite")), readFileSync(ruta));
  }
}));
