// migrate-atomico.test — dos guardas para el preámbulo de los 20 CLIs.
//
// ARREGLO 1: migrate() aplica cada migración en UNA transacción. Un .sql que falla a mitad hace
//   ROLLBACK y deja el esquema EXACTAMENTE como estaba — sin esto quedaban ALTERs a medio aplicar
//   y `_migraciones` sin la fila ⇒ re-correr daba "duplicate column" y atascaba TODOS los CLIs,
//   hasta las lecturas (ledger.mjs:34). NUNCA se toca db/migrations/: la migración rota vive en un
//   dir temporal sintético.
//
// ARREGLO 3: guard ejecutable de la convención — en cada CLI que corre migrate(), la sonda de
//   volumen exigirEscrituraSegura() va ANTES (migrate escribe; probar después es el bug que
//   re-veredicto tenía). Un test en vez de una convención que hay que recordar.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "./ledger.mjs";

// Firma del esquema: cada objeto (tabla/índice) con su SQL. En SQLite, ALTER TABLE ADD COLUMN
// reescribe el `sql` de sqlite_master, así que esto captura también las columnas agregadas.
function firmaEsquema(db) {
  return JSON.stringify(
    db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all(),
  );
}
function migracionesRegistradas(db) {
  return db.prepare("SELECT nombre FROM _migraciones ORDER BY nombre").all().map((r) => r.nombre);
}

test("ARREGLO 1 — una migración que falla a mitad hace ROLLBACK: esquema idéntico + _migraciones sin la fila; arreglada, aplica limpia", () => {
  const dir = mkdtempSync(join(tmpdir(), "mig-atomico-"));
  try {
    writeFileSync(join(dir, "0001_base.sql"), "CREATE TABLE t1 (a TEXT);\nCREATE TABLE t2 (b TEXT);");
    writeFileSync(join(dir, "0002_ok.sql"), "ALTER TABLE t1 ADD COLUMN c TEXT;");

    const db = new DatabaseSync(":memory:");
    assert.equal(migrate(db, dir), 2, "0001 y 0002 se aplican");
    const esquemaBueno = firmaEsquema(db);
    const migracionesBuenas = migracionesRegistradas(db);
    assert.deepEqual(migracionesBuenas, ["0001_base.sql", "0002_ok.sql"]);

    // 0003 ROTA: crea una tabla y una columna (que SIN transacción quedarían pegadas) y LUEGO falla.
    writeFileSync(join(dir, "0003_rota.sql"),
      "CREATE TABLE t3 (x TEXT);\nALTER TABLE t2 ADD COLUMN y TEXT;\nINSERT INTO tabla_inexistente VALUES ('z');");
    assert.throws(() => migrate(db, dir), /tabla_inexistente|no such table/, "0003 debe tirar el error hacia arriba");

    // el corazón del arreglo: NADA de 0003 quedó — ni la tabla t3, ni la columna y, ni su fila.
    assert.equal(firmaEsquema(db), esquemaBueno, "el esquema quedó EXACTAMENTE como antes de 0003 (rollback)");
    assert.deepEqual(migracionesRegistradas(db), migracionesBuenas, "_migraciones NO registró 0003");

    // arreglada la migración, la corrida siguiente la aplica limpia (sin 'table t3 already exists').
    writeFileSync(join(dir, "0003_rota.sql"), "CREATE TABLE t3 (x TEXT);\nALTER TABLE t2 ADD COLUMN y TEXT;");
    assert.equal(migrate(db, dir), 1, "0003 arreglada se aplica en la corrida siguiente");
    assert.deepEqual(migracionesRegistradas(db), ["0001_base.sql", "0002_ok.sql", "0003_rota.sql"]);
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name='t3'").all().length === 1, "t3 existe tras la migración arreglada");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ARREGLO 1 — idempotencia: re-migrar sin nada pendiente devuelve 0 y no cambia el esquema", () => {
  const dir = mkdtempSync(join(tmpdir(), "mig-idem-"));
  try {
    writeFileSync(join(dir, "0001_x.sql"), "CREATE TABLE x (a TEXT);");
    const db = new DatabaseSync(":memory:");
    assert.equal(migrate(db, dir), 1);
    const antes = firmaEsquema(db);
    assert.equal(migrate(db, dir), 0, "segunda corrida: nada pendiente");
    assert.equal(firmaEsquema(db), antes);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ─── FIX 3 — ORDER guard in the CLIs and in lib/ ─────────────────────────────────────────────
// Scans scripts/*.mjs (the CLIs) AND scripts/lib (recursive, no tests). Every file that RUNS migrate()
// must call exigirEscrituraSegura() BEFORE it. It used to look only at the first level: a lib/ module
// migrating a real database without probing the volume went unseen.
// Comments are stripped first (the prose that documents the pattern would give a false red) and only
// real `name(` calls are counted.
function stripComentarios(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

function fuentesDe(dir, { recursivo }) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) { if (recursivo) out.push(...fuentesDe(ruta, { recursivo })); continue; }
    if (e.name.endsWith(".mjs") && !e.name.endsWith(".test.mjs")) out.push(ruta);
  }
  return out;
}

/** The sources in `fuentes` that migrate without probing first. Pure over the text: the cases below test it. */
function invertidosEn(fuentes) {
  const invertidos = [];
  let revisados = 0;
  for (const [nombre, texto] of fuentes) {
    const src = stripComentarios(texto);
    const iMigrate = src.search(/\bmigrate\(/);
    if (iMigrate === -1) continue; // does not migrate (pure reader): not applicable
    const iProbe = src.search(/\bexigirEscrituraSegura\(/);
    revisados++;
    if (iProbe === -1 || iProbe > iMigrate) invertidos.push(nombre);
  }
  return { invertidos, revisados };
}

// The lib/ modules that migrate WITHOUT probing, each with its reason. The list only shrinks: a new
// entry is a module migrating a database without looking at the volume, and must say why that is safe.
const LIB_SIN_SONDA = new Map([
  ["datos-importar.mjs", "migrates a temporary COPY of the imported ledger, never the live one"],
  ["pago-hecho-sintetico.mjs", "seeds a `db` the test passes in (synthetic, in memory or in a temp folder)"],
  ["asesor/ledger-sintetico.mjs", "creates the advisor's synthetic ledger at the throwaway path it is given"],
  ["libro-disco.mjs", "probes the volume itself (`exigirVolumenApto`) before every migrate and refuses with a reason: the shared `exigirEscrituraSegura` ends the process, which would leave the household's write locks taken"],
  ["version-ensayo-previo.mjs", "migrates a private temporary COPY of the ledger to rehearse the new version, never the live one"],
]);

test("FIX 3 — in every CLI and lib/ module that migrates, exigirEscrituraSegura() precedes migrate() (probe before writing)", () => {
  const aqui = dirname(fileURLToPath(import.meta.url));
  const scriptsDir = join(aqui, "..");
  const leer = (rutas, base) => rutas.map((r) => [r.slice(base.length + 1), readFileSync(r, "utf8")]);
  const clis = invertidosEn(leer(fuentesDe(scriptsDir, { recursivo: false }), scriptsDir));
  const libs = invertidosEn(leer(fuentesDe(aqui, { recursivo: true }), aqui));
  assert.ok(clis.revisados >= 10, `expected to scan the ~12 CLIs that migrate, scanned ${clis.revisados}`);
  assert.ok(libs.revisados >= 5, `expected to scan the lib/ modules that migrate, scanned ${libs.revisados}`);
  assert.deepEqual(clis.invertidos, [], `these CLIs migrate without probing first: ${clis.invertidos.join(", ")}`);
  const sinRazon = libs.invertidos.filter((n) => !LIB_SIN_SONDA.has(n));
  assert.deepEqual(sinRazon, [], `these lib/ modules migrate without probing first and without a stated reason: ${sinRazon.join(", ")}`);
  const vencidas = [...LIB_SIN_SONDA.keys()].filter((n) => !libs.invertidos.includes(n));
  assert.deepEqual(vencidas, [], `these exceptions are no longer needed (remove them from LIB_SIN_SONDA): ${vencidas.join(", ")}`);
});

test("FIX 3 — the scanner judges ORDER: probe after, probe absent and migrate only in a comment", () => {
  const casos = [
    ["despues.mjs", "migrate(db, d); exigirEscrituraSegura(db);"],
    ["ausente.mjs", "const db = x; migrate(db, d);"],
    ["antes.mjs", "exigirEscrituraSegura(db); migrate(db, d);"],
    ["comentario.mjs", "// migrate(db) es forward-only\n/* migrate( */ const x = 1;"],
  ];
  assert.deepEqual(invertidosEn(casos).invertidos, ["despues.mjs", "ausente.mjs"]);
});

// ─── P1 — guard contra la RE-APARICIÓN de la resolución de perfil por string ────────────────────
// perfil-de-artefacto.mjs:44 lo dice por escrito: "NINGÚN otro lugar del sistema debería decidir un
// perfil; si aparece una segunda copia de esta lógica, vuelve el bug". Pasó TRES veces (ingesta,
// regresion, re-veredicto). Este guard lo vuelve ejecutable: ningún fuente .mjs (fuera del propio
// perfil-de-artefacto.mjs) puede comparar contra el literal "amex" — esa comparación ES el bug. Se
// strippean comentarios primero (la misma máquina del ARREGLO 3): la PROSA que documenta el bug
// —"args.institucion === \"amex\""— no cuenta; sólo el código.
test("P1 — ningún .mjs decide un perfil comparando contra \"amex\" (la única resolución vive en perfil-de-artefacto.mjs)", () => {
  const libDir = dirname(fileURLToPath(import.meta.url));
  const scriptsDir = join(libDir, "..");
  const fuentes = [
    ...readdirSync(scriptsDir).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")).map((f) => [`scripts/${f}`, join(scriptsDir, f)]),
    ...readdirSync(libDir).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && f !== "perfil-de-artefacto.mjs").map((f) => [`scripts/lib/${f}`, join(libDir, f)]),
    ...["pdf-estado", "ledger", "ingesta-pdf"].flatMap((d) => readdirSync(join(libDir, d)).map((f) => [`scripts/lib/${d}/${f}`, join(libDir, d, f)])),
  ];
  // comparación (==, ===, !=, !==) contra el literal "amex"/'amex', en cualquier orden. Case-insensitive
  // en el literal por si una copia usa "Amex"; el operador es lo que la delata como decisión de perfil.
  const patron = /[=!]==?\s*["']amex["']|["']amex["']\s*[=!]==?/i;
  const ofensores = [];
  for (const [nombre, ruta] of fuentes) {
    if (patron.test(stripComentarios(readFileSync(ruta, "utf8")))) ofensores.push(nombre);
  }
  assert.ok(fuentes.length >= 50, `defensa contra falso verde: esperaba escanear ≥50 fuentes, escaneé ${fuentes.length}`);
  assert.deepEqual(ofensores, [], `estos archivos re-introdujeron la resolución de perfil por string (usá resolverPerfil): ${ofensores.join(", ")}`);
});
