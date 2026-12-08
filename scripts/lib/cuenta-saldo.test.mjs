// tanda: rapida
// Tests de SPEC-F1§B1 — cuenta.saldo entra por la PROYECCIÓN (no por UPDATE) y sobrevive
// a la re-proyección. Integración: corre el CLI real onboarding-mantenimiento.mjs contra
// store+db temporales (nunca los reales). Fixtures sintéticas.
//
// Correr: node --test scripts/lib/cuenta-saldo.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, leerCuentas, leerVerificaciones, migrate } from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(ROOT, "scripts", "onboarding-mantenimiento.mjs");
const MIGRATIONS = join(ROOT, "db", "migrations");

function correr(dir, cmd, args) {
  execFileSync("node", [CLI, cmd, ...args, "--store", join(dir, "ses.jsonl"), "--db", join(dir, "l.sqlite")],
    { cwd: ROOT, stdio: "ignore", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
}
const abrir = (dir) => openLedger(join(dir, "l.sqlite"));

test("§B1-1: set-cuenta --saldo ⇒ leerCuentas lo devuelve, y SOBREVIVE a un set-tarjeta (re-proyección)", () => {
  const dir = mkdtempSync(join(tmpdir(), "b1-"));
  try {
    correr(dir, "set-cuenta", ["--etiqueta", "bbva", "--saldo", "1000.00"]);
    let c = leerCuentas(abrir(dir)).find((x) => x.etiqueta === "bbva");
    assert.equal(c.saldo_centavos, 100000, "el saldo entró por la proyección");
    // un set-tarjeta re-proyecta TODO (delete+re-insert de cuenta incluida)
    correr(dir, "set-tarjeta", ["--etiqueta", "oro", "--institucion", "banco-inventado", "--saldo", "500.00"]);
    c = leerCuentas(abrir(dir)).find((x) => x.etiqueta === "bbva");
    assert.equal(c.saldo_centavos, 100000, "SEGUNDA MITAD: el saldo sigue ahí tras la re-proyección");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§B1-2: set-cuenta --fuente ⇒ verificacion para cuenta/X.saldo; sin --fuente ⇒ la marca previa desaparece", () => {
  const dir = mkdtempSync(join(tmpdir(), "b1-"));
  try {
    correr(dir, "set-cuenta", ["--etiqueta", "bbva", "--saldo", "1000.00", "--fuente", "estado-de-cuenta"]);
    let v = leerVerificaciones(abrir(dir)).find((x) => x.entidad === "cuenta" && x.campo === "saldo");
    assert.ok(v, "con --fuente queda verificado en el acto");
    assert.equal(v.fuente, "estado-de-cuenta");
    // cambiar el valor SIN declarar fuente invalida la marca (heredado de setEntidad)
    correr(dir, "set-cuenta", ["--etiqueta", "bbva", "--saldo", "2000.00"]);
    v = leerVerificaciones(abrir(dir)).find((x) => x.entidad === "cuenta" && x.campo === "saldo");
    assert.equal(v, undefined, "una marca vieja no puede quedar pegada a un valor nuevo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§B1-3: leerCuentas sobre db sin la tabla (sin migrar) ⇒ [] sin explotar; sin la columna ⇒ no explota", () => {
  const sinTabla = openLedger(":memory:"); // sin migrate: no existe cuenta
  assert.deepEqual(leerCuentas(sinTabla), []);
  // cuenta SIN la columna saldo_centavos (pre-0012): degrada a saldo null, no explota
  const preColumna = openLedger(":memory:");
  preColumna.exec("CREATE TABLE cuenta (id INTEGER PRIMARY KEY, etiqueta TEXT, institucion TEXT, sesion_id TEXT)");
  preColumna.exec("INSERT INTO cuenta (etiqueta, institucion) VALUES ('x', 'BANCO')");
  const filas = leerCuentas(preColumna);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].saldo_centavos, null, "sin la columna, saldo degrada a null; no revienta");
});
