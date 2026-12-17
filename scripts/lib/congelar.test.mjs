// tanda: rapida
// Tests de SPEC-F1 Mejora C — cleared→locked. Fixtures sintéticas, db :memory:.
// Correr: node --test scripts/lib/congelar.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { openLedger, migrate, mesCongelado, congelarMes, descongelarMes, insertEstado, insertTransacciones, upsertAsercion, borrarEstado, insertCategorizacion } from "./ledger.mjs";
import { precondicionCongelar, mesesCongelables } from "./aserciones.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const CLI = join(ROOT, "scripts", "verificar.mjs");
const dbMig = () => { const d = openLedger(":memory:"); migrate(d, MIGRATIONS); return d; };
const I = "banco-x", P = "2026-01";

// ─── SPEC-F1§C1 — la tabla que sobrevive al descongelo ───

test("§C1-1: congelar ⇒ mesCongelado true; descongelar con motivo ⇒ false, y la fila vieja conserva la huella", () => {
  const db = dbMig();
  congelarMes(db, { institucion: I, periodo: P, motivo: "cuadró", congelado_en: "2026-02-01" });
  assert.equal(mesCongelado(db, I, P), true);
  const n = descongelarMes(db, { institucion: I, periodo: P, motivo: "reingesta de un PDF corregido", descongelado_en: "2026-03-01" });
  assert.equal(n, 1);
  assert.equal(mesCongelado(db, I, P), false);
  // el descongelo dejó HUELLA — no borró la fila
  const fila = db.prepare("SELECT * FROM mes_congelado WHERE institucion=? AND periodo=? ORDER BY id DESC LIMIT 1").get(I, P);
  assert.equal(fila.descongelado_en, "2026-03-01");
  assert.equal(fila.motivo_descongelo, "reingesta de un PDF corregido");
  assert.equal(fila.motivo, "cuadró", "el motivo de congelamiento original sigue ahí");
});

test("§C1-2: re-congelar tras descongelar ⇒ permitido (fila nueva); dos VIGENTES a la vez ⇒ imposible", () => {
  const db = dbMig();
  congelarMes(db, { institucion: I, periodo: P, motivo: "v1", congelado_en: "2026-02-01" });
  descongelarMes(db, { institucion: I, periodo: P, motivo: "abrir", descongelado_en: "2026-03-01" });
  // re-congelar: fila nueva, permitida
  assert.doesNotThrow(() => congelarMes(db, { institucion: I, periodo: P, motivo: "v2", congelado_en: "2026-04-01" }));
  assert.equal(mesCongelado(db, I, P), true);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM mes_congelado WHERE institucion=? AND periodo=?").get(I, P).c, 2, "el historial acumula, no pisa");
  // segundo congelamiento VIGENTE del mismo (I,P) ⇒ el índice parcial lo rechaza
  assert.throws(() => congelarMes(db, { institucion: I, periodo: P, motivo: "v3", congelado_en: "2026-05-01" }));
});

test("§C1-3: mesCongelado sobre db sin la migración ⇒ false sin explotar", () => {
  const db = openLedger(":memory:"); // sin migrate
  assert.equal(mesCongelado(db, I, P), false);
});

test("§C1-3b: una lectura que FALLA (base ocupada) no se contesta «no congelado»: se relanza, y los dos llamadores se niegan", () => {
  const dir = mkdtempSync(join(tmpdir(), "congelado-ocupada-"));
  const ruta = join(dir, "ledger.sqlite");
  let ocupa;
  try {
    const db = openLedger(ruta);
    migrate(db, MIGRATIONS);
    const id = insertEstado(db, { institucion: I, periodo: P, archivo: "a.pdf", origen_sha256: "a".repeat(64), formato: "pdf", ingerido_en: "2026-01-01T00:00:00Z" });
    assert.equal(mesCongelado(db, I, P), false);
    // A second connection holds the whole file: the SELECT now fails with «database is locked».
    ocupa = new DatabaseSync(ruta);
    ocupa.exec("BEGIN EXCLUSIVE");
    assert.throws(() => mesCongelado(db, I, P), /locked/);
    assert.throws(() => insertEstado(db, { institucion: I, periodo: P, archivo: "b.pdf", origen_sha256: "b".repeat(64), formato: "pdf", ingerido_en: "2026-01-01T00:00:00Z" }), /locked/);
    assert.throws(() => borrarEstado(db, id), /locked/);
    ocupa.exec("ROLLBACK");
    assert.equal(db.prepare("SELECT COUNT(*) c FROM estado_cuenta").get().c, 1, "nada se escribió ni se borró mientras estaba ocupada");
    db.close();
  } finally {
    try { ocupa?.close(); } catch { /* ya cerrada */ }
    rmSync(dir, { recursive: true, force: true });
  }
});

// ─── SPEC-F1§C2 — congelar sólo sobre verde derivado; precondición fail-closed ───

// Cadena deuda que cuadra: 2026-01 (anterior 0, cierre 100000, Δ=−(−100000)) y
// 2026-02 (anterior 100000, cierre 150000, Δ=−(−50000)).
const CAD = [
  { institucion: "banco-x", periodo: "2026-01", convencion: "deuda", saldo_anterior_centavos: 0, saldo_cierre_centavos: 100000, fuente: "documento" },
  { institucion: "banco-x", periodo: "2026-02", convencion: "deuda", saldo_anterior_centavos: 100000, saldo_cierre_centavos: 150000, fuente: "documento" },
];
const MOV = [
  { institucion: "banco-x", periodo: "2026-01", suma_centavos: -100000, n: 1 },
  { institucion: "banco-x", periodo: "2026-02", suma_centavos: -50000, n: 1 },
];

test("§C2-1(pre): mes verde ⇒ precondición ok", () => {
  assert.deepEqual(precondicionCongelar(CAD, MOV, "banco-x", "2026-02"), { ok: true });
});

test("§C2-2(pre): mes con aserción rota ⇒ [asercion-rota]", () => {
  const mov = [MOV[0], { institucion: "banco-x", periodo: "2026-02", suma_centavos: -70000, n: 1 }]; // rompe E1/E2
  assert.deepEqual(precondicionCongelar(CAD, mov, "banco-x", "2026-02"), { ok: false, motivo: "asercion-rota" });
});

test("§C2-3(pre): mes sin aserción ⇒ [sin-asercion]", () => {
  assert.deepEqual(precondicionCongelar(CAD, MOV, "banco-x", "2026-09"), { ok: false, motivo: "sin-asercion" });
});

test("§C2-4(pre): mes cuya única ecuación es no-evaluable ⇒ [nada-evaluable] (no-evaluable NO es verde)", () => {
  // aserción huérfana: sin anterior, sin transacciones, sin mes previo ⇒ E1/E2/E3 no-evaluables
  const ase = [{ institucion: "sola", periodo: "2026-05", convencion: "deuda", saldo_anterior_centavos: null, saldo_cierre_centavos: 100000, fuente: "backfill" }];
  const mov = [{ institucion: "sola", periodo: "2026-05", suma_centavos: 0, n: 0 }];
  assert.deepEqual(precondicionCongelar(ase, mov, "sola", "2026-05"), { ok: false, motivo: "nada-evaluable" });
});

// ─── SPEC-F2§C3 (enmienda 2026-08-12) — un mes tipificado NO se congela ───
// El caso real: 2026-01/04/06 son `descuadre-explicable` con E3 `cuadra` ⇒ HOY (sin la
// precondición) `precondicionCongelar` los daría ok (tipificado no es rota ni cuadra, y E3 cuadra).
// La enmienda los rechaza: el candado bloquearía su transición explicable→OK.
// SABOTAJE (verificado en disco): quitar el guard `veredicto_tipo != null` ⇒ el fixture tipificado
// vuelve a { ok: true } ⇒ ROJO.
test("§C3(pre): mes `descuadre-explicable` (veredicto_tipo≠null) ⇒ [tipificado-espera-cura], NO congelable", () => {
  // cadena idéntica a CAD/MOV (E3 cuadra), pero 2026-02 lleva el veredicto tipificado persistido.
  const tip = [
    CAD[0],
    { ...CAD[1], veredicto_tipo: "descuadre-explicable", veredicto_direccion: "falta", residual_centavos: -6000 },
  ];
  assert.deepEqual(precondicionCongelar(tip, MOV, "banco-x", "2026-02"), { ok: false, motivo: "tipificado-espera-cura" });
});

test("§C3(pre): el MISMO mes curado a OK (veredicto_tipo=null) ⇒ vuelve a ser congelable", () => {
  // curado: la cura re-persiste la aserción sin veredicto ⇒ el candado se habilita.
  const curado = [CAD[0], { ...CAD[1], veredicto_tipo: null, veredicto_direccion: null, residual_centavos: null }];
  assert.deepEqual(precondicionCongelar(curado, MOV, "banco-x", "2026-02"), { ok: true });
});

test("§C3: mesesCongelables HEREDA la exclusión — un tipificado no aparece como congelable", () => {
  const tip = [
    { ...CAD[0], veredicto_tipo: "descuadre-explicable", veredicto_direccion: "sobra", residual_centavos: 500 },
    CAD[1],
  ];
  const congelables = mesesCongelables(tip, MOV, () => false); // nada congelado aún
  assert.ok(!congelables.some((c) => c.periodo === "2026-01"), "el tipificado 2026-01 NO se ofrece");
  assert.ok(congelables.some((c) => c.periodo === "2026-02"), "el OK 2026-02 sí");
});

// --- Integración: el CLI real escribe/rechaza según la precondición ---
function correrCLI(dbPath, extra) {
  try {
    execFileSync("node", [CLI, ...extra, "--db", dbPath], { cwd: ROOT, stdio: "pipe", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    return 0;
  } catch (e) { return e.status ?? -1; }
}
function dbConCadena(dir, { rota = false } = {}) {
  const dbPath = join(dir, "l.sqlite");
  const db = openLedger(dbPath);
  migrate(db, MIGRATIONS);
  let sha = 0;
  for (const a of CAD) {
    const s = String(++sha).padStart(64, "0");
    const eid = insertEstado(db, { institucion: a.institucion, periodo: a.periodo, archivo: `${a.periodo}.pdf`, origen_sha256: s, formato: "pdf", ingerido_en: "2026-01-01T00:00:00Z" });
    const suma = a.periodo === "2026-02" ? (rota ? -70000 : -50000) : -100000;
    insertTransacciones(db, eid, [{ fecha: `${a.periodo}-15`, descripcion: "MOV", monto_centavos: suma, moneda: "MXN" }], s);
    upsertAsercion(db, { ...a, origen_sha256: s, creada_en: "2026-01-01T00:00:00Z" });
  }
  return dbPath;
}

test("§C2-1: CLI congela un mes verde ⇒ exit 0 y queda congelado", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2-"));
  try {
    const dbPath = dbConCadena(dir);
    const code = correrCLI(dbPath, ["congelar", "--institucion", "banco-x", "--periodo", "2026-02", "--motivo", "cuadró"]);
    assert.equal(code, 0);
    assert.equal(mesCongelado(openLedger(dbPath), "banco-x", "2026-02"), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§C2-2: CLI rechaza un mes con aserción rota ⇒ exit 1, cero filas nuevas en mes_congelado", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2-"));
  try {
    const dbPath = dbConCadena(dir, { rota: true });
    const code = correrCLI(dbPath, ["congelar", "--institucion", "banco-x", "--periodo", "2026-02"]);
    assert.equal(code, 1);
    assert.equal(openLedger(dbPath).prepare("SELECT COUNT(*) c FROM mes_congelado").get().c, 0, "un rechazo no escribe candado");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§C2-5: descongelar sin --motivo ⇒ exit 2, cero escrituras", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2-"));
  try {
    const dbPath = dbConCadena(dir);
    // primero congelamos legítimamente
    correrCLI(dbPath, ["congelar", "--institucion", "banco-x", "--periodo", "2026-02", "--motivo", "ok"]);
    // descongelar SIN motivo ⇒ exit 2, sigue congelado
    const code = correrCLI(dbPath, ["descongelar", "--institucion", "banco-x", "--periodo", "2026-02"]);
    assert.equal(code, 2);
    assert.equal(mesCongelado(openLedger(dbPath), "banco-x", "2026-02"), true, "la huella no puede nacer vacía: no se descongela sin motivo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─── SPEC-F1§C3 — el candado vive en la PUERTA ÚNICA (ledger), no en cada CLI ───

// db con un estado + 1 transacción de (banco-x, 2026-01), y ese mes CONGELADO.
function dbConEstadoCongelado() {
  const db = dbMig();
  const eid = insertEstado(db, { institucion: "banco-x", periodo: "2026-01", archivo: "e.pdf", origen_sha256: "a".repeat(64), formato: "pdf", ingerido_en: "2026-01-31T00:00:00Z" });
  insertTransacciones(db, eid, [{ fecha: "2026-01-05", descripcion: "MOV", monto_centavos: -1000, moneda: "MXN" }], "a".repeat(64));
  congelarMes(db, { institucion: "banco-x", periodo: "2026-01", motivo: "cuadró", congelado_en: "2026-02-01" });
  return { db, eid };
}
const cuenta = (db, tabla) => db.prepare(`SELECT COUNT(*) c FROM ${tabla}`).get().c;

test("§C3-1/5: insertEstado sobre mes congelado LANZA [mes-congelado] y NO escribe (conteos idénticos)", () => {
  const { db } = dbConEstadoCongelado();
  const ec0 = cuenta(db, "estado_cuenta"), tx0 = cuenta(db, "transaccion");
  assert.throws(
    () => insertEstado(db, { institucion: "banco-x", periodo: "2026-01", archivo: "otro.pdf", origen_sha256: "b".repeat(64), formato: "pdf", ingerido_en: "2026-02-01T00:00:00Z" }),
    (e) => e.codigo === "mes-congelado",
  );
  assert.equal(cuenta(db, "estado_cuenta"), ec0, "el throw ocurre ANTES de cualquier escritura");
  assert.equal(cuenta(db, "transaccion"), tx0);
});

test("§C3-3: SEGUNDO LLAMADOR — borrarEstado directo (lib) sobre mes congelado LANZA (el guard no vive en el CLI)", () => {
  const { db, eid } = dbConEstadoCongelado();
  assert.throws(() => borrarEstado(db, eid), (e) => e.codigo === "mes-congelado");
  assert.equal(cuenta(db, "estado_cuenta"), 1, "no borró nada");
});

test("§C3-4: insertCategorizacion sobre una transacción de mes congelado PROCEDE (el candado no alcanza la capa derivada)", () => {
  const { db } = dbConEstadoCongelado();
  const txId = db.prepare("SELECT id FROM transaccion LIMIT 1").get().id;
  assert.doesNotThrow(() => insertCategorizacion(db, txId, { categoria: "servicios" }));
  assert.equal(cuenta(db, "categorizacion"), 1, "la categorización es derivada y re-ejecutable: no se congela");
});

function ejecutarIngesta(dir, args) {
  try {
    execFileSync("node", [join(ROOT, "scripts", "ingesta.mjs"), ...args], { cwd: ROOT, stdio: "ignore", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    return 0;
  } catch (e) { return e.status ?? -1; }
}

test("§C3-2: --reingerir sobre mes congelado ⇒ exit 1 sin flag; con --descongelar --motivo procede y queda DESCONGELADO", () => {
  const dir = mkdtempSync(join(tmpdir(), "c3-"));
  try {
    const csv = join(dir, "e.csv");
    const dbPath = join(dir, "l.sqlite");
    writeFileSync(csv, "fecha,descripcion,cargo,abono\n2026-07-05,MOV SYNTH,10.00,\n");
    const base = ["--file", csv, "--institucion", "BANCO", "--periodo", "2026-07", "--db", dbPath];
    // ingesta normal primero (crea el estado y aplica todas las migraciones)
    assert.equal(ejecutarIngesta(dir, base), 0, "la ingesta inicial procede");
    // congelar ese mes (lib, sobre el mismo archivo db)
    { const db = openLedger(dbPath); congelarMes(db, { institucion: "BANCO", periodo: "2026-07", motivo: "cuadró", congelado_en: "2026-08-01" }); }
    // --reingerir sin flag ⇒ exit 1, sigue congelado
    assert.equal(ejecutarIngesta(dir, [...base, "--reingerir", "--confirmar"]), 1, "el candado rechaza la reingesta");
    assert.equal(mesCongelado(openLedger(dbPath), "BANCO", "2026-07"), true, "sigue congelado tras el rechazo");
    // --reingerir con --descongelar --motivo ⇒ procede (exit 0) y queda DESCONGELADO
    assert.equal(ejecutarIngesta(dir, [...base, "--reingerir", "--confirmar", "--descongelar", "--motivo", "PDF corregido"]), 0, "con la huella, procede");
    assert.equal(mesCongelado(openLedger(dbPath), "BANCO", "2026-07"), false, "NO se re-congela solo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
