import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync, statSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openLedger, abrirLedgerLectura, migrate } from "./ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./guardia-esquema.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { autorDeEscritura, conEscritura } from "./escritura-real.mjs";
import { crearPunto, verificarPunto, listarPuntos, ARCHIVOS_RESTAURABLES, RETENCION_RESTAURACION } from "./restauracion-disco.mjs";

const CLI = fileURLToPath(new URL("../restauracion.mjs", import.meta.url));
const LIBRO = ARCHIVOS_RESTAURABLES[0];
const AHORA = new Date("2026-11-19T01:30:00Z");
const escribir = (p, bytes) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, bytes); assert.deepEqual(readFileSync(p), Buffer.from(bytes)); };
async function fixture(fn) {
  const raizDatos = mkdtempSync(join(tmpdir(), "restauracion-"));
  const ruta = join(raizDatos, LIBRO);
  const db = openLedger(ruta);
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.exec("CREATE TABLE prueba_sintetica (marca TEXT); INSERT INTO prueba_sintetica VALUES ('antes');");
  try { await fn({ raizDatos, ruta, db }); }
  finally { db.close(); rmSync(raizDatos, { recursive: true, force: true }); }
}
const puntoEn = (raiz, id) => join(raiz, "restauracion", id);

test("V2: backup WAL + JSON + store del modelo vuelven a leerse como el original; modos privados", () => fixture(async ({ raizDatos, db }) => {
  db.exec("PRAGMA journal_mode=WAL; INSERT INTO prueba_sintetica VALUES ('en-wal');");
  const jsons = ARCHIVOS_RESTAURABLES.slice(1);
  for (const f of jsons) escribir(join(raizDatos, f), f.endsWith("jsonl") ? '{"sintetico":true}\n' : '{"sintetico":true}');
  const excluidos = ["comentarios.jsonl", "invocaciones-escritura.log", "tablero/sesiones.json", "hogar/personas.json", "asesor/clave", "onboarding/borradores/privado.json"];
  for (const f of excluidos) escribir(join(raizDatos, f), "excluido");
  const r = await crearPunto({ raizDatos, ahora: AHORA });
  assert.equal(r.archivos, ARCHIVOS_RESTAURABLES.length);
  const m = verificarPunto({ raizDatos, id: r.id });
  const copia = puntoEn(raizDatos, r.id);
  const restaurado = abrirLedgerLectura(join(copia, "contenido", LIBRO));
  try { assert.deepEqual(restaurado.prepare("SELECT * FROM prueba_sintetica").all(), db.prepare("SELECT * FROM prueba_sintetica").all()); }
  finally { restaurado.close(); }
  for (const f of jsons) assert.deepEqual(readFileSync(join(copia, "contenido", f)), readFileSync(join(raizDatos, f)));
  const revisar = (p) => {
    const s = statSync(p);
    assert.equal(s.mode & 0o777, s.isDirectory() ? 0o700 : 0o600, p);
    if (s.isDirectory()) for (const f of readdirSync(p)) revisar(join(p, f));
  };
  revisar(copia);
  assert.equal(statSync(join(raizDatos, "restauracion")).mode & 0o777, 0o700);
  assert.deepEqual(m.archivos.map((f) => f.ruta), ARCHIVOS_RESTAURABLES);
  assert.ok(!JSON.stringify(m).includes("en-wal"));
  for (const f of excluidos) assert.equal(readFileSync(join(raizDatos, f), "utf8"), "excluido");
  // El punto es independiente: un cambio posterior no altera la copia anterior.
  db.exec("UPDATE prueba_sintetica SET marca='despues';");
  escribir(join(raizDatos, jsons[0]), "despues");
  verificarPunto({ raizDatos, id: r.id });
  assert.notEqual(readFileSync(join(copia, "contenido", jsons[0]), "utf8"), "despues");
}));

test("V2: ausente se guarda como ausente; lectura/listado no crean directorios", async () => {
  const dir = mkdtempSync(join(tmpdir(), "restauracion-vacia-"));
  try {
    assert.deepEqual(listarPuntos({ raizDatos: dir }), []);
    assert.deepEqual(readdirSync(dir), []);
    await assert.rejects(crearPunto({ raizDatos: dir }), { codigo: "restauracion-sin-libro" });
    assert.deepEqual(readdirSync(dir), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  await fixture(async ({ raizDatos }) => {
    const r = await crearPunto({ raizDatos });
    const m = verificarPunto({ raizDatos, id: r.id });
    assert.ok(m.archivos.slice(1).every((f) => f.sha256 === null));
  });
});

test("V2: retiene los más recientes, conserva el nuevo con reloj atrasado y no poda ajenos/corruptos", () => fixture(async ({ raizDatos }) => {
  assert.equal(RETENCION_RESTAURACION, 30);
  const a = await crearPunto({ raizDatos, ahora: new Date("2026-11-18T12:00:00Z"), retener: 2 });
  const b = await crearPunto({ raizDatos, ahora: new Date("2026-11-19T12:00:00Z"), retener: 2 });
  const ajeno = join(raizDatos, "restauracion", "carpeta-ajena", "nota");
  escribir(ajeno, "conservar");
  const parcial = join(raizDatos, "restauracion", ".parcial-ajeno", "nota");
  escribir(parcial, "conservar");
  const c = await crearPunto({ raizDatos, ahora: new Date("2026-11-20T12:00:00Z"), retener: 2 });
  assert.equal(c.podados, 1);
  assert.deepEqual(new Set(listarPuntos({ raizDatos }).map((p) => p.id)), new Set([b.id, c.id]));
  assert.ok(!readdirSync(join(raizDatos, "restauracion")).includes(a.id));
  escribir(join(puntoEn(raizDatos, b.id), "nota-ajena"), "conservar");
  const d = await crearPunto({ raizDatos, ahora: new Date("2026-11-17T12:00:00Z"), retener: 1 });
  assert.equal(d.podados, 1);
  assert.deepEqual(listarPuntos({ raizDatos }).map((p) => [p.id, p.ok]), [[d.id, true], [b.id, false]]);
  assert.equal(readFileSync(ajeno, "utf8"), "conservar");
  assert.equal(readFileSync(parcial, "utf8"), "conservar");
  assert.equal(readFileSync(join(puntoEn(raizDatos, b.id), "nota-ajena"), "utf8"), "conservar");
}));

test("V2: copia fallida no publica ni poda el último punto bueno", () => fixture(async ({ raizDatos, ruta, db }) => {
  const a = await crearPunto({ raizDatos, retener: 1 });
  const antes = readFileSync(ruta);
  // FK rota: integridad física no basta. El origen no se repara ni se migra.
  db.exec("PRAGMA foreign_keys=OFF; CREATE TABLE padre(id PRIMARY KEY); CREATE TABLE hijo(id REFERENCES padre(id)); INSERT INTO hijo VALUES (1);");
  await assert.rejects(crearPunto({ raizDatos, retener: 1 }), { codigo: "restauracion-libro-invalido" });
  assert.deepEqual(readdirSync(join(raizDatos, "restauracion")), [a.id]);
  assert.notDeepEqual(readFileSync(ruta), antes); // sólo cambió el sabotaje, no el backup
  assert.equal(db.prepare("SELECT count(*) AS n FROM hijo").get().n, 1);
  verificarPunto({ raizDatos, id: a.id });
}));

test("V2: huella alterada, manifiesto con traversal y enlace en copia fallan cerrado", () => fixture(async ({ raizDatos }) => {
  const a = await crearPunto({ raizDatos });
  const man = join(puntoEn(raizDatos, a.id), "manifiesto.json");
  const bytes = readFileSync(man);
  const m = JSON.parse(bytes);
  m.archivos[0].ruta = "../fuera.sqlite";
  escribir(man, JSON.stringify(m));
  assert.throws(() => verificarPunto({ raizDatos, id: a.id }), { codigo: "restauracion-manifiesto-invalido" });
  escribir(man, bytes);
  verificarPunto({ raizDatos, id: a.id });
  const libro = join(puntoEn(raizDatos, a.id), "contenido", LIBRO);
  unlinkSync(libro);
  symlinkSync(join(raizDatos, LIBRO), libro);
  assert.throws(() => verificarPunto({ raizDatos, id: a.id }), { codigo: "restauracion-enlace" });
  assert.equal(listarPuntos({ raizDatos })[0].ok, false);
}));

test("V2: no sigue enlaces del origen ni del destino; el punto anterior sobrevive", () => fixture(async ({ raizDatos }) => {
  const r = await crearPunto({ raizDatos });
  const antes = readdirSync(join(raizDatos, "restauracion"));
  const enlace = join(raizDatos, "onboarding");
  symlinkSync(join(raizDatos, "base_datos"), enlace);
  await assert.rejects(crearPunto({ raizDatos }), { codigo: "restauracion-enlace" });
  assert.deepEqual(readdirSync(join(raizDatos, "restauracion")), antes);
  unlinkSync(enlace);
  verificarPunto({ raizDatos, id: r.id });
  const otra = join(raizDatos, "otra");
  mkdirSync(otra);
  const raizEnlace = join(raizDatos, "enlace");
  symlinkSync(otra, raizEnlace);
  await assert.rejects(crearPunto({ raizDatos: raizEnlace }), { codigo: "restauracion-enlace" });
  assert.deepEqual(readdirSync(otra), []);
}));

test("V2: candado por libro y JSON, también durante el backup asíncrono", () => fixture(async ({ raizDatos, ruta }) => {
  const candado = tomarCandados([ruta], autorDeEscritura({ acto: "prueba" }), []);
  try { await assert.rejects(crearPunto({ raizDatos }), { codigo: "escritura-en-curso" }); }
  finally { candado.liberar(); }
  const enCurso = crearPunto({ raizDatos });
  assert.throws(() => conEscritura([join(raizDatos, "reclasificaciones.json")], { db: ruta, acto: "reglas" }, () => assert.fail("escribió durante backup")), { codigo: "escritura-en-curso" });
  const r = await enCurso;
  verificarPunto({ raizDatos, id: r.id });
}));

test("V2: puede respaldar un libro futuro en sólo lectura", () => fixture(async ({ raizDatos, ruta, db }) => {
  db.prepare("INSERT INTO _migraciones VALUES (?, ?)").run("9999_futuro.sql", "sintetico");
  const antes = readFileSync(ruta);
  const r = await crearPunto({ raizDatos });
  verificarPunto({ raizDatos, id: r.id });
  assert.deepEqual(readFileSync(ruta), antes);
}));

test("V2: CLI crear/listar/verificar, uso estricto y salida sin valores del hogar", () => fixture(async ({ raizDatos }) => {
  const canario = "texto-sintetico-que-no-sale";
  escribir(join(raizDatos, "presupuesto.json"), JSON.stringify({ canario }));
  const correr = (...args) => spawnSync(process.execPath, [CLI, ...args, "--raiz", raizDatos], { encoding: "utf8" });
  const creado = correr("crear", "manual");
  assert.equal(creado.status, 0, creado.stderr);
  assert.doesNotMatch(creado.stdout + creado.stderr, new RegExp(canario));
  const [p] = listarPuntos({ raizDatos });
  assert.equal(correr("verificar", p.id).status, 0);
  assert.match(correr("listar").stdout, /verificado/);
  for (const args of [["crear", "../otro"], ["verificar", "../otro"], ["listar", "extra"], ["listar", "--bd", "x"]]) assert.notEqual(correr(...args).status, 0);
  escribir(join(puntoEn(raizDatos, p.id), "contenido", "presupuesto.json"), "alterado");
  assert.throws(() => verificarPunto({ raizDatos, id: p.id }), { codigo: "restauracion-huella-distinta" });
  const listado = correr("listar");
  assert.equal(listado.status, 1);
  assert.match(listado.stdout, /NO verificable/);
  assert.doesNotMatch(listado.stdout + listado.stderr, new RegExp(canario));
}));

test("I3: las revisiones en espera entran al punto; un punto de ANTES (catálogo más corto) sigue válido y al volver las deja ausentes", () => fixture(async ({ raizDatos }) => {
  const { restaurarParaVersion } = await import("./version-restaurar.mjs");
  const indiceRevision = ARCHIVOS_RESTAURABLES.indexOf("revisiones-documento.json");
  assert.ok(indiceRevision >= 0);
  const revisiones = join(raizDatos, "revisiones-documento.json");
  escribir(revisiones, '{"version":1,"revisiones":[]}\n');
  const nuevo = await crearPunto({ raizDatos, ahora: AHORA });
  const m = verificarPunto({ raizDatos, id: nuevo.id });
  assert.ok(m.archivos[indiceRevision].sha256, "el registro de revisiones no entró al punto");
  // Un punto viejo: su manifiesto no nombra el archivo nuevo (así los creaba el código anterior).
  const viejo = await crearPunto({ raizDatos, ahora: new Date("2026-11-20T01:30:00Z") });
  const dir = puntoEn(raizDatos, viejo.id);
  const man = JSON.parse(readFileSync(join(dir, "manifiesto.json"), "utf8"));
  man.archivos = man.archivos.slice(0, indiceRevision);
  writeFileSync(join(dir, "manifiesto.json"), `${JSON.stringify(man, null, 2)}\n`);
  unlinkSync(join(dir, "contenido", "revisiones-documento.json"));
  assert.equal(verificarPunto({ raizDatos, id: viejo.id }).archivos.length, indiceRevision);
  // Un manifiesto que salta o reordena entradas sigue negado: el prefijo es por posición.
  const saltado = { ...man, archivos: man.archivos.slice(0, -2).concat([{ ruta: "revisiones-documento.json", sha256: null }]) };
  writeFileSync(join(dir, "manifiesto.json"), `${JSON.stringify(saltado, null, 2)}\n`);
  assert.throws(() => verificarPunto({ raizDatos, id: viejo.id }), { codigo: "restauracion-manifiesto-invalido" });
  writeFileSync(join(dir, "manifiesto.json"), `${JSON.stringify(man, null, 2)}\n`);
  restaurarParaVersion(raizDatos, viejo.id);
  assert.throws(() => statSync(revisiones), { code: "ENOENT" });
  restaurarParaVersion(raizDatos, nuevo.id);
  assert.equal(readFileSync(revisiones, "utf8"), '{"version":1,"revisiones":[]}\n');
}));

test("I5: las observaciones, resoluciones y solicitudes de un dato viajan DENTRO del libro del punto, fuera del modelo", () => fixture(async ({ raizDatos, db }) => {
  const { TABLAS_MODELO } = await import("./ledger.mjs");
  for (const t of ["observacion_dato", "resolucion_dato", "solicitud_dato"]) assert.equal(TABLAS_MODELO.includes(t), false, `${t} sobrevive a la re-proyección`);
  db.exec(`INSERT INTO observacion_dato (entidad, etiqueta, clave, campo, valor, canal, fuente, efectivo_en, evidencia, autor, capturado_en, origen)
    VALUES ('prestamo', 'Sint', 'sint', 'dia_pago', '20', 'documento', 'contrato', '2026-11-03', NULL, 'titular:mac', '2026-11-19T10:00:00Z', 'respuesta');
    INSERT INTO resolucion_dato (entidad, clave, campo, acto, observacion_id, autor, resuelto_en) VALUES ('prestamo', 'sint', 'dia_pago', 'usar-documento', 1, 'titular:mac', '2026-11-19T11:00:00Z');
    INSERT INTO solicitud_dato (entidad, clave, campo, autor, pedido_en) VALUES ('prestamo', 'sint', 'plazo', 'pareja:telefono', '2026-11-19T12:00:00Z');`);
  const r = await crearPunto({ raizDatos, ahora: AHORA });
  const restaurado = abrirLedgerLectura(join(puntoEn(raizDatos, r.id), "contenido", LIBRO));
  try {
    for (const t of ["observacion_dato", "resolucion_dato", "solicitud_dato"]) {
      assert.deepEqual(restaurado.prepare(`SELECT * FROM ${t}`).all(), db.prepare(`SELECT * FROM ${t}`).all(), `${t} vuelve con el punto`);
    }
  } finally { restaurado.close(); }
  // Append-only: ni el libro vivo corrige ni borra una observación.
  assert.throws(() => db.exec("UPDATE observacion_dato SET valor = '18'"), /append-only/);
  assert.throws(() => db.exec("DELETE FROM resolucion_dato"), /append-only/);
}));
