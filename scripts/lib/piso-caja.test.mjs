// tanda: rapida
// «piso b», capitán 2026-11-11: sólo cuentas de gasto declaradas. Todo sintético.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { openLedger, leerCuentas, leerVerificaciones, marcarVerificacion } from "./ledger.mjs";
import { seguimientoDelMes } from "./presupuesto-modelo.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { construirTableroHogar } from "./tablero-hogar-modelo.mjs";
import { seccionHoy } from "./tablero-hogar-pantalla.mjs";
import { validarModeloPagos, proyectarSinMontos } from "./pagos-contrato.mjs";

const hoy = "2030-01-03";
const cuenta = (extra = {}) => ({ etiqueta: "Gasto sintético", de_gasto: 1, saldo_centavos: 9000, ...extra });
const marca = (extra = {}) => ({ entidad: "cuenta", etiqueta: "Gasto sintético", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2029-12-20", ...extra });
const piso = async (extra = {}) => (await import("./piso-caja.mjs")).pisoDeCaja({ hoy, cuentas: [cuenta()], verificaciones: [marca()], ...extra });
const mes = (libre = 62000) => ({ n: 8, necesario: 0, discrecional: libre, mixto: 0, deuda: 0,
  "sin-categoria": 0, vivienda: 0, unico: 0, mecanica: 0, porDiaCubeta: {} });
const seguir = (pisoCaja) => seguimientoDelMes({ hoy, pisoCaja,
  ingresos: [{ periodicidad_pago: "quincenal", dia_pago: 10, dia_pago_2: 25 }],
  porMes: { "2029-12": mes(), "2030-01": mes(0) } });

test("piso b: cuenta declarada y vigente limita el margen menor que el tope; conserva rango", async () => {
  const p = await piso();
  assert.equal(p.compuerta.estado, "confiable");
  assert.equal(p.compuerta.n_evaluados, 1);
  assert.equal(p.saldo.centavos, 9000);
  const r = seguir(p).rangos[0];
  assert.equal(r.disponibleSinCaja, 31000);
  assert.equal(r.disponible, 9000);
  assert.equal(r.mandaLaCaja, true);
  assert.equal(r.minimo, Math.round(Math.round(9000 / 7) * .85));
  assert.equal(r.maximo, Math.round(Math.round(9000 / 7) * 1.15));
});

test("piso b: saldo mayor que el margen no lo aumenta", async () => {
  const r = seguir(await piso({ cuentas: [cuenta({ saldo_centavos: 100000 })] })).rangos[0];
  assert.equal(r.disponible, 31000);
  assert.equal(r.mandaLaCaja, false);
});

test("piso b: verificación vencida, ausente o sólo declarada se dice y no se usa", async () => {
  for (const verificaciones of [[], [marca({ verificado_en: "2029-10-01" })], [marca({ fuente: "declarado" })]]) {
    const p = await piso({ verificaciones });
    assert.equal(p.compuerta.estado, "no-confiable");
    assert.equal(p.saldo.estado, "sin-dato");
    assert.ok(p.saldo.glosa);
    assert.equal(seguir(p).rangos[0].disponible, 31000);
    assert.equal(seguir(p).rangos[0].mandaLaCaja, false);
  }
});

test("piso b: sin cuenta declarada no hay un cero; las otras cuentas nunca se suman", async () => {
  const p = await piso({ cuentas: [cuenta({ de_gasto: null }), cuenta({ etiqueta: "Otra", de_gasto: 0 })] });
  assert.equal(p.compuerta.estado, "sin-datos");
  assert.equal(p.compuerta.n_evaluados, 0);
  assert.equal(p.saldo.centavos, null);
  assert.equal(p.motivo, "sin-cuentas-de-gasto");
  assert.equal(seguir(p).rangos[0].disponible, 31000);
});

test("piso b: el saldo de una cuenta de metas queda excluido, aunque la marquen de gasto", async () => {
  const p = await piso({ metas: [{ cuenta: "Gasto sintético", estado: "activa" }] });
  assert.equal(p.saldo.centavos, null);
  assert.equal(p.motivo, "cuentas-reservadas-para-metas");
  const q = await piso({ cuentas: [cuenta(), cuenta({ etiqueta: "Ahorro", saldo_centavos: 100000 })],
    verificaciones: [marca(), marca({ etiqueta: "Ahorro" })], metas: [{ cuenta: "Ahorro", estado: "activa" }] });
  assert.equal(q.saldo.centavos, 9000);
});

test("piso b: todas las cuentas elegidas deben tener saldo vigente; no se suma un parcial", async () => {
  const cuentas = [cuenta(), cuenta({ etiqueta: "Otra" })];
  const p = await piso({ cuentas, verificaciones: [marca()] });
  assert.equal(p.saldo.centavos, null);
  const q = await piso({ cuentas, verificaciones: [marca(), marca({ etiqueta: "Otra" })] });
  assert.equal(q.saldo.centavos, 18000);
  assert.equal(q.compuerta.n_evaluados, 2);
});

test("piso b: cero y saldo negativo vigentes conservan el rango y el déficit", async () => {
  for (const saldo_centavos of [0, -9000]) {
    const r = seguir(await piso({ cuentas: [cuenta({ saldo_centavos })] })).rangos[0];
    assert.equal(r.disponible, saldo_centavos);
    assert.ok(r.minimo <= r.maximo);
  }
});

test("piso b: el mismo saldo cruza plan, celdas y pantalla, que también dice por qué falta", () => {
  const ins = { cuentas: [cuenta()], verificaciones: [marca()], presupuesto: {
    ingresos: [{ periodicidad_pago: "quincenal", dia_pago: 10, dia_pago_2: 25 }],
    gasto_por_mes: { "2029-12": mes(), "2030-01": mes(0) },
  } };
  const m = construirModeloPagos(ins, { hoy });
  assert.equal(validarModeloPagos(m).ok, true);
  const t = construirTableroHogar({ modelo: m });
  assert.equal(t.hoy_.piso_caja, m.plan.presupuesto.piso_caja);
  assert.equal(t.hoy_.diario.disponible.centavos, 9000);
  assert.match(seccionHoy(t), /Hoy manda la cuenta/);
  assert.doesNotMatch(seccionHoy(proyectarSinMontos(t)), /\$[\d,.]/);
  const sinHistoria = construirTableroHogar({ modelo: construirModeloPagos({ cuentas: [cuenta()], verificaciones: [marca()] }, { hoy }) });
  assert.match(seccionHoy(sinHistoria), /falta margen del presupuesto/);
  const sin = construirTableroHogar({ modelo: construirModeloPagos({ ...ins, cuentas: [] }, { hoy }) });
  assert.match(seccionHoy(sin), /Piso de caja no disponible: no has declarado/);
  const vencido = construirTableroHogar({ modelo: construirModeloPagos({ ...ins, verificaciones: [marca({ verificado_en: "2029-10-01" })] }, { hoy }) });
  assert.match(seccionHoy(vencido), /falta saldo con verificación vigente/);
});

test("piso b: set-cuenta declara la marca, preserva saldo y verificación; no acepta otros valores", () => {
  const dir = mkdtempSync(join(tmpdir(), "piso-caja-"));
  const db = join(dir, "l.sqlite"), store = join(dir, "s.jsonl");
  const set = (args, input = "") => spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", "set-cuenta",
    "--db", db, "--store", store, "--etiqueta", "Gasto sintético", "--json", ...args], { encoding: "utf8", input });
  try {
    assert.equal(set(["--saldo", "-", "--fuente", "portal"], "1234.56\n").status, 0);
    const l = openLedger(db), antes = leerVerificaciones(l);
    l.close();
    const r = set(["--de-gasto", "si"]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!r.stdout.includes("123456"));
    const n = openLedger(db);
    assert.deepEqual([leerCuentas(n)[0].de_gasto, leerCuentas(n)[0].saldo_centavos], [1, 123456]);
    assert.deepEqual(leerVerificaciones(n), antes, "la decisión no reescribe el saldo ni su sello");
    marcarVerificacion(n, { entidad: "cuenta", etiqueta: "Gasto sintético", campo: "saldo", fuente: "portal", verificado_en: hoy });
    n.close();
    for (const montos of [false, true]) {
      const cli = spawnSync(process.execPath, ["scripts/presupuesto.mjs", "--db", db, "--json", "--hoy", hoy,
        "--local", join(dir, "local-ausente.json"), "--reclasificaciones", join(dir, "reclas-ausente.json"),
        ...(montos ? ["--montos"] : [])], { encoding: "utf8" });
      assert.equal(cli.status, 0, cli.stderr);
      const salida = JSON.parse(cli.stdout);
      assert.equal(salida.piso_caja.estado, "confiable");
      assert.equal(salida.piso_caja.saldo, montos ? 123456 : null);
      if (!montos) assert.ok(!cli.stdout.includes("123456") && !cli.stdout.includes("1234.56"));
    }
    const texto = readFileSync(store);
    assert.equal(set(["--de-gasto", "quizá"]).status, 1);
    assert.deepEqual(readFileSync(store), texto);
    assert.equal(set(["--de-gasto", "no"]).status, 0);
    const f = openLedger(db);
    assert.equal(leerCuentas(f)[0].de_gasto, 0);
    f.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
