// tanda: rapida
// Tests de SPEC-F2§C2 (enmienda 2026-08-13) — retiro del huérfano con huella append-only.
// Fixtures sintéticas. Los tests de candado corren el CLI real sobre un ledger EN DISCO
// (temp dir), no :memory:, para PROBAR que el rechazo del mes congelado se ve en el archivo.
// Correr: node --test scripts/lib/retirar-estado.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  openLedger, migrate, insertEstado, insertTransacciones, insertCategorizacion,
  congelarMes, retirarEstado, leerEstadosRetirados, contarTransacciones,
} from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const CLI = join(ROOT, "scripts", "retirar-estado.mjs");
const dbMig = () => { const d = openLedger(":memory:"); migrate(d, MIGRATIONS); return d; };
const I = "amex", P = "2026-08";

// Siembra un estado con `n` transacciones, cada una categorizada. Devuelve {id, sha}.
function sembrarEstado(db, { institucion = I, periodo = P, n = 3, sha = "c14a59a5".padEnd(64, "0") } = {}) {
  const id = insertEstado(db, { institucion, periodo, archivo: "activity-2026.csv", origen_sha256: sha, formato: "csv", ingerido_en: "2026-08-10T02:41:00Z" });
  const filas = Array.from({ length: n }, (_, i) => ({ fecha: "2026-07-05", descripcion: `MOV ${i}`, monto_centavos: 1000 + i, moneda: "MXN", saldo_centavos: null }));
  insertTransacciones(db, id, filas, sha);
  for (const t of db.prepare("SELECT id FROM transaccion WHERE estado_id = ?").all(id)) {
    insertCategorizacion(db, t.id, { categoria: "servicios" });
  }
  return { id, sha };
}

const cuenta = (db, tabla) => db.prepare(`SELECT COUNT(*) c FROM ${tabla}`).get().c;

// ─── El retiro: borra el estado + capa derivada y deja huella con conteos y sha ───

test("§C2-1: retirarEstado por (institucion, periodo) borra tx + categorizaciones y baja el conteo global exacto", () => {
  const db = dbMig();
  sembrarEstado(db, { n: 5 });
  const global0 = contarTransacciones(db);
  const res = retirarEstado(db, { institucion: I, periodo: P, motivo: "huérfano csv de amex duplicado", retirado_en: "2026-08-13T00:00:00Z" });
  assert.equal(res.ok, true);
  assert.equal(res.transacciones, 5);
  assert.equal(res.categorizaciones, 5);
  assert.equal(contarTransacciones(db), global0 - 5, "el conteo global baja EXACTAMENTE en las filas retiradas");
  assert.equal(cuenta(db, "estado_cuenta"), 0, "el estado se fue");
  assert.equal(cuenta(db, "categorizacion"), 0, "la capa derivada se fue con él (no quedó huérfana)");
});

test("§C2-2: HUELLA — el retiro firma una fila append-only con sha, conteos y motivo (quitar la huella ⇒ este test cae)", () => {
  const db = dbMig();
  const { sha } = sembrarEstado(db, { n: 4 });
  retirarEstado(db, { institucion: I, periodo: P, motivo: "el csv sí es de la amex duplicado", retirado_en: "2026-08-13T00:00:00Z" });
  const huellas = leerEstadosRetirados(db);
  assert.equal(huellas.length, 1, "hay exactamente una huella");
  const h = huellas[0];
  assert.equal(h.institucion, I);
  assert.equal(h.periodo, P);
  assert.equal(h.origen_sha256, sha, "la huella guarda el sha del documento retirado");
  assert.equal(h.transacciones, 4);
  assert.equal(h.categorizaciones, 4);
  assert.equal(h.motivo, "el csv sí es de la amex duplicado", "el motivo (obligatorio) queda en la huella");
  assert.ok(h.retirado_en, "y la fecha del retiro");
});

test("§C2-3: append-only — dos retiros del mismo (institucion, periodo) dejan DOS filas (no pisa)", () => {
  const db = dbMig();
  sembrarEstado(db, { n: 2, sha: "aaaa".padEnd(64, "0") });
  retirarEstado(db, { institucion: I, periodo: P, motivo: "primero", retirado_en: "2026-08-13T00:00:00Z" });
  sembrarEstado(db, { n: 3, sha: "bbbb".padEnd(64, "0") });
  retirarEstado(db, { institucion: I, periodo: P, motivo: "segundo", retirado_en: "2026-08-14T00:00:00Z" });
  assert.equal(leerEstadosRetirados(db).length, 2, "el historial acumula, no pisa");
});

test("§C2-4: (institucion, periodo) inexistente ⇒ {ok:false, no-encontrado}, cero huella", () => {
  const db = dbMig();
  const res = retirarEstado(db, { institucion: I, periodo: P, motivo: "x", retirado_en: "2026-08-13T00:00:00Z" });
  assert.equal(res.ok, false);
  assert.equal(res.motivo, "no-encontrado");
  assert.equal(leerEstadosRetirados(db).length, 0);
});

test("§C2-5: dos sha bajo el mismo mes ⇒ {ok:false, ambiguo}, NO adivina ni borra", () => {
  const db = dbMig();
  sembrarEstado(db, { n: 2, sha: "1111".padEnd(64, "0") });
  sembrarEstado(db, { n: 2, sha: "2222".padEnd(64, "0") });
  const res = retirarEstado(db, { institucion: I, periodo: P, motivo: "x", retirado_en: "2026-08-13T00:00:00Z" });
  assert.equal(res.ok, false);
  assert.equal(res.motivo, "ambiguo");
  assert.equal(res.shas.length, 2);
  assert.equal(cuenta(db, "estado_cuenta"), 2, "no borró ninguno");
  assert.equal(leerEstadosRetirados(db).length, 0);
});

// ─── SABOTAJE: mes congelado ⇒ rechazo, VERIFICADO EN DISCO (candado heredado de borrarEstado) ───

test("§C2-6: SABOTAJE — CLI sobre mes CONGELADO ⇒ exit 1; en disco el estado SIGUE y la huella NO nace", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2-retiro-"));
  try {
    const dbPath = join(dir, "l.sqlite");
    // Siembra + congela sobre el ARCHIVO real (no :memory:).
    {
      const db = openLedger(dbPath);
      migrate(db, MIGRATIONS);
      sembrarEstado(db, { n: 3 });
      congelarMes(db, { institucion: I, periodo: P, motivo: "cuadró", congelado_en: "2026-08-12" });
    }
    const args = ["--institucion", I, "--periodo", P, "--motivo", "intento sobre mes congelado", "--confirmar", "--db", dbPath];
    let exit = 0;
    try {
      execFileSync("node", [CLI, ...args], { cwd: ROOT, stdio: "ignore", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    } catch (e) { exit = e.status ?? -1; }
    assert.equal(exit, 1, "el candado rechaza el retiro");
    // Re-abre el archivo y MIDE en disco: nada se movió.
    const db2 = openLedger(dbPath);
    assert.equal(cuenta(db2, "estado_cuenta"), 1, "el estado sigue en disco (no se borró)");
    assert.equal(cuenta(db2, "transaccion"), 3, "sus transacciones siguen");
    assert.equal(leerEstadosRetirados(db2).length, 0, "la huella NO nació — el borrado no ocurrió, no hay qué firmar");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§C2-7: DRY-RUN — sin --confirmar el CLI reporta qué borraría con exit 3 y NO toca el disco", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2-retiro-dry-"));
  try {
    const dbPath = join(dir, "l.sqlite");
    { const db = openLedger(dbPath); migrate(db, MIGRATIONS); sembrarEstado(db, { n: 4 }); }
    let exit = 0;
    try {
      execFileSync("node", [CLI, "--institucion", I, "--periodo", P, "--motivo", "prueba", "--db", dbPath], { cwd: ROOT, stdio: "ignore", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    } catch (e) { exit = e.status ?? -1; }
    assert.equal(exit, 3, "dry-run sale 3");
    const db2 = openLedger(dbPath);
    assert.equal(cuenta(db2, "estado_cuenta"), 1, "el dry-run no borró nada");
    assert.equal(leerEstadosRetirados(db2).length, 0, "ni firmó huella");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§C2-8: CLI feliz EN DISCO ⇒ exit 0, estado retirado, huella firmada, conteo global baja", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2-retiro-ok-"));
  try {
    const dbPath = join(dir, "l.sqlite");
    { const db = openLedger(dbPath); migrate(db, MIGRATIONS); sembrarEstado(db, { n: 6 }); }
    let exit = 0;
    try {
      execFileSync("node", [CLI, "--institucion", I, "--periodo", P, "--motivo", "huérfano csv retirado", "--confirmar", "--db", dbPath], { cwd: ROOT, stdio: "ignore", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    } catch (e) { exit = e.status ?? -1; }
    assert.equal(exit, 0, "el retiro procede");
    const db2 = openLedger(dbPath);
    assert.equal(cuenta(db2, "estado_cuenta"), 0, "el estado se fue del disco");
    assert.equal(contarTransacciones(db2), 0, "y sus transacciones");
    const huellas = leerEstadosRetirados(db2);
    assert.equal(huellas.length, 1, "la huella quedó firmada en disco");
    assert.equal(huellas[0].transacciones, 6);
    assert.equal(huellas[0].motivo, "huérfano csv retirado");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§C2-9: motivo faltante ⇒ exit 2, la huella no nace vacía (uso)", () => {
  const dir = mkdtempSync(join(tmpdir(), "c2-retiro-nomotivo-"));
  try {
    const dbPath = join(dir, "l.sqlite");
    { const db = openLedger(dbPath); migrate(db, MIGRATIONS); sembrarEstado(db, { n: 2 }); }
    let exit = 0;
    try {
      execFileSync("node", [CLI, "--institucion", I, "--periodo", P, "--confirmar", "--db", dbPath], { cwd: ROOT, stdio: "ignore", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    } catch (e) { exit = e.status ?? -1; }
    assert.equal(exit, 2, "sin --motivo no procede");
    assert.equal(cuenta(openLedger(dbPath), "estado_cuenta"), 1, "nada se tocó");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
