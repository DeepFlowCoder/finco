// tanda: rapida
// D-R3, etapa 3. Todo sintético; las puertas reciben SIEMPRE db y store de descarte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { validarGastoFijo } from "./gasto-fijo.mjs";
import { openLedger, leerGastosFijos } from "./ledger.mjs";
import { normalizarCompromisos } from "./compromisos.mjs";

const anual = (extra = {}) => ({ etiqueta: "Predial sintético", monto_centavos: 120000,
  clase_flujo: "gasto-real", periodicidad: "anual", mes_de_pago: 12, ...extra });

test("D-R3: la puerta exige mes anual válido y rechaza periodicidad o mes incoherentes", () => {
  for (const f of [
    { periodicidad: "anual" }, { periodicidad: "anual", mes_de_pago: 13 },
    { periodicidad: "anual", mes_de_pago: 0 }, { periodicidad: "semanal" },
    { periodicidad: "mensual", mes_de_pago: 12 }, { mes_de_pago: 12 },
  ]) assert.equal(validarGastoFijo(f).ok, false, JSON.stringify(f));
  assert.equal(validarGastoFijo(anual()).ok, true);
  assert.equal(validarGastoFijo({ periodicidad: "mensual" }).ok, true);
  assert.equal(validarGastoFijo({}).ok, true, "las filas previas siguen siendo escribibles");
});

test("D-R3: apartado anual reusa progresoDeHorizonte, incluye el mes actual y renueva el año pasado", async () => {
  const { apartadosAnuales } = await import("./apartados-anuales.mjs");
  const { progresoDeHorizonte } = await import("./progreso-horizonte.mjs");
  const r = apartadosAnuales({ gastosFijos: [anual()], hoy: "2030-10-10" });
  assert.equal(r.length, 1);
  assert.equal(r[0].plazo, "2030-12");
  assert.equal(r[0].meses_restantes, 3);
  const meta = { etiqueta: anual().etiqueta, target_centavos: 120000, deadline: "2030-12", estado: "activa" };
  assert.deepEqual(r[0].aportacion, progresoDeHorizonte({ metas: [meta], hoy: "2030-10-10" })[0].aportacion);
  assert.equal(r[0].aportacion.centavos, 40000);
  const pasado = apartadosAnuales({ gastosFijos: [anual({ mes_de_pago: 2 })], hoy: "2030-10-10" })[0];
  assert.equal(pasado.plazo, "2031-02");
  assert.equal(pasado.meses_restantes, 5);
  assert.equal(pasado.aportacion.centavos, 24000);
  assert.equal(apartadosAnuales({ gastosFijos: [anual()], hoy: "2030-12-31" })[0].aportacion.centavos, 120000);
  assert.equal(apartadosAnuales({ gastosFijos: [anual({ monto_centavos: 10 })], hoy: "2030-10-10" })[0].aportacion.centavos, 4,
    "el centavo redondea hacia arriba por el mismo juez");
});

test("D-R3: anual sin monto o mes es un hueco dicho; el mensual no es otro apartado", async () => {
  const { apartadosAnuales } = await import("./apartados-anuales.mjs");
  for (const f of [anual({ monto_centavos: null }), anual({ mes_de_pago: null })]) {
    const x = apartadosAnuales({ gastosFijos: [f], hoy: "2030-10-10" })[0];
    assert.equal(x.aportacion.estado, "sin-dato");
    assert.equal(x.aportacion.centavos, null);
    assert.ok(x.aportacion.glosa);
  }
  assert.deepEqual(apartadosAnuales({ gastosFijos: [anual({ periodicidad: "mensual", mes_de_pago: null }), anual({ periodicidad: null, mes_de_pago: null })], hoy: "2030-10-10" }), []);
});

test("D-R3: un gasto anual no compromete su importe entero cada mes", () => {
  const c = normalizarCompromisos({ gastosFijos: [anual()], hoy: "2030-10-10", periodo: "2030-10" });
  const filas = [...c.compromisos, ...c.permanentes, ...c.sinHorizonte];
  assert.equal(filas.length, 1);
  assert.equal(filas[0].mensual_centavos, 40000);
});

test("D-R3: el gasto anual no se anuncia como vencimiento mensual en la agenda", async () => {
  const { fechaDeGastoFijo } = await import("./apartados-anuales.mjs");
  assert.equal(fechaDeGastoFijo(anual({ dia_pago: 15 }), "2030-10-10"), "2030-12-15");
  assert.equal(fechaDeGastoFijo(anual({ dia_pago: 15 }), "2030-12-16"), "2031-12-15");
  assert.equal(fechaDeGastoFijo(anual({ dia_pago: 31, mes_de_pago: 2 }), "2032-01-01"), "2032-02-29");
  assert.equal(fechaDeGastoFijo(anual({ dia_pago: null }), "2030-10-10"), null);
});

test("D-R3: set-gasto-fijo persiste anual por STDIN; segunda escritura no pierde campos ni imprime montos", () => {
  const dir = mkdtempSync(join(tmpdir(), "apartado-anual-"));
  const db = join(dir, "l.sqlite"), store = join(dir, "sesiones.jsonl");
  const correr = (args, input = "") => spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", "set-gasto-fijo",
    "--db", db, "--store", store, "--etiqueta", "Anual sintético", ...args], { input, encoding: "utf8" });
  try {
    const alta = correr(["--monto", "-", "--periodicidad", "anual", "--mes-de-pago", "12", "--clase-flujo", "gasto-real", "--json"], "1234.56\n");
    assert.equal(alta.status, 0, alta.stderr);
    assert.ok(!`${alta.stdout}${alta.stderr}`.includes("1234"));
    const editar = correr(["--dia-pago", "20", "--json"]);
    assert.equal(editar.status, 0, editar.stderr);
    const l = openLedger(db);
    const g = leerGastosFijos(l)[0];
    l.close();
    assert.deepEqual([g.periodicidad, g.mes_de_pago, g.dia_pago, g.monto_centavos], ["anual", 12, 20, 123456]);
    const antes = readFileSync(store);
    const negar = correr(["--mes-de-pago", "13", "--json"]);
    assert.equal(negar.status, 1, negar.stderr);
    assert.equal(JSON.parse(negar.stdout).ok, false);
    assert.deepEqual(readFileSync(store), antes, "el rechazo ocurre antes de escribir");
    const presupuesto = (montos = false) => spawnSync(process.execPath, ["scripts/presupuesto.mjs", "--db", db,
      "--local", join(dir, "local-ausente.json"), "--reclasificaciones", join(dir, "reclas-ausente.json"),
      "--hoy", "2030-10-10", "--json", ...(montos ? ["--montos"] : [])], { encoding: "utf8" });
    const sin = presupuesto();
    assert.equal(sin.status, 0, sin.stderr);
    const j = JSON.parse(sin.stdout);
    assert.equal(j.apartados.total, null);
    assert.equal(j.apartados.lista[0].centavos, null);
    assert.ok(!sin.stdout.includes("123456") && !sin.stdout.includes("41152"));
    const con = presupuesto(true);
    assert.equal(con.status, 0, con.stderr);
    assert.equal(JSON.parse(con.stdout).apartados.total, 41152);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
