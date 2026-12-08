// tanda: rapida
// Tests del presupuesto (PR-1 del plan de salida de deudas). Fixtures 100% SINTÉTICAS.
//
// Lo que defienden, por orden de daño si se rompe:
//   1. IDENTIDAD con `plan.mjs` (§1b/§2a-§2c/§3 del borrador): la composición por cubeta, la
//      capacidad y el rango diario reproducen EXACTAMENTE su aritmética (conteos y proporciones).
//   2. El DENOMINADOR de toda proporción viaja declarado (una proporción sin su denominador se
//      lee como si el promedio tuviera todos los meses).
//   3. Un mes a MEDIO INGERIR se marca, no se disimula (baja el promedio y hay que decirlo).
//   4. Sin ingreso completo, la capacidad sale `ingreso-incompleto` y NADA se rellena (abono null).
//   5. LEAK-SAFE: sin `--montos` no sale ni un `$`; los montos sólo con `--montos`.
//
// Correr: node --test scripts/lib/presupuesto-modelo.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { openLedger, migrate, insertEstado, insertTransacciones, upsertAsercion } from "./ledger.mjs";
import {
  claseDeCategoria, composicionPorMes, ventanaCompleta, promedioDeVentana, necesarioYLibre,
  ingresoDelRegistro, capacidadDeAbono, topeYDiario, rangoDiarioDeQuincena, construirPresupuesto, presupuestoPorCategoria,
  NIVELES_DE_AJUSTE, MARGEN_DIARIO_PCT,
} from "./presupuesto-modelo.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));

// ── la fixture pura: DOS meses completos iguales + UN mes a medio ingerir ─────────────────
// Cubetas de un mes completo (necesario incluye la vivienda; mecánica y únicos van aparte):
//   necesario 90 000 (despensa 30 000 + vivienda 60 000) · discrecional 12 000 · mixto 9 000 ·
//   deuda 6 000 · sin-categoría 15 000 · mecánica 9 000 · único 3 000 · ingreso_visto 150 000.
const fila = (fecha, categoria, monto_centavos) => ({ fecha, categoria, monto_centavos });
const MES_COMPLETO = (mes) => [
  fila(`${mes}-05`, "gasto.despensa", -30_000),
  fila(`${mes}-06`, "gasto.vivienda", -60_000),
  fila(`${mes}-07`, "gasto.restaurantes", -12_000),
  fila(`${mes}-08`, "gasto.transporte", -9_000),
  fila(`${mes}-09`, "gasto.comisiones", -6_000),
  fila(`${mes}-10`, "sin-categoria", -15_000),
  fila(`${mes}-11`, "mecanica.pago-deuda", -9_000),
  fila(`${mes}-12`, "gasto.boda", -3_000),
  fila(`${mes}-13`, "ingreso.nomina", 150_000),
];
const MES_MEDIO = [
  fila("2026-04-05", "gasto.despensa", -9_000),
  fila("2026-04-06", "gasto.restaurantes", -3_000),
];
const FILAS = [...MES_COMPLETO("2026-02"), ...MES_COMPLETO("2026-03"), ...MES_MEDIO];
const HOY = "2026-05-10";

// Promedio sobre la ventana [02, 03, 04] (todo divide exacto):
const GASTO_ESPERADO = { necesario: 63_000, discrecional: 9_000, mixto: 6_000, deuda: 4_000, "sin-categoria": 10_000, vivienda: 40_000, mecanica: 6_000, unico: 2_000 };
const GASTO_RECURRENTE_ESPERADO = 92_000;

test("claseDeCategoria particiona el eje `necesidad` sin colapsar la mecánica ni los únicos", () => {
  assert.equal(claseDeCategoria(tax, "gasto.despensa"), "necesario");
  assert.equal(claseDeCategoria(tax, "gasto.restaurantes"), "discrecional");
  assert.equal(claseDeCategoria(tax, "gasto.transporte"), "mixto");
  assert.equal(claseDeCategoria(tax, "gasto.comisiones"), "deuda");
  assert.equal(claseDeCategoria(tax, "mecanica.pago-deuda"), "mecanica");
  assert.equal(claseDeCategoria(tax, "gasto.boda"), "unico");
  assert.equal(claseDeCategoria(tax, "ingreso.nomina"), "ingreso");
  assert.equal(claseDeCategoria(tax, "sin-categoria"), "sin-categoria");
  assert.equal(claseDeCategoria(tax, "categoria-inexistente"), "sin-categoria", "una categoría desconocida NO se adivina");
});

test("§COMPOSICION-1 · la composición por mes da los centavos y el conteo exactos", () => {
  const { porMes, meses } = composicionPorMes({ filas: FILAS, tax });
  assert.deepEqual(meses, ["2026-02", "2026-03", "2026-04"]);
  assert.equal(porMes["2026-02"].n, 9);
  assert.equal(porMes["2026-02"].necesario, 90_000);
  assert.equal(porMes["2026-02"].vivienda, 60_000, "la vivienda se anota aparte DENTRO de lo necesario");
  assert.equal(porMes["2026-02"].discrecional, 12_000);
  assert.equal(porMes["2026-02"].mixto, 9_000);
  assert.equal(porMes["2026-02"].deuda, 6_000);
  assert.equal(porMes["2026-02"]["sin-categoria"], 15_000);
  assert.equal(porMes["2026-02"].mecanica, 9_000);
  assert.equal(porMes["2026-02"].unico, 3_000);
  assert.equal(porMes["2026-02"].ingreso_visto, 150_000, "el abono de nómina se cuenta como señal, jamás como ingreso del hogar");
  assert.equal(porMes["2026-04"].n, 2, "el mes a medio ingerir tiene su propio conteo");
  // un abono en categoría de ingreso se cuenta como ingreso VISTO (jamás ingreso del hogar); un
  // cargo en categoría de ingreso (lado contradicho) NO es gasto ni toca ninguna cubeta.
  const { porMes: conAbono } = composicionPorMes({ filas: [...FILAS, fila("2026-02-14", "ingreso.reembolso", 5_000), fila("2026-02-15", "ingreso.nomina", -1_000)], tax });
  assert.equal(conAbono["2026-02"].necesario, 90_000, "un abono de reembolso no infla el gasto");
  assert.equal(conAbono["2026-02"].ingreso_visto, 155_000, "el abono de reembolso es ingreso VISTO; el cargo en ingreso no toca nada");
});

test("§VENTANA-1 · la ventana toma sólo meses COMPLETOS y marca el mes a medio ingerir", () => {
  const { porMes } = composicionPorMes({ filas: FILAS, tax });
  const { ventana, ultimoMes, flojos } = ventanaCompleta({ porMes, hoy: HOY, meses: 6 });
  assert.deepEqual(ventana, ["2026-02", "2026-03", "2026-04"], "el mes EN CURSO (2026-05) queda fuera");
  assert.equal(ultimoMes, "2026-04");
  assert.deepEqual(flojos, ["2026-04"], "el mes con menos de la mitad de filas que la mediana se MARCA");
});

test("§PROMEDIO-1 · el promedio, las proporciones y la partición necesario/libre reproducen plan.mjs", () => {
  const { porMes } = composicionPorMes({ filas: FILAS, tax });
  const { ventana } = ventanaCompleta({ porMes, hoy: HOY, meses: 6 });
  const GASTO = promedioDeVentana({ porMes, ventana });
  assert.deepEqual(GASTO, GASTO_ESPERADO);
  const { necesarioTotal, libreActual } = necesarioYLibre({ GASTO, pctMixtoNec: 50, pctSincatNec: 50, reduccionVida: 0 });
  assert.equal(necesarioTotal, 75_000);
  assert.equal(libreActual, 17_000);
  const total = GASTO.necesario + GASTO.discrecional + GASTO.mixto + GASTO.deuda + GASTO["sin-categoria"];
  assert.equal(total, GASTO_RECURRENTE_ESPERADO, "el gasto recurrente ES el denominador declarado");
  // Las proporciones exactas (identidad con plan.mjs, que imprime `(c / gastoRecurrente)·100`):
  const pct = (c) => Number(((c / GASTO_RECURRENTE_ESPERADO) * 100).toFixed(1));
  assert.equal(pct(GASTO.necesario), 68.5);
  assert.equal(pct(GASTO.discrecional), 9.8);
  assert.equal(pct(GASTO.mixto), 6.5);
  assert.equal(pct(GASTO["sin-categoria"]), 10.9);
  assert.equal(pct(GASTO.deuda), 4.3);
  assert.equal(pct(GASTO.necesario) + pct(GASTO.discrecional) + pct(GASTO.mixto) + pct(GASTO["sin-categoria"]) + pct(GASTO.deuda), 100);
});

test("§CAPACIDAD-1 · sin ingreso completo la capacidad sale `ingreso-incompleto` y nada se rellena", () => {
  const c = capacidadDeAbono({ ingresoTotal: 0, ingresoCompleto: false, necesarioTotal: 75_000, libreActual: 17_000, programadoNoDescontado: 0 });
  assert.equal(c.length, 3);
  assert.deepEqual(c.map((x) => x.nombre), ["conservador", "moderado", "agresivo"]);
  assert.deepEqual(c.map((x) => x.nivel), [100, 60, 30]);
  assert.deepEqual(c.map((x) => x.tope), [17_000, 10_200, 5_100]);
  for (const e of c) {
    assert.equal(e.abono, null, "el abono NO se rellena con un número sin ingreso");
    assert.equal(e.motivo, "ingreso-incompleto");
  }
});

test("§CAPACIDAD-2 · con ingreso completo, tope y abono salen derivados y `no-sobra` se dice", () => {
  const c = capacidadDeAbono({ ingresoTotal: 100_000, ingresoCompleto: true, necesarioTotal: 75_000, libreActual: 17_000, programadoNoDescontado: 0 });
  assert.deepEqual(c.map((x) => x.abono), [8_000, 14_800, 19_900]);
  assert.deepEqual(c.map((x) => x.motivo), [null, null, null]);
  const poco = capacidadDeAbono({ ingresoTotal: 50_000, ingresoCompleto: true, necesarioTotal: 75_000, libreActual: 17_000, programadoNoDescontado: 0 });
  assert.equal(poco[0].motivo, "no-sobra");
  assert.ok(poco[0].abono < 0, "el abono negativo no se acota a cero en silencio");
});

test("§DIARIO-1 · el tope y el rango diario son ±15% y el recálculo respeta la quincena", () => {
  const td = topeYDiario({ tope: 31_000, dias: 31 });
  assert.equal(td.topeMensual, 31_000);
  assert.equal(td.topeQuincena, 15_500);
  assert.equal(td.diario, 1_000);
  assert.equal(td.minimo, 850);
  assert.equal(td.maximo, 1_150);
  assert.equal(MARGEN_DIARIO_PCT, 15);
  const rq = rangoDiarioDeQuincena({ topeQuincena: 10_000, gastadoQuincena: 0, diasRestantes: 10 });
  assert.equal(rq.disponible, 10_000);
  assert.equal(rq.centro, 1_000);
  assert.equal(rq.minimo, 850);
  assert.equal(rq.maximo, 1_150);
  const gastado = rangoDiarioDeQuincena({ topeQuincena: 10_000, gastadoQuincena: 4_000, diasRestantes: 10 });
  assert.equal(gastado.disponible, 6_000, "un día que se pasa baja los siguientes");
  assert.equal(gastado.centro, 600);
});

test("§INGRESO-1 · el ingreso sale del REGISTRO y un participante sin fila se declara", () => {
  const ing = ingresoDelRegistro({
    ingresos: [{ etiqueta: "Dos", modalidad: "observado", neto_centavos: 5_000_000 }],
    participantes: [{ id: 1, nombre: "Uno" }, { id: 2, nombre: "Dos" }],
  });
  assert.equal(ing.completo, false, "un participante sin ingreso = ingreso incompleto");
  assert.equal(ing.total, 5_000_000);
  assert.equal(ing.filas.length, 2);
  assert.equal(ing.filas.find((f) => f.etiqueta === "Uno").motivo, "sin-fila-de-ingreso");
  assert.equal(ing.filas.find((f) => f.etiqueta === "Dos").centavos, 5_000_000);
  // Un ingreso que no deriva su neto (faltan insumos) NO es cero: cae a incompleto con motivo.
  const roto = ingresoDelRegistro({
    ingresos: [{ etiqueta: "Dos", modalidad: "modelo", bruto_centavos: 5_000_000 }],
    participantes: [{ id: 1, nombre: "Uno" }, { id: 2, nombre: "Dos" }],
  });
  assert.equal(roto.completo, false);
  assert.equal(roto.filas.find((f) => f.etiqueta === "Dos").motivo, "factor-sin-insumos");
});

test("§ARMADO-1 · construirPresupuesto compone todo y declara el denominador", () => {
  const m = construirPresupuesto({
    filas: FILAS, tax, hoy: HOY,
    ingresos: [{ etiqueta: "Dos", modalidad: "observado", neto_centavos: 5_000_000 }],
    participantes: [{ id: 1, nombre: "Uno" }, { id: 2, nombre: "Dos" }],
    prestamos: [{ etiqueta: "Auto", monto_centavos: 894_0000, plazo: 34, tasa: "12.4", prioritaria: 0 }],
  });
  assert.equal(m.gastoRecurrente, GASTO_RECURRENTE_ESPERADO);
  assert.equal(m.necesarioTotal, 75_000);
  assert.equal(m.libreActual, 17_000);
  assert.equal(m.ingreso.completo, false);
  assert.equal(m.dias, 31, "mayo tiene 31 días");
  assert.equal(m.capacidad[0].motivo, "ingreso-incompleto");
  assert.equal(m.diario[0].topeMensual, 17_000);
  assert.deepEqual(NIVELES_DE_AJUSTE.map((n) => n.pct), [100, 60, 30]);
});

// ── el CLI: ledger SINTÉTICO, salida leak-safe ────────────────────────────────────────────

/** Siembra un ledger con el esquema REAL y datos sintéticos: 2 participantes, 1 ingreso (la
 * pareja; el capitán SIN fila), 1 préstamo, 3 meses de movimientos (uno a medio ingerir). */
function sembrar(db) {
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Dos", "s1");
  db.prepare(
    "INSERT INTO ingreso (etiqueta, modalidad, neto_centavos, periodicidad_pago, dia_pago, inicio, sesion_id) VALUES (?,?,?,?,?,?,?)",
  ).run("Dos", "observado", 5_000_000, "mensual", 28, "2026-01-01", "s1");
  db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, sesion_id) VALUES (?,?,?,?,?,?,?)")
    .run("Auto sint", 2, 894_0000, 34, "12.4", 0, "s1");

  const estado = (periodo, filas) => {
    const inst = "banco-sintetico";
    const sha = `sha-sint-${periodo}`;
    const e = insertEstado(db, { institucion: inst, periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
    insertTransacciones(db, e, filas, sha);
    upsertAsercion(db, { institucion: inst, periodo, convencion: "activo", saldo_anterior_centavos: 0, saldo_cierre_centavos: 0, origen_sha256: sha, fuente: "estado-de-cuenta", creada_en: "2026-05-01T00:00:00Z" });
  };
  const m = (dia, descripcion, monto) => ({ fecha: `2026-${dia}`, descripcion, monto_centavos: monto, moneda: "MXN" });
  // necesario (SUPER) · discrecional (TACOS) · mixto (UBER) · deuda (COMISION): 4 filas por mes completo.
  const lleno = [
    m("02-05", "SUPER SINTA", -30_000),
    m("02-06", "TACOS SINTA", -12_000),
    m("02-07", "UBER SINTA", -9_000),
    m("02-08", "COMISION SINTA", -6_000),
  ];
  estado("2026-02", lleno);
  estado("2026-03", lleno.map((f) => ({ ...f, fecha: f.fecha.replace("02-", "03-") })));
  estado("2026-04", [m("04-05", "SUPER SINTA", -10_000)]); // a medio ingerir
  return db;
}

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const salida = (r) => `${r.stdout}${r.stderr}`;

test("§CLI-1 · sin --montos no sale ni un $; con --montos sí, y el denominador y el mes a medio ingerir se declaran", () => {
  const dir = mkdtempSync(join(tmpdir(), "presup-"));
  try {
    const db = join(dir, "l.sqlite");
    sembrar(openLedger(db)).close();

    const sin = node(["scripts/presupuesto.mjs", "--db", db, "--hoy", "2026-05-10", "--json", "--local", join(dir, "local.json"), "--reclasificaciones", join(dir, "store.json")]);
    assert.equal(sin.status, 0, `el CLI falló: ${salida(sin).slice(0, 400)}`);
    assert.ok(!sin.stdout.includes("$"), "sin --montos no debe salir ni un $ (stdout)");
    assert.ok(!sin.stderr.includes("$"), "sin --montos no debe salir ni un $ (stderr)");
    const j = JSON.parse(sin.stdout);
    assert.equal(j.ok, true);
    assert.ok(j.denominador, "el DENOMINADOR de las proporciones viaja declarado");
    assert.deepEqual(j.ventana.a_medio_ingerir, ["2026-04"], "el mes a medio ingerir se MARCA");
    assert.equal(j.gasto.gasto_recurrente, null, "sin --montos los montos van en null");
    for (const k of ["necesario", "libre", "mixto", "sin_categoria", "costo_deuda"]) {
      assert.equal(j.gasto.cubetas[k].centavos, null);
      assert.equal(typeof j.gasto.cubetas[k].pct, "number", `la proporción de ${k} se declara`);
    }
    assert.equal(j.ingreso.completo, false);
    assert.deepEqual(j.ingreso.motivos, ["sin-fila-de-ingreso"]);
    assert.equal(j.capacidad[0].motivo, "ingreso-incompleto");
    assert.equal(j.capacidad[0].abono, null);

    const con = node(["scripts/presupuesto.mjs", "--db", db, "--hoy", "2026-05-10", "--json", "--montos", "--local", join(dir, "local.json"), "--reclasificaciones", join(dir, "store.json")]);
    assert.equal(con.status, 0);
    const jm = JSON.parse(con.stdout);
    assert.equal(typeof jm.gasto.gasto_recurrente, "number", "con --montos el gasto recurrente sale en centavos");
    assert.equal(jm.gasto.gasto_recurrente, 41_333);
    assert.equal(jm.gasto.necesario_total, 30_333, "necesario 23 333 + mixto/2 3 000 + sin-cat/2 0 + deuda 4 000");
    assert.equal(jm.gasto.libre_actual, 11_000, "discrecional 8 000 + mixto/2 3 000 + sin-cat/2 0");
    assert.equal(jm.ingreso.total, 5_000_000);
    assert.equal(jm.capacidad[0].tope, 11_000);

    // texto sin montos: máscaras, nunca cifras; y el aviso de la bandera
    const texto = node(["scripts/presupuesto.mjs", "--db", db, "--hoy", "2026-05-10", "--local", join(dir, "local.json"), "--reclasificaciones", join(dir, "store.json")]);
    assert.equal(texto.status, 0);
    assert.ok(!salida(texto).includes("$"));
    assert.match(salida(texto), /los montos salen con --montos/);
    assert.match(salida(texto), /a medio ingerir/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§CLI-2 · un libro AUSENTE se niega por su nombre y no se crea", () => {
  const dir = mkdtempSync(join(tmpdir(), "presup-"));
  try {
    const ausente = join(dir, "no-existe.sqlite");
    const r = node(["scripts/presupuesto.mjs", "--db", ausente]);
    assert.notEqual(r.status, 0);
    assert.match(salida(r), /no hay ledger/);
    assert.equal(existsSync(ausente), false, "un camino de lectura NO crea el ledger");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── el PRESUPUESTO POR CATEGORÍA (D1 = a): el tope del nivel, desglosado ─────────────────────
// Fixture SINTÉTICA y determinista: 7 meses × 40 filas con importes «feos» (no dividen exacto),
// sobre categorías de `taxonomy.json` más una categoría que la taxonomía no conoce (cae en sin
// categoría con esa llave) y filas que el panel deja fuera (mecánica, boda, ingreso).
function filasSinteticas({ semilla = 7, meses = ["2031-01", "2031-02", "2031-03", "2031-04", "2031-05", "2031-06", "2031-07"], porMes = 40 } = {}) {
  let x = semilla;
  const azar = () => ((x = (x * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
  const cats = [
    "gasto.restaurantes", "gasto.viajes", "gasto.entretenimiento", "gasto.compras", "gasto.transporte",
    "gasto.suscripciones", "gasto.despensa", "gasto.vivienda", "gasto.comisiones", "sin-categoria",
    "categoria-que-no-existe", "mecanica.pago-deuda", "gasto.boda",
  ];
  const out = [];
  for (const mes of meses) {
    for (let k = 0; k < porMes; k++) {
      const dia = String(1 + Math.floor(azar() * 28)).padStart(2, "0");
      out.push(fila(`${mes}-${dia}`, cats[Math.floor(azar() * cats.length)], -(1 + Math.floor(azar() * 987_654))));
    }
    out.push(fila(`${mes}-28`, "ingreso.nomina", 4_000_000));
  }
  return out;
}
const HOY_CAT = "2031-08-09";
const CUBETAS_DEL_MES = ["necesario", "discrecional", "mixto", "deuda", "sin-categoria", "unico", "mecanica"];

test("§CATEGORIA-1 · Σ de las referencias libres = el tope del plan, en los tres niveles y en «otro», Δ = 0", () => {
  const filas = filasSinteticas();
  const niveles = [...NIVELES_DE_AJUSTE, { nombre: "otro", pct: 45 }];
  for (const [p, q] of [[50, 50], [30, 70], [0, 100], [100, 0], [33, 67]]) {
    const plan = construirPresupuesto({ filas, tax, hoy: HOY_CAT, niveles, pctMixtoNec: p, pctSincatNec: q });
    for (const [i, n] of niveles.entries()) {
      const d = presupuestoPorCategoria({ porMes: plan.porMes, tax, hoy: HOY_CAT, nivelPct: n.pct, pctMixtoNec: p, pctSincatNec: q });
      assert.equal(d.ok, true);
      const filasPanel = [...d.libres, d.sin_categoria, ...d.no_recorta];
      const suma = filasPanel.reduce((a, f) => a + f.referencia_libre, 0);
      assert.equal(suma, plan.capacidad[i].tope, `p=${p} q=${q} ${n.nombre}: Σ referencias libres ≠ tope del plan`);
      assert.equal(d.tope, plan.capacidad[i].tope, "el tope del desglose ES el de capacidadDeAbono");
      assert.equal(d.suma_libre, d.tope);
      for (const f of d.no_recorta) assert.equal(f.referencia_libre, 0, "lo necesario y la deuda no se recortan");
      for (const f of filasPanel) assert.equal(f.referencia, f.parte_necesaria + f.referencia_libre);
    }
  }
});

test("§CATEGORIA-2 · Σ por categoría de un mes = sus cubetas, al centavo (y el panel suma lo gastado del mes)", () => {
  const filas = filasSinteticas({ semilla: 11 });
  const { porMes } = composicionPorMes({ filas, tax });
  for (const [mes, b] of Object.entries(porMes)) {
    const porCubeta = Object.fromEntries(CUBETAS_DEL_MES.map((k) => [k, 0]));
    for (const [id, c] of Object.entries(b.porCategoria)) porCubeta[claseDeCategoria(tax, id)] += c;
    for (const k of CUBETAS_DEL_MES) assert.equal(porCubeta[k], b[k], `${mes} · ${k}`);
    assert.equal(b.porCategoria["categoria-que-no-existe"], undefined, "una categoría desconocida NO tiene llave propia");
  }
  const d = presupuestoPorCategoria({ porMes, tax, hoy: "2031-07-20", nivelPct: 60 });
  const bm = porMes[d.comparado.mes];
  const gastado = [...d.libres, d.sin_categoria, ...d.no_recorta].reduce((a, f) => a + f.gastado, 0);
  assert.equal(gastado, bm.necesario + bm.discrecional + bm.mixto + bm.deuda + bm["sin-categoria"]);
});

test("§CATEGORIA-3 · lo sin categoría es un renglón propio y JAMÁS se reparte (sabotaje ⇒ ROJO)", () => {
  const base = filasSinteticas({ semilla: 3 }).filter((f) => f.categoria !== "sin-categoria" && f.categoria !== "categoria-que-no-existe");
  const sin = presupuestoPorCategoria({ porMes: composicionPorMes({ filas: base, tax }).porMes, tax, hoy: HOY_CAT, nivelPct: 60 });
  assert.equal(sin.sin_categoria.categoria, "sin-categoria", "el renglón existe aunque no haya nada sin categoría");
  assert.equal(sin.sin_categoria.gastado, 0);
  assert.equal(sin.sin_categoria.referencia, 0);

  // Más gasto sin categoría (en la ventana Y en el mes comparado) no le toca a NINGUNA otra categoría
  // ni su gastado ni su promedio ni su parte necesaria: sólo crece su propio renglón.
  const extra = ["2031-02", "2031-05", "2031-07"].map((m) => fila(`${m}-15`, "categoria-que-no-existe", -777_777));
  const con = presupuestoPorCategoria({ porMes: composicionPorMes({ filas: [...base, ...extra], tax }).porMes, tax, hoy: HOY_CAT, nivelPct: 60 });
  assert.equal(con.sin_categoria.gastado, 777_777, "lo sin categoría del mes, entero, en su renglón");
  assert.equal(con.sin_categoria.promedio, Math.round((3 * 777_777) / 6));
  const otras = (d) => [...d.libres, ...d.no_recorta].map(({ categoria, gastado, promedio, parte_necesaria }) => ({ categoria, gastado, promedio, parte_necesaria }))
    .sort((a, b) => (a.categoria < b.categoria ? -1 : 1));
  assert.deepEqual(otras(con), otras(sin), "repartir lo sin categoría entre las demás es inventar a qué categoría pertenece");
  assert.ok(con.sin_categoria.referencia_libre > 0, "su parte libre (1 − q) entra al tope como renglón propio");
});

test("§CATEGORIA-4 · la proporción sin categoría se declara en el mes y en la ventana, y avisa si difieren", () => {
  const base = filasSinteticas({ semilla: 5 }).filter((f) => f.categoria !== "sin-categoria" && f.categoria !== "categoria-que-no-existe");
  const d = presupuestoPorCategoria({ porMes: composicionPorMes({ filas: [...base, fila("2031-07-20", "sin-categoria", -90_000_000)], tax }).porMes, tax, hoy: HOY_CAT, nivelPct: 60 });
  assert.ok(d.sin_categoria.proporcion.ventana < d.sin_categoria.proporcion.mes);
  assert.equal(d.sin_categoria.proporcion.difieren, true);
});

test("§CATEGORIA-5 · el mes comparado se rotula: a medio ingerir se MARCA, el en curso dice si es provisional", () => {
  const filas = filasSinteticas({ semilla: 9 }).filter((f) => !(f.fecha.startsWith("2031-07") && Number(f.fecha.slice(8, 10)) > 3));
  const { porMes } = composicionPorMes({ filas, tax });
  const cerrado = presupuestoPorCategoria({ porMes, tax, hoy: HOY_CAT, nivelPct: 60 });
  assert.deepEqual(cerrado.ventana.a_medio_ingerir, ["2031-07"]);
  assert.equal(cerrado.comparado.mes, "2031-07");
  assert.equal(cerrado.comparado.tipo, "ultimo-cerrado");
  assert.equal(cerrado.comparado.a_medio_ingerir, true, "un mes a medio ingerir no se compara en silencio");

  const vivo = [...filas, { ...fila("2031-08-02", "gasto.restaurantes", -12_345), provisional: true }];
  const enCurso = presupuestoPorCategoria({ porMes: composicionPorMes({ filas: vivo, tax }).porMes, tax, hoy: HOY_CAT, nivelPct: 60 });
  assert.equal(enCurso.comparado.mes, "2031-08");
  assert.equal(enCurso.comparado.tipo, "en-curso");
  assert.equal(enCurso.comparado.provisional, true);
  assert.equal(enCurso.comparado.a_medio_ingerir, false);
  assert.equal(enCurso.libres.find((f) => f.categoria === "gasto.restaurantes").gastado, 12_345);
});

test("§CATEGORIA-6 · las negativas se NOMBRAN, jamás un panel de ceros", () => {
  const { porMes } = composicionPorMes({ filas: filasSinteticas(), tax });
  assert.deepEqual(presupuestoPorCategoria({ porMes, tax, hoy: "2031-01-15", nivelPct: 60 }), { ok: false, motivo: "sin-meses-completos" });
  assert.deepEqual(presupuestoPorCategoria({ porMes, tax, hoy: HOY_CAT, nivelPct: 101 }), { ok: false, motivo: "sin-nivel" });
  assert.deepEqual(presupuestoPorCategoria({ porMes, tax, hoy: HOY_CAT }), { ok: false, motivo: "sin-nivel" });
  assert.deepEqual(presupuestoPorCategoria({ porMes: null, tax, hoy: HOY_CAT, nivelPct: 60 }), { ok: false, motivo: "gasto-no-medido" });
});

test("§CATEGORIA-CLI · `--por-categoria` sin --montos: ids, cubeta y dirección; cero `$` y ningún centinela", () => {
  const dir = mkdtempSync(join(tmpdir(), "presup-cat-"));
  try {
    const db = join(dir, "l.sqlite");
    const l = sembrar(openLedger(db));
    // El CENTINELA: un importe que no puede aparecer en ninguna salida sin --montos.
    const sha = "sha-sint-centinela";
    const e = insertEstado(l, { institucion: "banco-sintetico-2", periodo: "2026-03", archivo: "c.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
    insertTransacciones(l, e, [{ fecha: "2026-03-20", descripcion: "TACOS CENTINELA", monto_centavos: -1_234_567, moneda: "MXN" }], sha);
    l.close();
    const rutas = ["--local", join(dir, "local.json"), "--reclasificaciones", join(dir, "store.json")];
    const CENTINELAS = ["$", "1234567", "12345.67", "12,345", "1,234,567"];

    const j = node(["scripts/presupuesto.mjs", "--db", db, "--hoy", "2026-05-10", "--json", "--por-categoria", ...rutas]);
    assert.equal(j.status, 0, salida(j).slice(0, 400));
    for (const c of CENTINELAS) assert.ok(!salida(j).includes(c), `--json sin --montos dejó salir «${c}»`);
    const pc = JSON.parse(j.stdout).por_categoria;
    assert.deepEqual(pc.map((d) => d.nombre), ["conservador", "moderado", "agresivo"]);
    for (const d of pc) {
      assert.equal(d.ok, true);
      assert.equal(d.tope, null);
      for (const f of [...d.libres, d.sin_categoria, ...d.no_recorta]) {
        assert.match(f.categoria, /^(gasto\.|sin-categoria$)/, "sólo ids de taxonomía");
        assert.ok(["encima", "dentro"].includes(f.direccion));
        for (const k of ["gastado", "referencia", "referencia_libre", "parte_necesaria", "promedio"]) assert.equal(f[k], null, k);
      }
    }
    assert.equal(pc[0].comparado.a_medio_ingerir, true, "el último cerrado (2026-04) viene a medio ingerir");

    const t = node(["scripts/presupuesto.mjs", "--db", db, "--hoy", "2026-05-10", "--por-categoria", ...rutas]);
    assert.equal(t.status, 0);
    for (const c of CENTINELAS) assert.ok(!salida(t).includes(c), `el texto sin --montos dejó salir «${c}»`);
    assert.match(salida(t), /POR CATEGORÍA/);
    assert.match(salida(t), /a medio ingerir/);
    assert.match(salida(t), /sin-categoria/);

    const m = node(["scripts/presupuesto.mjs", "--db", db, "--hoy", "2026-05-10", "--json", "--montos", "--por-categoria", ...rutas]);
    const jm = JSON.parse(m.stdout);
    for (const [i, d] of jm.por_categoria.entries()) assert.equal(d.suma_libre, jm.capacidad[i].tope, "con --montos la identidad se ve");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── D3 = b (PR 8 de SPEC-app-local§suscripciones): la reducción por categoría en el armado ──

// Tres meses completos IGUALES con una categoría de cada cubeta: necesario (despensa), discrecional
// (restaurantes), mixto (transporte) y deuda (comisiones). Con las bajas, el abono sube lo que dice
// el FACTOR de la cubeta de cada una — ni un centavo más.
const FILAS_BAJAS = ["2026-02", "2026-03", "2026-04"].flatMap((mes) => [
  fila(`${mes}-05`, "gasto.despensa", -30_000),
  fila(`${mes}-07`, "gasto.restaurantes", -12_000),
  fila(`${mes}-08`, "gasto.transporte", -9_000),
  fila(`${mes}-09`, "gasto.comisiones", -6_000),
]);
const INGRESO_COMPLETO = {
  ingresos: [{ etiqueta: "Dos", modalidad: "observado", neto_centavos: 5_000_000 }],
  participantes: [{ id: 2, nombre: "Dos" }],
};
const armar = (bajas) => construirPresupuesto({ filas: FILAS_BAJAS, tax, hoy: HOY, ...INGRESO_COMPLETO, ...(bajas ? { bajas } : {}) });
// abono = ingreso − necesario − programado − tope; sin préstamos ni apartados:
// necesarioTotal = 30 000 + 9 000·50 % + 6 000 = 40 500 · libreActual = 12 000 + 4 500 = 16 500.
const abonos = (m) => m.capacidad.map((c) => c.abono);

test("§BAJAS-1 · sin bajas el modelo es IDÉNTICO byte a byte (la clave ausente y la vacía, lo mismo)", () => {
  const sin = armar();
  const vacias = armar({});
  assert.equal(JSON.stringify(sin), JSON.stringify(vacias));
  assert.deepEqual(sin.bajas, []);
  assert.deepEqual(abonos(sin), [5_000_000 - 40_500 - 16_500, 5_000_000 - 40_500 - 9_900, 5_000_000 - 40_500 - 4_950]);
});

test("§BAJAS-2 · con una confirmada el abono sube lo que dice el factor de su cubeta, ni un centavo más", () => {
  const base = abonos(armar());
  const X = 3_000;
  // mixto (pct 50): factor = 0.5 + 0.5·nivel ⇒ 3 000 · (1.00, 0.80, 0.65).
  assert.deepEqual(abonos(armar({ "gasto.transporte": X })).map((a, i) => a - base[i]), [3_000, 2_400, 1_950]);
  // discrecional: factor = nivel ⇒ 3 000 · (1.00, 0.60, 0.30).
  assert.deepEqual(abonos(armar({ "gasto.restaurantes": X })).map((a, i) => a - base[i]), [3_000, 1_800, 900]);
  // necesario y deuda: factor 1 en los tres niveles.
  assert.deepEqual(abonos(armar({ "gasto.despensa": X })).map((a, i) => a - base[i]), [3_000, 3_000, 3_000]);
  assert.deepEqual(abonos(armar({ "gasto.comisiones": 2_000 })).map((a, i) => a - base[i]), [2_000, 2_000, 2_000]);
  // El TOPE baja sólo por la parte libre de la cubeta (mixto: X·(1−0.5)·nivel; discrecional: X·nivel).
  const topes = (m) => m.capacidad.map((c) => c.tope);
  const t0 = topes(armar());
  assert.deepEqual(topes(armar({ "gasto.transporte": X })).map((t, i) => t0[i] - t), [1_500, 900, 450]);
  assert.deepEqual(topes(armar({ "gasto.despensa": X })), t0, "lo necesario no mueve el tope");
});

test("§BAJAS-3 · la baja no inventa gasto que no hubo: un mes con menos queda en cero", () => {
  // Transporte gastó 9 000 al mes; una baja de 20 000 se recorta a lo gastado en CADA mes.
  const m = armar({ "gasto.transporte": 20_000 });
  assert.equal(m.GASTO.mixto, 0, "el promedio baja lo gastado (9 000), no lo pedido (20 000)");
  const base = armar();
  assert.deepEqual(abonos(m).map((a, i) => a - abonos(base)[i]), [9_000, 7_200, 5_850], "factor sobre 9 000, jamás sobre 20 000");
  assert.equal(m.porMes["2026-02"].porCategoria["gasto.transporte"], 0);
  assert.equal(m.porMes["2026-02"].mixto, 0);
  assert.equal(m.bajas[0].menos_al_mes_centavos, 9_000);
});

test("§BAJAS-4 · el porMes devuelto es el del PLAN (ajustado) y la composición original no se muta", () => {
  const m = armar({ "gasto.transporte": 3_000 });
  assert.equal(m.porMes["2026-02"].porCategoria["gasto.transporte"], 6_000);
  assert.equal(m.porMes["2026-02"].mixto, 6_000);
  assert.deepEqual(m.bajas, [{ categoria: "gasto.transporte", cubeta: "mixto", centavos: 3_000, menos_al_mes_centavos: 3_000 }]);
  const cruda = composicionPorMes({ filas: FILAS_BAJAS, tax }).porMes;
  assert.equal(cruda["2026-02"].porCategoria["gasto.transporte"], 9_000, "la composición cruda queda intacta");
});
