// tanda: rapida
// Tests del préstamo SIN INTERESES (hallazgo del PR 161; decisión del capitán 2026-10-08). La promesa
// que se falsea:
//   · `set-prestamo --tasa 0` ENTRA: un préstamo familiar al 0 % es un hecho, no un placeholder;
//   · una tasa NEGATIVA sigue negada, y la tarjeta no cambia (su tasa sigue siendo > 0);
//   · con tasa 0 la mensualidad es saldo ÷ plazo restante, sin dividir entre cero, y se DICE «sin
//     interés» — no «sin tasa», que es otra cosa;
//   · el préstamo al 0 % aparece en el plan (orden de avalancha) y en los cortes (su vencimiento);
//   · una tasa AUSENTE se sigue diciendo ausente: null en el libro, «sin tasa» en el orden y en el
//     modelo de la mensualidad.
//
// TODOS LOS VALORES SON FICTICIOS: etiquetas de fantasía y montos redondos. Ningún test lee data/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validarSlotFill } from "./onboarding-mantenimiento.mjs";
import { pagoMensualPrestamo, normalizarCompromisos } from "./compromisos.mjs";
import { planDeCortes, mensualidadDeCortesDesde } from "./cortes-de-pago.mjs";
import { ordenPayoff } from "./tarjetas.mjs";
import { openLedger, leerPrestamos } from "./ledger.mjs";
import { leerModeloPagos } from "./pagos-disco.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

function correr(dir, sub, args) {
  const full = [CLI, sub, ...args, "--store", join(dir, "ses.jsonl"), "--db", join(dir, "l.sqlite")];
  try {
    return { code: 0, salida: execFileSync("node", full, { cwd: RAIZ, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }) };
  } catch (e) {
    return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}
const conDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "tasa-cero-"));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const prestamos = (dir) => {
  const db = openLedger(join(dir, "l.sqlite"));
  try { return leerPrestamos(db); } finally { db.close(); }
};

// ── la puerta ───────────────────────────────────────────────────────────────────────────────

test("la forma: tasa 0 de un PRÉSTAMO es válida; negativa no; la tarjeta sigue exigiendo > 0", () => {
  for (const v of ["0", "0.0", "0 %", "0,0"]) assert.deepEqual(validarSlotFill("prestamo[sint].tasa", v), { ok: true, errores: [] }, v);
  for (const v of ["-1", "-0.5", "LA_QUE_VISTE", "201"]) {
    assert.deepEqual(validarSlotFill("prestamo[sint].tasa", v).errores, ["valor-invalido-para-tasa"], v);
  }
  assert.deepEqual(validarSlotFill("tarjeta[sint].tasa", "0").errores, ["valor-invalido-para-tasa"], "la tarjeta no cambia");
  assert.equal(validarSlotFill("tarjeta[sint].tasa", "36").ok, true);
});

test("set-prestamo --tasa 0 llega al libro como 0; sin --tasa queda AUSENTE (null), jamás 0", () => {
  conDir((dir) => {
    const r = correr(dir, "set-prestamo", ["--etiqueta", "familiar-sint", "--monto", "1200", "--plazo", "12", "--tasa", "0", "--dia-pago", "15"]);
    assert.equal(r.code, 0, r.salida);
    assert.equal(correr(dir, "set-prestamo", ["--etiqueta", "sin-tasa-sint", "--monto", "600", "--plazo", "6"]).code, 0);
    assert.deepEqual(prestamos(dir).map((p) => [p.etiqueta, p.tasa]), [["familiar-sint", "0"], ["sin-tasa-sint", null]]);
    // otra escritura del MISMO préstamo no vacía el cero (un 0 no es «vacío»)
    assert.equal(correr(dir, "set-prestamo", ["--etiqueta", "familiar-sint", "--plazo", "10"]).code, 0);
    assert.equal(prestamos(dir).find((p) => p.etiqueta === "familiar-sint").tasa, "0");
  });
});

test("set-prestamo --tasa negativa se RECHAZA nombrado y no escribe nada", () => {
  conDir((dir) => {
    const r = correr(dir, "set-prestamo", ["--etiqueta", "neg-sint", "--monto", "100", "--plazo", "12", "--tasa", "-3"]);
    assert.equal(r.code, 1, r.salida);
    assert.match(r.salida, /valor-invalido-para-tasa/);
    assert.equal(existsSync(join(dir, "l.sqlite")), false, "rechazado ANTES de abrir el libro");
  });
});

// ── la mensualidad ──────────────────────────────────────────────────────────────────────────

test("con tasa 0 la mensualidad es saldo ÷ plazo restante y se rotula «sin interés»; sin tasa, «sin tasa»", () => {
  const cero = pagoMensualPrestamo({ saldo_centavos: 120000, tasa_anual_pct: "0", meses: 12 });
  assert.deepEqual(cero, { ok: true, centavos: 10000, modelo: "sin-interes" });
  const ausente = pagoMensualPrestamo({ saldo_centavos: 120000, tasa_anual_pct: null, meses: 12 });
  assert.deepEqual(ausente, { ok: true, centavos: 10000, modelo: "lineal-sin-tasa" });
  // ninguna división entre cero: el resultado es finito aun con un solo mes
  assert.deepEqual(pagoMensualPrestamo({ saldo_centavos: 99999, tasa_anual_pct: "0", meses: 1 }).centavos, 99999);
});

// ── el plan y los cortes ────────────────────────────────────────────────────────────────────

const P0 = { etiqueta: "familiar-sint", monto_centavos: 120000, plazo: "12", tasa: "0", dia_pago: 20, prioritaria: 0 };
const PX = { etiqueta: "sin-tasa-sint", monto_centavos: 60000, plazo: "6", tasa: null, dia_pago: null, prioritaria: 0 };

test("el orden de avalancha incluye al préstamo al 0 % CON tasa 0; el de tasa ausente es el único «sin tasa»", () => {
  const o = ordenPayoff([], [P0, PX]);
  assert.equal(o.ok, true);
  const porEtq = Object.fromEntries(o.filas.map((f) => [f.etiqueta, f.tasa]));
  assert.deepEqual(porEtq, { "familiar-sint": 0, "sin-tasa-sint": null });
  assert.equal(o.sin_tasa, 1);
});

test("los cortes: el préstamo al 0 % vence cada mes con saldo ÷ plazo", () => {
  const rComp = normalizarCompromisos({ prestamos: [P0], periodo: "2026-10", hoy: "2026-10-06" });
  const c = rComp.compromisos.find((x) => x.etiqueta === "familiar-sint") ?? rComp.sinHorizonte.find((x) => x.etiqueta === "familiar-sint");
  assert.deepEqual([c.mensual_centavos, c.modelo], [10000, "sin-interes"]);
  const plan = planDeCortes({
    prestamos: [P0], hoy: "2026-10-06", hasta: "2026-11-30",
    mensualidadPorPrestamo: mensualidadDeCortesDesde(rComp), disponiblePorMes: { "2026-10": 10000, "2026-11": 10000 },
  });
  assert.deepEqual(plan.cortes.map((x) => [x.fecha, x.entidad, x.pago_centavos, x.motivo]), [
    ["2026-10-20", "prestamo", 10000, "mensualidad-programada"],
    ["2026-11-20", "prestamo", 10000, "mensualidad-programada"],
  ]);
  assert.deepEqual(plan.ventanas.map((v) => v.cabe), [true, true]);
});

test("de punta a punta: lo que set-prestamo --tasa 0 escribe aparece en el ModeloPagos con tasa 0, mensualidad y vencimiento", () => {
  conDir((dir) => {
    assert.equal(correr(dir, "set-prestamo", ["--etiqueta", "familiar-sint", "--monto", "1200", "--plazo", "12", "--tasa", "0", "--dia-pago", "20"]).code, 0);
    assert.equal(correr(dir, "set-prestamo", ["--etiqueta", "sin-tasa-sint", "--monto", "600", "--plazo", "6"]).code, 0);
    const r = leerModeloPagos({ dbPath: join(dir, "l.sqlite"), hoy: "2026-10-06" });
    assert.equal(r.ok, true, JSON.stringify(r.errores?.slice(0, 3) ?? r.motivo));
    const ficha = (etq) => r.modelo.prestamos.find((p) => p.etiqueta === etq);
    const f0 = ficha("familiar-sint");
    assert.equal(f0.tasa_pct, 0);
    assert.equal(f0.mensualidad.centavos, 10000);
    assert.ok(Number.isInteger(f0.posicion_avalancha), "el préstamo al 0 % está en el orden del plan");
    assert.equal(f0.sin_fecha, false);
    const cortes = r.modelo.veredicto.meses.flatMap((m) => m.cortes).filter((c) => c.entidad === "prestamo" && c.etiqueta === "familiar-sint");
    assert.ok(cortes.length > 0, "el préstamo al 0 % vence en los cortes");
    for (const c of cortes) assert.equal(c.monto.centavos, 10000);
    // la tasa AUSENTE sigue ausente: null, no 0
    assert.equal(ficha("sin-tasa-sint").tasa_pct, null);
  });
});
