// The single-unit household layout. Intent: a synthetic existing install is migrated into one unit, local permissions
// and history stay in place, an interrupted migration (an exception or a killed process) reopens as one complete
// household without mixing two, and a write in progress is never lost. Every install here is synthetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, closeSync, cpSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openLedger, migrate, abrirLedgerLectura } from "./ledger.mjs";
import { abrirEnrolamiento, conSesiones, guardarPersonas, sesionesDeHogar } from "./hogar-disco.mjs";
import { enrolar } from "./sesiones-telefono.mjs";
import { actualizarSesiones, leerVentana } from "./sesiones-disco.mjs";
import { sortearCodigo } from "./pagos-app.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { inventarioDeCandados, raizDeCandados, retirarCandadoHuerfano, rutaDelCandado, tomarCandados } from "./candado-escritura.mjs";
import { crearPunto, listarPuntos, ARCHIVOS_RESTAURABLES } from "./restauracion-disco.mjs";
import { ARCHIVO_PUNTERO, DIARIO_DE_MIGRACION, DIR_GENERACIONES, dirDeGeneracion, dirRetenida, esRetenido, leerPuntero, migrarHogar, raizHogar, recuperarHogar, rutaAnterior, rutaHogar } from "./hogar-unidad.mjs";
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";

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
  "data/ocultar-montos": "montos ocultos\n",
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
  assert.equal(esRetenido("data/Hogar/sesiones.json"), true, "a volume that ignores case names the same entry");
  assert.equal(esRetenido("data/.oferta-1234"), true);
  assert.equal(esRetenido("data/.version-1234"), true);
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
      if (corte === 0) { /* an interruption before any move: the journal alone */ writeFileSync(join(raiz, DIARIO_DE_MIGRACION), JSON.stringify({ formato: 1, id: "11111111-2222-4333-8444-555555555555", entradas: [...new Set(Object.keys(DEL_HOGAR).map((r) => r.split("/").slice(0, 2).join("/")))] })); }
      else assert.throws(interrumpida, /interrupcion-sintetica/);
      assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), true, `cut ${corte}: the journal marks the move as unfinished`);
      assert.equal(leerPuntero(raiz), null, `cut ${corte}: no pointer before the last move`);

      assert.throws(() => raizHogar(raiz), (e) => e.codigo === "hogar-migracion-pendiente", `cut ${corte}: a reader never finishes a move by itself`);
      assert.equal(recuperarHogar(raiz), true, `cut ${corte}`);
      const unidad = raizHogar(raiz);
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

// Mutating a path inside a generation back to the one it had before the migration, which the write log names.
test("a path inside a generation maps back to the legacy path of the same file", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  assert.equal(rutaAnterior(join("/x", DIR_GENERACIONES, id, "data/etiquetas.json")), join("/x", "data/etiquetas.json"));
  assert.equal(rutaAnterior("/x/data/etiquetas.json"), "/x/data/etiquetas.json");
});

test("a process killed in the middle of the migration leaves locks and a journal that the normal opening recovers", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "hogar-unidad-"));
  const candados = mkdtempSync(join(tmpdir(), "hogar-candados-"));
  const env = { ...process.env, FC_CANDADOS_RAIZ: candados };
  delete env.NODE_TEST_CONTEXT;
  try {
    escribir(raiz, { ...DEL_HOGAR, ...DE_LA_INSTALACION });
    const modulo = pathToFileURL(fileURLToPath(new URL("./hogar-unidad.mjs", import.meta.url))).href;
    const hijo = spawn(process.execPath, ["--input-type=module", "-e", `import { migrarHogar } from ${JSON.stringify(modulo)}; let n = 0; migrarHogar(process.argv[1], { alMover: () => { if (++n === 2) process.kill(process.pid, "SIGKILL"); } });`, raiz], { env, stdio: "ignore" });
    const senal = await new Promise((ok) => hijo.on("exit", (_c, sig) => ok(sig)));
    assert.equal(senal, "SIGKILL");
    assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), true);
    const lista = spawnSync(process.execPath, ["--input-type=module", "-e", `import { inventarioDeCandados } from ${JSON.stringify(pathToFileURL(fileURLToPath(new URL("./candado-escritura.mjs", import.meta.url))).href)}; console.log(JSON.stringify([...new Set(inventarioDeCandados().map((c) => c.estado))]))`], { env, encoding: "utf8" });
    assert.deepEqual(JSON.parse(lista.stdout), ["huerfano"], "the killed migrator left its locks behind");
    const abrir = spawnSync(process.execPath, [CLI, "recuperar"], { cwd: raiz, env, encoding: "utf8" });
    assert.equal(abrir.status, 0, abrir.stderr);
    const unidad = raizHogar(raiz);
    for (const [rel, texto] of Object.entries(DEL_HOGAR)) assert.equal(contenido(unidad, rel), texto, rel);
    for (const [rel, texto] of Object.entries(DE_LA_INSTALACION)) assert.equal(contenido(raiz, rel), texto, rel);
    assert.deepEqual(readdirSync(join(raiz, DIR_GENERACIONES)), [leerPuntero(raiz)]);
    assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), false);
  } finally { rmSync(raiz, { recursive: true, force: true }); rmSync(candados, { recursive: true, force: true }); }
});

test("a lock left by a dead process of ANOTHER act is not retired by the migration", () => instalacion((raiz) => {
  const candados = mkdtempSync(join(tmpdir(), "hogar-candados-"));
  const previo = process.env.FC_CANDADOS_RAIZ;
  process.env.FC_CANDADOS_RAIZ = candados;
  try {
    const hijo = spawnSync(process.execPath, ["--input-type=module", "-e", `import { tomarCandados } from ${JSON.stringify(pathToFileURL(fileURLToPath(new URL("./candado-escritura.mjs", import.meta.url))).href)}; tomarCandados([process.argv[1]], { quien: "titular", dispositivo: "mac", via: "terminal", acto: "otro-acto", entidad: "modelo" });`, join(raiz, "data", ARCHIVOS_RESTAURABLES[0])], { env: { ...process.env, NODE_TEST_CONTEXT: "" }, encoding: "utf8" });
    assert.equal(hijo.status, 0, hijo.stderr);
    // The writer holds its file and the household resource every writer shares.
    assert.deepEqual(inventarioDeCandados().map((c) => c.estado), ["huerfano", "huerfano"]);
    assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-escritura-en-curso");
    assert.equal(inventarioDeCandados().length, 2, "the other act's locks are still there");
  } finally { if (previo === undefined) delete process.env.FC_CANDADOS_RAIZ; else process.env.FC_CANDADOS_RAIZ = previo; rmSync(candados, { recursive: true, force: true }); }
}));

test("a journal that is not the format this code wrote is refused before anything moves", () => instalacion((raiz) => {
  for (const texto of ["null", "{}", '{"formato":1,"id":"11111111-2222-4333-8444-555555555555"}', '{"formato":1,"id":"11111111-2222-4333-8444-555555555555","entradas":["data/../../x"]}', '{"formato":1,"id":"11111111-2222-4333-8444-555555555555","entradas":["data/hogar"]}', '{"formato":1,"id":"11111111-2222-4333-8444-555555555555","entradas":["data/base_datos","data/base_datos"]}', '{"formato":1,"id":"11111111-2222-4333-8444-555555555555","entradas":["data/."]}']) {
    writeFileSync(join(raiz, DIARIO_DE_MIGRACION), texto);
    assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-diario-invalido", texto);
    for (const [rel, t] of Object.entries(DEL_HOGAR)) assert.equal(contenido(raiz, rel), t, rel);
  }
}));

test("a journaled entry that is in neither place is refused instead of publishing a household with a hole", () => instalacion((raiz) => {
  writeFileSync(join(raiz, DIARIO_DE_MIGRACION), JSON.stringify({ formato: 1, id: "11111111-2222-4333-8444-555555555555", entradas: ["data/no-existe-en-ningun-lado", "data/base_datos", "data/estados_cuenta", "data/reclasificaciones.json", "data/onboarding", "config/oraculo-cuentas.json", "output/tablero.html"] }));
  assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-incompleto");
  assert.equal(leerPuntero(raiz), null);
}));

test("a link among the entries, or a linked generations folder, stops the migration before the first move", () => {
  instalacion((raiz) => {
    const fuera = mkdtempSync(join(tmpdir(), "hogar-fuera-"));
    try {
      symlinkSync(fuera, join(raiz, "data", "enlace"));
      assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-no-migrable");
      assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), false, "nothing was written");
      assert.equal(contenido(raiz, "data/reclasificaciones.json"), DEL_HOGAR["data/reclasificaciones.json"]);
    } finally { rmSync(fuera, { recursive: true, force: true }); }
  });
  instalacion((raiz) => {
    const fuera = mkdtempSync(join(tmpdir(), "hogar-fuera-"));
    try {
      symlinkSync(fuera, join(raiz, DIR_GENERACIONES));
      assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-no-migrable");
      assert.deepEqual(readdirSync(fuera), [], "nothing was moved through the link");
      assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), false);
    } finally { rmSync(fuera, { recursive: true, force: true }); }
  });
});

test("after the migration a writer that resolved the old path is refused, while the installation's own files still take locks", () => instalacion((raiz) => {
  migrarHogar(raiz);
  assert.throws(() => tomarCandados([join(raiz, "data", "reclasificaciones.json")], AUTOR), (e) => e.codigo === "hogar-migrado");
  const dentro = tomarCandados([join(rutaHogar("data", raiz), "reclasificaciones.json")], AUTOR);
  dentro.liberar();
  const propio = tomarCandados([join(raiz, "data", "version-instalada.json"), join(raiz, "data", "restauracion")], AUTOR);
  propio.liberar();
  assert.equal(existsSync(join(raiz, "data", "reclasificaciones.json")), false, "the refused writer created nothing in the old folders");
}));

test("the CLI path lookup finishes an interrupted move first, so a launcher never creates a folder beside a moved one", () => instalacion((raiz) => {
  assert.throws(() => migrarHogar(raiz, { alMover: () => { throw new Error("interrupcion-sintetica"); } }), /interrupcion-sintetica/);
  const r = spawnSync(process.execPath, [CLI, "ruta", "data/estados_cuenta"], { cwd: raiz, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), join(realpathSync(raizHogar(raiz)), "data/estados_cuenta"));
  assert.equal(existsSync(join(raiz, "data", "estados_cuenta")), false);
}));

test("a second migrator that saw no pointer before the locks finds the first one's pointer under them and publishes nothing", () => instalacion((raiz) => {
  let primero;
  assert.equal(migrarHogar(raiz, { antesDeCandados: () => { primero = migrarHogar(raiz); } }), false);
  assert.equal(primero, true);
  assert.equal(readdirSync(join(raiz, DIR_GENERACIONES)).length, 1, "one generation, not two");
  assert.equal(contenido(raizHogar(raiz), "data/reclasificaciones.json"), DEL_HOGAR["data/reclasificaciones.json"]);
}));

const LIB = (n) => pathToFileURL(fileURLToPath(new URL(`./${n}`, import.meta.url))).href;
const SCRIPTS = fileURLToPath(new URL("..", import.meta.url));

/** Runs `codigo` (an ES module body) in its own process; `kill` makes it die by SIGKILL. */
function proceso(codigo, args, env) {
  return new Promise((ok) => spawn(process.execPath, ["--input-type=module", "-e", codigo, ...args], { env, stdio: "ignore" }).on("exit", (_c, sig) => ok(sig)));
}
const entornoSinPrueba = (candados) => { const env = { ...process.env, FC_CANDADOS_RAIZ: candados }; delete env.NODE_TEST_CONTEXT; return env; };

/** A synthetic finco.app (code copied from this tree, no tests) plus the folder it uses; `reabrir` is the installer's own opening. */
function paqueteSintetico(tmp, candados) {
  const app = join(tmp, "finco.app"), res = join(app, "Contents", "Resources"), uso = join(tmp, "uso");
  mkdirSync(join(res, "bin"), { recursive: true });
  cpSync(SCRIPTS, join(res, "codigo", "scripts"), { recursive: true, filter: (o) => !o.endsWith(".test.mjs") });
  cpSync(fileURLToPath(new URL("../../ops", import.meta.url)), join(res, "codigo", "ops"), { recursive: true });
  for (const d of ["db", "onboarding"]) mkdirSync(join(res, "codigo", d), { recursive: true });
  cpSync(fileURLToPath(new URL("../../db/migrations", import.meta.url)), join(res, "codigo", "db", "migrations"), { recursive: true });
  for (const f of ["perfiles.json", "taxonomy.json"]) cpSync(fileURLToPath(new URL(`../../${f}`, import.meta.url)), join(res, "codigo", f));
  writeFileSync(join(res, "version"), "v1.0-prueba\n");
  cpSync(fileURLToPath(new URL("../../instalador/fonts.conf", import.meta.url)), join(res, "fonts.conf"));
  cpSync(fileURLToPath(new URL("../../instalador/preparar.sh", import.meta.url)), join(res, "preparar.sh"));
  cpSync(fileURLToPath(new URL("../../instalador/servidor.sh", import.meta.url)), join(res, "bin", "servidor.sh"));
  symlinkSync(process.execPath, join(res, "bin", "node"));
  const entorno = { PATH: `${dirname(process.execPath)}:/usr/sbin:/usr/bin:/bin`, HOME: tmp, TMPDIR: tmp, FINCO_CARPETA: uso, FC_CANDADOS_RAIZ: candados };
  const reabrir = () => spawnSync("sh", ["-c", `PAQUETE='${app}'; . '${join(res, "preparar.sh")}'; preparar_uso`], { cwd: tmp, env: entorno, encoding: "utf8" });
  return { app, res, uso, entorno, reabrir };
}

test("a migrator killed by SIGKILL is recovered by the packaged installer's own reopening, in the folder the household lives in", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "hogar-paquete-"));
  const candados = join(tmp, "candados");
  try {
    const { uso, reabrir } = paqueteSintetico(tmp, candados);
    assert.equal(reabrir().status, 0, "first opening copies the code");
    assert.equal(existsSync(join(tmp, "data")), false, "the tray is made inside the installation, never in the launcher's folder");
    escribir(uso, { ...DEL_HOGAR, ...DE_LA_INSTALACION });
    const senal = await proceso(`import { migrarHogar } from ${JSON.stringify(pathToFileURL(join(uso, "scripts/lib/hogar-unidad.mjs")).href)}; let n = 0; migrarHogar(process.argv[1], { alMover: () => { if (++n === 2) process.kill(process.pid, "SIGKILL"); } });`, [uso], entornoSinPrueba(candados));
    assert.equal(senal, "SIGKILL");
    assert.equal(existsSync(join(uso, DIARIO_DE_MIGRACION)), true);
    const r = reabrir();
    assert.equal(r.status, 0, r.stderr);
    const unidad = raizHogar(uso);
    for (const [rel, texto] of Object.entries(DEL_HOGAR)) assert.equal(contenido(unidad, rel), texto, rel);
    assert.equal(existsSync(join(uso, "data", "estados_cuenta")), false, "no second tray beside the moved one");
    assert.equal(existsSync(join(unidad, "data", "estados_cuenta")), true);
    for (const [rel, texto] of Object.entries(DE_LA_INSTALACION)) assert.equal(contenido(uso, rel), texto, rel);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test("after a killed migration the packaged launcher (servidor.sh, then app.sh) opens the SAME synthetic SQLite ledger", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "hogar-paquete-"));
  const candados = join(tmp, "candados");
  const puerto = String(await puertoDeDescarte());
  const { app, uso, entorno, reabrir } = paqueteSintetico(tmp, candados);
  let lanzador;
  const cerrar = () => spawnSync("bash", [join(uso, "ops", "app.sh"), "cerrar"], { cwd: uso, env: { ...entorno, PUERTO_APP: puerto }, encoding: "utf8" });
  try {
    assert.equal(reabrir().status, 0);
    mkdirSync(join(uso, "data", "base_datos"), { recursive: true });
    const libro = join(uso, "data", "base_datos", "ledger.sqlite");
    const db = openLedger(libro);
    migrate(db, MIGRACIONES_DEL_CODIGO);
    db.exec("CREATE TABLE IF NOT EXISTS sintetica (n INTEGER); INSERT INTO sintetica VALUES (7)");
    db.close();
    const ino = statSync(libro).ino;
    escribir(uso, { "data/estados_cuenta/banco-a/2026-01.pdf": "pdf-sintetico", "data/version-instalada.json": '{"formato":1}' });
    const senal = await proceso(`import { migrarHogar } from ${JSON.stringify(pathToFileURL(join(uso, "scripts/lib/hogar-unidad.mjs")).href)}; let n = 0; migrarHogar(process.argv[1], { alMover: () => { if (++n === 2) process.kill(process.pid, "SIGKILL"); } });`, [uso], entornoSinPrueba(candados));
    assert.equal(senal, "SIGKILL");
    // The launcher stays in the foreground while the app lives: read its output until the one-use entry link appears.
    const salida = join(tmp, "servidor.out"), fd = openSync(salida, "w");
    lanzador = spawn("sh", [join(app, "Contents", "Resources", "bin", "servidor.sh")], { cwd: tmp, env: { ...entorno, PUERTO_APP: puerto, FC_ABRIR: "echo", FC_LOG: join(tmp, "finco.log") }, stdio: ["ignore", fd, fd] });
    closeSync(fd);
    const limite = Date.now() + 45000;
    while (!/127\.0\.0\.1:\d+\/entrar/.test(readFileSync(salida, "utf8")) && lanzador.exitCode === null && Date.now() < limite) await new Promise((ok) => setTimeout(ok, 200));
    const texto = readFileSync(salida, "utf8");
    assert.match(texto, /127\.0\.0\.1:\d+\/entrar/, `${texto}\n${existsSync(join(tmp, "finco.log")) ? readFileSync(join(tmp, "finco.log"), "utf8") : ""}`);
    assert.equal(existsSync(join(uso, DIARIO_DE_MIGRACION)), false, "the launcher finished the move first");
    const nuevo = join(raizHogar(uso), "data", "base_datos", "ledger.sqlite");
    assert.equal(statSync(nuevo).ino, ino, "the ledger the app opened is the same file");
    assert.equal(existsSync(libro), false, "no second ledger in the old layout");
    const lectura = abrirLedgerLectura(nuevo);
    assert.deepEqual(lectura.prepare("SELECT n FROM sintetica").all().map((f) => f.n), [7]);
    lectura.close();
  } finally { cerrar(); lanzador?.kill(); rmSync(tmp, { recursive: true, force: true }); }
});

test("locks a migrator left after it removed its journal are retired by `recuperar`, and only its own", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "hogar-unidad-"));
  const candados = mkdtempSync(join(tmpdir(), "hogar-candados-"));
  const env = entornoSinPrueba(candados);
  try {
    escribir(raiz, { ...DEL_HOGAR, ...DE_LA_INSTALACION });
    assert.equal(migrarHogar(raiz), true);
    const toma = (acto, rel) => `import { tomarCandados } from ${JSON.stringify(LIB("candado-escritura.mjs"))}; tomarCandados([process.argv[1]], { quien: "titular", dispositivo: "mac", via: "terminal", acto: ${JSON.stringify(acto)}, entidad: "modelo" }, undefined, { sinVerificarHogar: true }); process.kill(process.pid, "SIGKILL");`;
    assert.equal(await proceso(toma("hogar.migrar"), [join(raiz, "data", ARCHIVOS_RESTAURABLES[0])], env), "SIGKILL");
    assert.equal(await proceso(toma("otro-acto"), [join(raiz, "data", ARCHIVOS_RESTAURABLES[1])], env), "SIGKILL");
    const abrir = spawnSync(process.execPath, [CLI, "recuperar"], { cwd: raiz, env, encoding: "utf8" });
    assert.equal(abrir.status, 0, abrir.stderr);
    const restantes = spawnSync(process.execPath, ["--input-type=module", "-e", `import { inventarioDeCandados } from ${JSON.stringify(LIB("candado-escritura.mjs"))}; console.log(JSON.stringify(inventarioDeCandados().map((c) => c.dueno.autor.acto)))`], { env, encoding: "utf8" });
    assert.deepEqual(JSON.parse(restantes.stdout), ["otro-acto"]);
  } finally { rmSync(raiz, { recursive: true, force: true }); rmSync(candados, { recursive: true, force: true }); }
});

test("a resumed migration refuses what its journal does not list, and a link inside an entry that has not moved", () => {
  instalacion((raiz) => {
    const id = "11111111-2222-4333-8444-555555555555";
    const todas = ["data/base_datos", "data/estados_cuenta", "data/reclasificaciones.json", "data/onboarding", "config/oraculo-cuentas.json", "output/tablero.html"];
    writeFileSync(join(raiz, DIARIO_DE_MIGRACION), JSON.stringify({ formato: 1, id, entradas: todas }));
    writeFileSync(join(raiz, "data", "nuevo-no-previsto.json"), "{}");
    assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-mezclado");
    rmSync(join(raiz, "data", "nuevo-no-previsto.json"));
    symlinkSync(join(raiz, "config"), join(raiz, "data", "estados_cuenta", "enlace"));
    assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-no-migrable");
    assert.equal(leerPuntero(raiz), null);
    assert.equal(contenido(raiz, "data/reclasificaciones.json"), DEL_HOGAR["data/reclasificaciones.json"], "nothing moved");
  });
});

test("a journal that is not a regular file is refused before it is read", () => instalacion((raiz) => {
  mkdirSync(join(raiz, DIARIO_DE_MIGRACION));
  assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-diario-invalido");
}));

test("custodia-ingreso run with the old path after the household moved writes nothing in the old layout and says so", () => instalacion((raiz) => {
  assert.equal(migrarHogar(raiz), true);
  const archivo = join(raiz, "ingreso-sintetico.csv");
  writeFileSync(archivo, "a,b\n1,2\n");
  const candados = mkdtempSync(join(tmpdir(), "hogar-candados-"));
  try {
    const r = spawnSync(process.execPath, [join(SCRIPTS, "custodia-ingreso.mjs"), "--file", archivo, "--institucion", "banco-sintetico", "--periodo", "2026-01", "--registro", join(raiz, "data", "registro_ingreso.md")], { cwd: raiz, env: { ...process.env, FC_CANDADOS_RAIZ: candados }, encoding: "utf8" });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /NO REGISTRADO/);
    assert.doesNotMatch(r.stdout, /REGISTRADO —/);
    assert.equal(existsSync(join(raiz, "data", "registro_ingreso.md")), false);
  } finally { rmSync(candados, { recursive: true, force: true }); }
}));

test("a phone session revoked while a migration is interrupted is still denied after the household reopens", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "hogar-unidad-"));
  const candados = mkdtempSync(join(tmpdir(), "hogar-candados-"));
  const env = entornoSinPrueba(candados);
  try {
    escribir(raiz, { ...DEL_HOGAR, ...DE_LA_INSTALACION });
    rmSync(join(raiz, "data", "hogar"), { recursive: true });
    const dir = join(raiz, "data", "hogar");
    guardarPersonas(dir, [{ persona: "titular", nombre: "Titular", login: "t", rol: "capitan" }]);
    const codigo = sortearCodigo();
    abrirEnrolamiento(dir, "titular", codigo);
    conSesiones(dir, "titular", ({ sesiones, ventana }) => actualizarSesiones(sesiones, (actuales) => {
      const e = enrolar({ ventana: leerVentana(ventana), tecleado: codigo, ip: "100.64.0.1", quienEs: () => ({ id: "n1", nombre: "telefono" }), sesiones: actuales, ahora: new Date() });
      return { ...e, cambio: e.ok };
    }));
    assert.deepEqual(sesionesDeHogar(dir).map((s) => s.estado), ["viva"], "a valid phone session exists before the move");
    const senal = await proceso(`import { migrarHogar } from ${JSON.stringify(LIB("hogar-unidad.mjs"))}; let n = 0; migrarHogar(process.argv[1], { alMover: () => { if (++n === 2) process.kill(process.pid, "SIGKILL"); } });`, [raiz], env);
    assert.equal(senal, "SIGKILL");
    const r = spawnSync(process.execPath, [join(SCRIPTS, "hogar.mjs"), "revocar", "todo"], { cwd: raiz, env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Sesiones revocadas: 1\b/);
    assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), true, "revoking never finishes or starts a move");
    const abrir = spawnSync(process.execPath, [CLI, "recuperar"], { cwd: raiz, env, encoding: "utf8" });
    assert.equal(abrir.status, 0, abrir.stderr);
    assert.equal(existsSync(join(raiz, DIARIO_DE_MIGRACION)), false);
    assert.deepEqual(sesionesDeHogar(dir).map((s) => s.estado).filter((e) => e === "viva"), [], "the revocation is still in force after the reopen");
  } finally { rmSync(raiz, { recursive: true, force: true }); rmSync(candados, { recursive: true, force: true }); }
});

test("a writer of ANY household file excludes the migration, and the migration excludes it back", () => instalacion((raiz) => {
  // The file name is not one the migration lists: the shared household resource is what excludes.
  const escritor = tomarCandados([join(raiz, "data", "informe-que-nadie-lista.md")], AUTOR);
  assert.throws(() => migrarHogar(raiz), (e) => e.codigo === "hogar-escritura-en-curso");
  assert.equal(leerPuntero(raiz), null);
  escritor.liberar();
  // Another process, sharing this process's lock root, tries to write while the migration is half done.
  let escritorDuranteLaMigracion = null;
  const env = { ...process.env, FC_CANDADOS_RAIZ: raizDeCandados() };
  delete env.NODE_TEST_CONTEXT;
  migrarHogar(raiz, { alMover: () => {
    escritorDuranteLaMigracion ??= spawnSync(process.execPath, ["--input-type=module", "-e", `import { tomarCandados } from ${JSON.stringify(LIB("candado-escritura.mjs"))}; try { tomarCandados([process.argv[1]], { quien: "titular", dispositivo: "mac", via: "terminal", acto: "escritor", entidad: "modelo" }); console.log("tomado"); } catch (e) { console.log(e.codigo); }`, join(raiz, "data", "informe-que-nadie-lista.md")], { env, encoding: "utf8" }).stdout.trim();
  } });
  assert.equal(escritorDuranteLaMigracion, "escritura-en-curso");
}));

test("a lock directory that exists, even empty, is never replaced by a new claim", () => instalacion((raiz) => {
  const archivo = join(raiz, "data", "algo.json");
  const ruta = rutaDelCandado(archivo);
  mkdirSync(ruta, { recursive: true });
  assert.throws(() => tomarCandados([archivo], AUTOR), (e) => e.codigo === "escritura-en-curso");
  assert.equal(existsSync(ruta), true, "the foreign lock directory is still there");
  rmSync(ruta, { recursive: true });
  const propio = tomarCandados([archivo], AUTOR);
  assert.deepEqual(retirarCandadoHuerfano(propio.claves[0], "otro-token"), { retirado: false, motivo: "en-curso" });
  propio.liberar();
  assert.equal(existsSync(ruta), false);
}));

test("an independent SQLite writer holding the household blocks the move, keeps its row, and the ledger keeps its identity", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "hogar-unidad-"));
  const candados = mkdtempSync(join(tmpdir(), "hogar-candados-"));
  const env = entornoSinPrueba(candados);
  // `migrar` asks `lsof` about port 8096; a stub that finds no listener keeps the refusal attributable to the writer's locks.
  const sinOyente = mkdtempSync(join(tmpdir(), "hogar-lsof-"));
  writeFileSync(join(sinOyente, "lsof"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(sinOyente, "lsof"), 0o755);
  env.PATH = `${sinOyente}:${process.env.PATH}`;
  let escritor;
  try {
    mkdirSync(join(raiz, "data", "base_datos"), { recursive: true });
    const libro = join(raiz, "data", "base_datos", "ledger.sqlite");
    const db = openLedger(libro);
    migrate(db, MIGRACIONES_DEL_CODIGO);
    db.exec("CREATE TABLE IF NOT EXISTS sintetica (n INTEGER)");
    db.close();
    const ino = statSync(libro).ino;
    // The writer: takes the household locks like every writer, opens a transaction, announces it, and commits on stdin.
    escritor = spawn(process.execPath, ["--input-type=module", "-e", `
      import { DatabaseSync } from "node:sqlite";
      import { tomarCandados } from ${JSON.stringify(LIB("candado-escritura.mjs"))};
      const c = tomarCandados([process.argv[1]], { quien: "titular", dispositivo: "mac", via: "terminal", acto: "escritor-sintetico", entidad: "modelo" });
      const db = new DatabaseSync(process.argv[1]);
      db.exec("BEGIN IMMEDIATE"); db.exec("INSERT INTO sintetica VALUES (42)");
      console.log("listo");
      process.stdin.once("data", () => { db.exec("COMMIT"); db.close(); c.liberar(); process.exit(0); });
    `, libro], { env, stdio: ["pipe", "pipe", "inherit"] });
    await new Promise((ok) => escritor.stdout.once("data", ok));
    const bloqueado = spawnSync(process.execPath, [CLI, "migrar"], { cwd: raiz, env, encoding: "utf8" });
    assert.notEqual(bloqueado.status, 0);
    assert.match(bloqueado.stderr, /hogar-escritura-en-curso/, "refused by the writer's locks, not by a busy port or a missing tool");
    assert.equal(leerPuntero(raiz), null, "nothing moved while the writer held the household");
    const termino = new Promise((ok) => escritor.on("exit", ok));
    escritor.stdin.write("fin\n");
    assert.equal(await termino, 0);
    assert.equal(migrarHogar(raiz), true);
    const nuevo = join(raizHogar(raiz), "data", "base_datos", "ledger.sqlite");
    assert.equal(statSync(nuevo).ino, ino, "same file identity");
    const lectura = abrirLedgerLectura(nuevo);
    assert.deepEqual(lectura.prepare("SELECT n FROM sintetica").all().map((f) => f.n), [42]);
    assert.equal(lectura.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    lectura.close();
  } finally { escritor?.kill(); rmSync(raiz, { recursive: true, force: true }); rmSync(candados, { recursive: true, force: true }); rmSync(sinOyente, { recursive: true, force: true }); }
});

// A CLI that writes the ledger or the regression folder takes the household locks first: with another writer holding
// the household it refuses and changes nothing.
const FIXTURE_TICKET = fileURLToPath(new URL("../../tests/fixtures/tickets/ticket-bien-formado.txt", import.meta.url));
// [CLI, flags, resource the other writer holds: the ledger, or the regression folder]
const CLI_ESCRITORES = [
  ["tickets", (r, libro) => ["--file", FIXTURE_TICKET, "--comercio", "Sintetico", "--fecha", "2026-01-05", "--from", "text", "--db", libro], "libro"],
  ["terminaciones-estados", (r, libro) => ["--escribir", "--db", libro], "libro"],
  ["transferencias-detalle", (r, libro) => ["--escribir", "--db", libro], "libro"],
  ["reconciliar", (r, libro) => ["--db", libro], "libro"],
  ["regresion-estados", (r) => ["--bendecir", "--raiz", r], "regresion"],
];
for (const [nombre, banderas, recurso] of CLI_ESCRITORES) {
  test(`${nombre} refuses to write while another process holds the household`, async () => {
    const raiz = mkdtempSync(join(tmpdir(), "hogar-unidad-"));
    const candados = mkdtempSync(join(tmpdir(), "hogar-candados-"));
    const env = entornoSinPrueba(candados);
    let escritor;
    try {
      mkdirSync(join(raiz, "data", "base_datos"), { recursive: true });
      mkdirSync(join(raiz, "data", "estados_cuenta"), { recursive: true });
      const libro = join(raiz, "data", "base_datos", "ledger.sqlite");
      const db = openLedger(libro); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
      const antes = readFileSync(libro);
      escritor = spawn(process.execPath, ["--input-type=module", "-e", `
        import { tomarCandados } from ${JSON.stringify(LIB("candado-escritura.mjs"))};
        tomarCandados([process.argv[1]], { quien: "titular", dispositivo: "mac", via: "terminal", acto: "escritor-sintetico", entidad: "modelo" });
        console.log("listo");
        process.stdin.once("data", () => process.exit(0));
      `, recurso === "libro" ? libro : join(raiz, "data", "regresion")], { env, stdio: ["pipe", "pipe", "inherit"] });
      await new Promise((ok) => escritor.stdout.once("data", ok));
      const guion = fileURLToPath(new URL(`../${nombre}.mjs`, import.meta.url));
      const r = spawnSync(process.execPath, [guion, ...banderas(raiz, libro)], { cwd: raiz, env, encoding: "utf8" });
      escritor.stdin.write("fin\n");
      await new Promise((ok) => escritor.on("exit", ok));
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /RECHAZADO — \[escritura-en-curso\]/, r.stderr);
      assert.deepEqual(readFileSync(libro), antes, "the ledger is untouched");
      assert.equal(existsSync(join(raiz, "data", "regresion")), false, "no folder was created");
    } finally { escritor?.kill(); rmSync(raiz, { recursive: true, force: true }); rmSync(candados, { recursive: true, force: true }); }
  });
}

// These CLIs resolve their default paths when an operation needs them, so a pending migration does not stop
// them from loading and answering, even when only the usage text is asked for.
for (const guion of ["onboarding-mantenimiento.mjs", "señalar.mjs"]) {
  test(`${guion} loads and answers while a migration is pending, because it resolves defaults when an operation needs them`, () => {
    const tmp = mkdtempSync(join(tmpdir(), "hogar-paquete-"));
    try {
      const { uso, reabrir, entorno } = paqueteSintetico(tmp, join(tmp, "candados"));
      assert.equal(reabrir().status, 0);
      writeFileSync(join(uso, DIARIO_DE_MIGRACION), "{}\n");
      assert.throws(() => raizHogar(uso), (e) => e.codigo === "hogar-migracion-pendiente", "the install really is mid-migration");
      const r = spawnSync(process.execPath, [join(uso, "scripts", guion), "--ayuda-inexistente"], { cwd: uso, env: entorno, encoding: "utf8" });
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, /no reconocid/, "the CLI answered its own usage error");
      assert.doesNotMatch(r.stderr, /hogar-migracion-pendiente/, r.stderr);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });
}
