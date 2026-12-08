// tanda: rapida
// Tests de la regla derivada 4 de SPEC-finanzas§signo-del-saldo:
// "un saldo negativo es legítimo pero DEBE SER INTENCIONAL — `validarTarjeta` lo
// rechaza con `saldo-negativo-sin-marca` salvo que venga `saldo_a_favor: true`, y el
// CLI exige `--saldo-a-favor`".
//
// Cubre las DOS puertas (la pura y el CLI real de set-tarjeta/set-prestamo contra un
// ledger TEMPORAL, nunca el real). Fixtures SINTÉTICOS e inventados; ningún test lee
// data/, config/, output/ ni finanzas-datos/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validarTarjeta } from "./onboarding-mantenimiento.mjs";
import { openLedger, leerTarjetas, leerPrestamos, tablaExiste } from "./ledger.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

/** Corre el CLI y devuelve `{code, salida}` — nunca lanza, para afirmar el rechazo. */
function correr(dir, cmd, args) {
  const full = [CLI, cmd, ...args, "--store", join(dir, "ses.jsonl"), "--db", join(dir, "l.sqlite")];
  try {
    const salida = execFileSync("node", full, { cwd: RAIZ, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, salida };
  } catch (e) {
    return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}
const conDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "signo-"));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

// ── la puerta PURA ─────────────────────────────────────────────────────────────────
test("validarTarjeta: un saldo negativo SIN marca se rechaza NOMBRADO", () => {
  const v = validarTarjeta({ saldo_centavos: -15000, limite_centavos: 100000 });
  assert.equal(v.ok, false);
  assert.ok(v.errores.includes("saldo-negativo-sin-marca"));
});

test("validarTarjeta: con la marca saldo_a_favor:true el negativo es legítimo", () => {
  const v = validarTarjeta({ saldo_centavos: -15000, limite_centavos: 100000, saldo_a_favor: true });
  assert.equal(v.ok, true);
});

test("validarTarjeta: saldo cero y positivo no necesitan marca (controles)", () => {
  assert.equal(validarTarjeta({ saldo_centavos: 0, limite_centavos: 100000 }).ok, true);
  assert.equal(validarTarjeta({ saldo_centavos: 50000, limite_centavos: 100000 }).ok, true);
});

// ── la puerta del CLI (set-tarjeta) ───────────────────────────────────────────────
test("ROJO — set-tarjeta --saldo negativo SIN bandera: exit 1 y motivo NOMBRADO, cero escritura", () => {
  conDir((dir) => {
    const r = correr(dir, "set-tarjeta", ["--etiqueta", "sint-A", "--institucion", "banco-inventado", "--saldo", "-50", "--limite", "1000"]);
    assert.equal(r.code, 1);
    assert.match(r.salida, /saldo-negativo-sin-marca/);
    assert.match(r.salida, /--saldo-a-favor/);
    // Nada se escribió: ni tarjeta ni proyección. Un signo invertido por captura
    // no puede entrar callado y corromper el total.
    const db = openLedger(join(dir, "l.sqlite"));
    assert.equal(tablaExiste(db, "tarjeta"), false, "el modelo no llegó a materializarse");
  });
});

test("set-tarjeta --saldo negativo CON --saldo-a-favor: entra, y el signo sobrevive en el ledger", () => {
  conDir((dir) => {
    const r = correr(dir, "set-tarjeta", ["--etiqueta", "sint-B", "--institucion", "banco-inventado", "--saldo", "-50", "--limite", "1000", "--saldo-a-favor"]);
    assert.equal(r.code, 0, r.salida);
    const t = leerTarjetas(openLedger(join(dir, "l.sqlite"))).find((x) => x.etiqueta === "sint-B");
    assert.equal(t.saldo_centavos, -5000);
  });
});

// ── la puerta del CLI (set-prestamo): la convención aplica a las DOS entidades ────
test("ROJO — set-prestamo --monto negativo SIN bandera: rechazo nombrado, cero escritura", () => {
  conDir((dir) => {
    const r = correr(dir, "set-prestamo", ["--etiqueta", "sint-P", "--monto", "-100", "--tasa", "5", "--plazo", "120"]);
    assert.equal(r.code, 1);
    assert.match(r.salida, /saldo-negativo-sin-marca/);
    const db = openLedger(join(dir, "l.sqlite"));
    assert.equal(tablaExiste(db, "prestamo"), false, "el modelo no llegó a materializarse");
  });
});

test("set-prestamo --monto negativo CON --saldo-a-favor: entra con el signo intacto", () => {
  conDir((dir) => {
    const r = correr(dir, "set-prestamo", ["--etiqueta", "sint-Q", "--monto", "-100", "--tasa", "5", "--plazo", "120", "--saldo-a-favor"]);
    assert.equal(r.code, 0, r.salida);
    const p = leerPrestamos(openLedger(join(dir, "l.sqlite"))).find((x) => x.etiqueta === "sint-Q");
    assert.equal(p.monto_centavos, -10000);
  });
});
