// Tests del seguimiento intra-mes con la actividad PROVISIONAL (PR-5 del plan de salida de deudas).
// Todo SINTÉTICO: el CSV se arma acá con la cabecera del export de actividad, la cuenta es un
// marcador `-00001` y los ledgers viven en `mkdtemp`. Correr:
//   node --test scripts/lib/actividad-provisional.test.mjs
//
// Lo que fija:
//   §AP-1  la adaptación reusa `tarjeta-actividad`, filtra la ventana y es fail-closed por cuenta.
//   §AP-2  una fila provisional JAMÁS llega a `transaccion` ni al cuadre (tabla aparte, lectura aparte).
//   §AP-3  al ingerir el estado, lo que el estado CUBRE se descarta (trigger) y no resucita.
//   §AP-4  el rango diario de HOY se calcula con lo provisional y se MARCA provisional.
//   §AP-5  el CLI y `ops/presupuesto.sh` (vía `presupuesto.mjs`): conteos sin montos; montos con --montos.
//   §AP-6  la pestaña «Planear» y la figura de la app lo dibujan rotulado PROVISIONAL.
//   §AP-7  CORTE A MEDIO MES: lo posterior al corte sigue contando, sin doble conteo con el estado.
//   §AP-8  VARIAS TARJETAS: cada fila va a SU carpeta; el estado de una no descarta lo de otra; sin
//          con qué atar una fila (mapa o columna), la foto se NIEGA.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  openLedger, migrate, insertEstado, insertTransacciones, upsertAsercion,
  reemplazarActividadProvisional, leerActividadProvisional, cortesProvisionales,
} from "./ledger.mjs";
import { prepararActividadProvisional, combinarLedgerConActividad, ventanaProvisional } from "./actividad-provisional.mjs";
import { composicionPorMes, seguimientoDelMes } from "./presupuesto-modelo.mjs";
import { svgPresupuestoDiario } from "./graficas.mjs";
import { leerCasado, actividadDelCasado } from './casado-gastos-disco.mjs';
import { archivosDeLaFamilia } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));

const CABECERA = "Fecha,Fecha de Compra,Descripción,Titular de la Tarjeta,Cuenta,Importe,Monto en moneda extranjera,Tipo de Cambio,Información Adicional,Aparece en su Estado de Cuenta como,Dirección,Población/Provincia,Código postal,País,Referencia";
const renglon = (fecha, desc, importe, cuenta = "-00001") =>
  `${fecha},${fecha},${desc},NOMBRE DEMO A,${cuenta},${importe},,,,${desc},S/N,CIUDAD DEMO,00000,MEXICO,'AA0'`;
const CSV_JULIO = [
  CABECERA,
  renglon("28 Jun 2026", "TACOS SINTA", "70.00"),   // otro periodo: se filtra
  renglon("03 Jul 2026", "TACOS SINTA", "120.00"),
  renglon("05 Jul 2026", "SUPER SINTA", "300.00"),
  renglon("17 Jul 2026", "TACOS SINTA", "80.00"),
  renglon("18 Jul 2026", "PAGO RECIBIDO GRACIAS", "-500.00"),
].join("\n");
const ALLOW = ["-00001"];
const UNA = { hoy: "2026-07-20", allowlist: ALLOW, institucion: "banco-sint" };

test("§AP-1 · la adaptación filtra la ventana, reusa el signo del adaptador y es fail-closed por cuenta", () => {
  const r = prepararActividadProvisional(CSV_JULIO, UNA);
  assert.equal(r.ok, true);
  assert.equal(r.filas.length, 4, "sin corte ingerido la ventana es el mes en curso: junio no entra");
  assert.ok(r.filas.every((f) => f.fecha.startsWith("2026-07-") && f.institucion === "banco-sint"));
  assert.ok(r.filas.find((f) => f.descripcion === "TACOS SINTA").monto_centavos < 0, "compra ⇒ cargo negativo");
  assert.ok(r.filas.every((f) => !("cuenta" in f)), "la columna Cuenta se descarta");
  assert.deepEqual(r.meta.por_institucion, [{ institucion: "banco-sint", filas: 4, via: "mes-en-curso" }]);

  const ajena = prepararActividadProvisional(`${CSV_JULIO}\n${renglon("06 Jul 2026", "TACOS SINTA", "1.00", "-00002")}`, UNA);
  assert.equal(ajena.ok, false);
  assert.equal(ajena.motivo, "cuentas-desconocidas");
  assert.equal(prepararActividadProvisional(CSV_JULIO, { ...UNA, hoy: "2026-09-02" }).motivo, "ventana-sin-filas");
  assert.equal(prepararActividadProvisional(CSV_JULIO, { ...UNA, hoy: "julio" }).motivo, "hoy-invalido");
  // hasta HOY: lo fechado después de hoy no entra
  assert.equal(prepararActividadProvisional(CSV_JULIO, { ...UNA, hoy: "2026-07-10" }).filas.length, 2);
  // con un corte ingerido la ventana arranca al día siguiente, aunque sea del mes anterior
  const c = prepararActividadProvisional(CSV_JULIO, { ...UNA, cortes: { "banco-sint": "2026-06-20" } });
  assert.equal(c.filas.length, 5, "la fila del 28 de junio es posterior al corte: entra");
  assert.equal(c.meta.por_institucion[0].via, "corte");
  assert.deepEqual(ventanaProvisional({ hoy: "2026-07-20" }), { despues_de: "2026-07-00", hasta: "2026-07-20", via: "mes-en-curso" });
});

/** Ledger sintético: dos meses COMPLETOS ingeridos (mayo, junio) del mismo banco. */
function sembrar(db) {
  migrate(db, MIGRATIONS);
  const m = (fecha, descripcion, monto) => ({ fecha, descripcion, monto_centavos: monto, moneda: "MXN" });
  for (const mes of ["05", "06"]) {
    const sha = `${mes}`.repeat(32);
    const e = insertEstado(db, { institucion: "banco-sint", periodo: `2026-${mes}`, archivo: `${mes}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-07-01T00:00:00Z" });
    insertTransacciones(db, e, [
      m(`2026-${mes}-05`, "SUPER SINTA", -30_000),
      m(`2026-${mes}-06`, "TACOS SINTA", -12_000),
      m(`2026-${mes}-07`, "UBER SINTA", -9_000),
      m(`2026-${mes}-08`, "COMISION SINTA", -6_000),
    ], sha);
    upsertAsercion(db, { institucion: "banco-sint", periodo: `2026-${mes}`, convencion: "activo", saldo_anterior_centavos: 0, saldo_cierre_centavos: 0, origen_sha256: sha, fuente: "estado-de-cuenta", creada_en: "2026-07-01T00:00:00Z" });
  }
  return db;
}

const metaJulio = { institucion: "banco-sint", archivo: "actividad.csv", origen_sha256: "a".repeat(64), ingerido_en: "2026-07-20T00:00:00Z" };

test("§AP-2 · una fila provisional JAMÁS llega a `transaccion` ni a la lectura del ledger contable", () => {
  const db = sembrar(openLedger(":memory:"));
  const antes = db.prepare("SELECT COUNT(*) c FROM transaccion").get().c;
  const filas = prepararActividadProvisional(CSV_JULIO, UNA).filas;
  const r = reemplazarActividadProvisional(db, metaJulio, filas);
  assert.equal(r.ok, true);
  assert.equal(r.reemplazadas, 0);
  assert.equal(r.insertadas, 4);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM transaccion").get().c, antes, "transaccion no cambia");
  assert.equal(db.prepare("SELECT COUNT(*) c FROM transaccion WHERE fecha LIKE '2026-07-%'").get().c, 0);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM estado_cuenta WHERE periodo = '2026-07'").get().c, 0, "no nace un estado");
  assert.equal(db.prepare("SELECT COUNT(*) c FROM asercion_saldo WHERE periodo = '2026-07'").get().c, 0, "no nace una aserción");
  // la lectura provisional va marcada y con ids que no chocan con un id real
  const a = leerActividadProvisional(db, { periodo: "2026-07" });
  assert.equal(a.n, 4);
  assert.ok(a.movimientos.every((x) => x.provisional === true && String(x.id).startsWith("p:")));
  // re-cargar REEMPLAZA la foto (no la duplica)
  const otra = reemplazarActividadProvisional(db, metaJulio, filas.slice(0, 2));
  assert.equal(otra.reemplazadas, 4);
  assert.equal(otra.insertadas, 2);
  db.close();
});

test("§AP-2b · el carril del CUADRE no conoce la fuente provisional (por sintaxis)", () => {
  const prohibidos = ["actividad-provisional", "leerActividadProvisional", "actividad_provisional"];
  const familia = ["scripts/lib/pdf-estado.mjs", ...readdirSync(join(ROOT, "scripts/lib/pdf-estado")).map((f) => `scripts/lib/pdf-estado/${f}`)];
  const fuentes = [...archivosDeLaFamilia(), ...[...familia, "scripts/lib/aserciones.mjs", "scripts/lib/doble-lectura.mjs", "scripts/exportar-beancount.mjs"]
    .map((ruta) => [ruta, readFileSync(join(ROOT, ruta), "utf8")])];
  for (const [ruta, src] of fuentes) {
    for (const p of prohibidos) assert.ok(!src.includes(p), `${ruta} no debe mencionar ${p}`);
  }
  const lib = readFileSync(join(ROOT, "scripts/lib/actividad-provisional.mjs"), "utf8");
  assert.ok(!/insertTransacciones|INSERT INTO transaccion/.test(lib), "la ingesta provisional no escribe transaccion");
  const cli = readFileSync(join(ROOT, "scripts/actividad-provisional.mjs"), "utf8");
  assert.ok(!/insertTransacciones|insertEstado|INSERT INTO transaccion/.test(cli));
});

test("§AP-3 · I9 conserva la foto y su evidencia al ingerir un estado: no descarta por fecha", () => {
  const db = sembrar(openLedger(":memory:"));
  const filas = prepararActividadProvisional(CSV_JULIO, UNA).filas.map(({ institucion, ...f }) => f);
  reemplazarActividadProvisional(db, metaJulio, filas);
  reemplazarActividadProvisional(db, { ...metaJulio, institucion: "otro-banco" }, filas);
  // el estado de julio cubre hasta su último movimiento (el 18): toda la foto de julio
  const e = insertEstado(db, { institucion: "banco-sint", periodo: "2026-07", archivo: "07.pdf", origen_sha256: "b".repeat(64), formato: "pdf", ingerido_en: "2026-08-03T00:00:00Z" });
  insertTransacciones(db, e, [
    { fecha: "2026-07-03", descripcion: "TACOS SINTA", monto_centavos: -12_000, moneda: "MXN" },
    { fecha: "2026-07-18", descripcion: "PAGO RECIBIDO GRACIAS", monto_centavos: 50_000, moneda: "MXN" },
  ], "b".repeat(64));
  const quedan = db.prepare("SELECT institucion, COUNT(*) c FROM actividad_provisional GROUP BY institucion").all();
  assert.deepEqual(quedan.map((x) => ({ ...x })), [{ institucion: "banco-sint", c: 4 }, { institucion: "otro-banco", c: 4 }]);
  // Repetir conserva todas las observaciones; el juez decide cuáles se suman.
  const tarde = reemplazarActividadProvisional(db, metaJulio, filas);
  assert.equal(tarde.ok, true);
  assert.equal(tarde.insertadas, 4);
  assert.equal(tarde.cubiertas, 0);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM actividad_observada").get().c, 8);
  db.close();
});

test("§AP-3b · un ledger SIN la migración se lee como foto vacía (no falla una superficie de lectura)", () => {
  const db = openLedger(":memory:");
  db.exec("CREATE TABLE transaccion (id INTEGER)");
  assert.deepEqual(leerActividadProvisional(db), { texto: [], movimientos: [], base: [], n: 0 });
  assert.throws(() => reemplazarActividadProvisional(db, metaJulio, []), /actividad-provisional-sin-migracion/);
  db.close();
});

/** Filas compuestas a mano con la forma de `componer` (categoría ya asignada). */
const fila = (fecha, categoria, monto, provisional = false) => ({ fecha, categoria, monto_centavos: monto, provisional });

test("§AP-4 · el rango de HOY se calcula con lo provisional y se marca provisional", () => {
  const cat = tax.categorias.find((c) => c.necesidad === "discrecional" && c.lado === "cargo")?.id;
  assert.ok(cat, "la taxonomía declara al menos una categoría discrecional");
  const historia = ["2026-05", "2026-06"].flatMap((mes) =>
    Array.from({ length: 4 }, (_, i) => fila(`${mes}-0${i + 1}`, cat, -10_000)));
  const conProv = [...historia, fila("2026-07-03", cat, -6_000, true), fila("2026-07-17", cat, -2_000, true)];
  const { porMes } = composicionPorMes({ filas: conProv, tax });
  const s = seguimientoDelMes({ porMes, hoy: "2026-07-20" });
  assert.equal(s.provisional, true);
  assert.equal(s.n_provisional, 2);
  assert.equal(s.quincena, 2);
  assert.equal(s.gastadoMes, 8_000);
  assert.equal(s.gastadoQuincena, 2_000, "sólo lo del 16 en adelante cuenta en la 2ª quincena");
  assert.equal(s.diasRestantes, 12, "del 20 al 31, hoy incluido");
  assert.ok(s.rangos.length > 0 && s.rangos.every((r) => r.minimo <= r.maximo));

  // sin lo provisional: el mes en curso no tiene filas ⇒ no hay seguimiento (no un cero)
  const sinProv = composicionPorMes({ filas: historia, tax }).porMes;
  assert.equal(seguimientoDelMes({ porMes: sinProv, hoy: "2026-07-20" }), null);

  // con filas del ledger (no provisionales) el mismo cálculo dice que NO es provisional
  const medido = composicionPorMes({ filas: [...historia, fila("2026-07-03", cat, -6_000)], tax }).porMes;
  assert.equal(seguimientoDelMes({ porMes: medido, hoy: "2026-07-20" }).provisional, false);

  // y lo gastado BAJA el rango de hoy
  const r0 = seguimientoDelMes({ porMes: composicionPorMes({ filas: [...historia, fila("2026-07-02", cat, -1, true)], tax }).porMes, hoy: "2026-07-20" });
  assert.ok(s.rangos[0].maximo < r0.rangos[0].maximo);
});

test("§AP-4b · combinar sólo agrega en memoria; sin actividad devuelve el ledger tal cual", () => {
  const ledger = { texto: [{ id: 1 }], movimientos: [{ id: 1 }], base: [{ id: 1 }], convenciones: { x: 1 } };
  assert.equal(combinarLedgerConActividad(ledger, { n: 0 }), ledger);
  const c = combinarLedgerConActividad(ledger, { n: 1, texto: [{ id: "p:1" }], movimientos: [{ id: "p:1" }], base: [{ id: "p:1" }] });
  assert.deepEqual(c.texto.map((x) => x.id), [1, "p:1"]);
  assert.equal(ledger.texto.length, 1, "el ledger leído no se muta");
});

test("§AP-4c · la gráfica corta el acumulado en HOY (no pinta días futuros)", () => {
  const svg = svgPresupuestoDiario({ porDia: { 3: 100, 17: 50 }, dias: 31, hastaDia: 20, tope: 1_000, titulo: "t", montos: true });
  const pts = /<polyline[^>]*points="([^"]+)"/.exec(svg)[1].trim().split(/\s+/);
  assert.equal(pts.length, 20);
});

// ── CLI: ledger y store en mkdtemp, nunca los reales ─────────────────────────────────────────

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const salida = (r) => `${r.stdout}${r.stderr}`;

test("§AP-5 · el CLI guarda la foto con conteos leak-safe; presupuesto marca PROVISIONAL y calla montos sin --montos", () => {
  const dir = mkdtempSync(join(tmpdir(), "actprov-"));
  try {
    const db = join(dir, "l.sqlite");
    sembrar(openLedger(db)).close();
    const csv = join(dir, "actividad.csv");
    const allow = join(dir, "cuentas.json");
    writeFileSync(csv, CSV_JULIO);
    writeFileSync(allow, JSON.stringify(ALLOW));

    const mal = node(["scripts/actividad-provisional.mjs", "--file", csv, "--institucion", "banco-sint", "--periodo", "2026-07", "--hoy", "2026-07-20", "--db", db, "--allowlist", allow]);
    assert.equal(mal.status, 2, "--periodo ya no existe: la ventana sale del corte");
    const ajena = node(["scripts/actividad-provisional.mjs", "--file", csv, "--institucion", "banco-mal-tecleado", "--hoy", "2026-07-20", "--db", db, "--allowlist", allow]);
    assert.equal(ajena.status, 1);
    assert.match(salida(ajena), /institucion-desconocida/, "una carpeta sin corte ni estado que la descarte se niega");

    const r = node(["scripts/actividad-provisional.mjs", "--file", csv, "--institucion", "banco-sint", "--hoy", "2026-07-20", "--db", db, "--allowlist", allow]);
    assert.equal(r.status, 0, salida(r));
    // el libro sintético corta el 8 de junio: el 28 de junio es posterior al corte y TAMBIÉN cuenta
    assert.match(r.stdout, /GUARDADA — filas=5 reemplazadas=0 cubiertas_por_corte=0/);
    assert.match(r.stdout, /banco-sint: filas=5 desde=las observaciones del export \(casado individual\)/);
    for (const centinela of ["TACOS", "SUPER", "PAGO", "-00001", "120", "300", "$"]) {
      assert.ok(!salida(r).includes(centinela), `la salida no lleva ${centinela}`);
    }
    const l = openLedger(db);
    assert.equal(l.prepare("SELECT COUNT(*) c FROM transaccion WHERE fecha LIKE '2026-07-%'").get().c, 0);
    l.close();

    const base = ["scripts/presupuesto.mjs", "--db", db, "--hoy", "2026-07-20", "--local", join(dir, "local.json"), "--reclasificaciones", join(dir, "store.json")];
    const sin = node([...base, "--json"]);
    assert.equal(sin.status, 0, salida(sin));
    assert.ok(!salida(sin).includes("$"));
    const j = JSON.parse(sin.stdout);
    assert.equal(j.seguimiento.provisional, true);
    assert.equal(j.seguimiento.n_provisional, 4);
    assert.equal(j.seguimiento.gastado_mes, null, "sin --montos el acumulado va en null");
    assert.ok(j.seguimiento.niveles.every((n) => n.minimo_hoy === null && n.maximo_hoy === null));

    const con = JSON.parse(node([...base, "--json", "--montos"]).stdout);
    assert.equal(typeof con.seguimiento.gastado_mes, "number");
    assert.ok(con.seguimiento.niveles.every((n) => typeof n.minimo_hoy === "number"));

    const texto = node(base);
    assert.equal(texto.status, 0);
    assert.match(texto.stdout, /HOY · quincena 2 .*PROVISIONAL · 4 fila\(s\)/);
    assert.ok(!salida(texto).includes("$"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§AP-5b · ops/actividad.sh pasa por el CLI con las rutas inyectadas y nunca toca el ledger real", () => {
  const src = readFileSync(join(ROOT, "ops/actividad.sh"), "utf8");
  assert.match(src, /exec node scripts\/actividad-provisional\.mjs/);
  assert.ok(!/sqlite3|DELETE|INSERT/.test(src), "el atajo no escribe por su cuenta");
  const dir = mkdtempSync(join(tmpdir(), "actprov-"));
  try {
    const db = join(dir, "l.sqlite");
    sembrar(openLedger(db)).close();
    const csv = join(dir, "actividad.csv");
    const allow = join(dir, "cuentas.json");
    writeFileSync(csv, CSV_JULIO);
    writeFileSync(allow, JSON.stringify(ALLOW));
    const r = spawnSync("bash", ["ops/actividad.sh", csv], {
      cwd: ROOT, encoding: "utf8",
      env: { ...process.env, FC_HOY: "2026-07-20", FC_DB: db, FC_INSTITUCION: "banco-sint", FC_ALLOWLIST: allow },
    });
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /filas=5/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── §AP-6 · la pestaña «Planear» (puerta de pagos) ──────────────────────────────────────────

test("§AP-6 · «Planear» dibuja HOY rotulado PROVISIONAL; sin montos, el acumulado y el rango no salen", async () => {
  const { construirModeloPagos } = await import("./pagos-modelo.mjs");
  const { validarModeloPagos } = await import("./pagos-contrato.mjs");
  const { renderPagos } = await import("./pagos-pantalla.mjs");
  const { pesos } = await import("./pesos.mjs");
  const ins = JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
  const MES = (extra = {}) => ({ n: 80, necesario: 1_500_000, discrecional: 500_000, mixto: 200_000, deuda: 0, "sin-categoria": 200_000, unico: 0, mecanica: 0, vivienda: 0, ingreso_visto: 0, porDia: {}, porDiaCubeta: {}, n_provisional: 0, ...extra });
  ins.presupuesto = {
    gasto_por_mes: {
      "2026-08": MES(), "2026-09": MES(),
      "2026-10": MES({ n: 3, n_provisional: 3, discrecional: 13_579, porDiaCubeta: { 2: { discrecional: 13_579, mixto: 0, "sin-categoria": 0 } } }),
    },
    ingresos: [{ etiqueta: "Uno", modalidad: "observado", neto_centavos: 4_000_000 }], participantes: [{ nombre: "Uno" }],
  };
  const m = construirModeloPagos(ins, { hoy: ins._hoy });
  const v = validarModeloPagos(m);
  assert.equal(v.ok, true, JSON.stringify(v.errores));
  const s = m.plan.presupuesto.seguimiento;
  assert.equal(s.provisional, true);
  assert.equal(s.n_provisional, 3);
  assert.equal(s.gastado_mes.centavos, 13_579);

  const con = renderPagos(m, { montos: true });
  assert.match(con, /HOY · quincena 1/);
  assert.match(con, /<strong>PROVISIONAL<\/strong> \(3 filas del export/);
  assert.match(con, /Gasto libre acumulado de octubre 2026 · PROVISIONAL/, "la gráfica del mes se rotula provisional");
  assert.ok(con.includes(pesos(13_579)), "con montos el acumulado se ve");

  const sin = renderPagos(m, { montos: false });
  assert.match(sin, /PROVISIONAL/);
  assert.ok(!sin.includes(pesos(13_579)), "sin montos el acumulado NO sale");
});

// ── §AP-7 · corte a MEDIO MES (amex): lo posterior al corte sigue contando, sin doble conteo ──

const CSV_AMEX = [
  CABECERA,
  renglon("03 Jul 2026", "TACOS SINTA", "120.00"),
  renglon("05 Jul 2026", "SUPER SINTA", "300.00"),
  renglon("12 Jul 2026", "UBER SINTA", "90.00"),
  renglon("17 Jul 2026", "TACOS SINTA", "80.00"),   // posterior al corte: provisional
  renglon("19 Jul 2026", "SUPER SINTA", "45.00"),   // posterior al corte: provisional
].join("\n");
/** El estado de amex de julio corta el 12: trae los tres movimientos hasta ese día. */
function ingerirEstadoAmexJulio(db) {
  const sha = "c".repeat(64);
  const e = insertEstado(db, { institucion: "amex", periodo: "2026-07", archivo: "amex-07.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-07-14T00:00:00Z" });
  insertTransacciones(db, e, [
    { fecha: "2026-07-03", descripcion: "TACOS SINTA", monto_centavos: -12_000, moneda: "MXN" },
    { fecha: "2026-07-05", descripcion: "SUPER SINTA", monto_centavos: -30_000, moneda: "MXN" },
    { fecha: "2026-07-12", descripcion: "UBER SINTA", monto_centavos: -9_000, moneda: "MXN" },
  ], sha);
}
const julioDe = async (db) => {
  const { componerLedger } = await import("./presupuesto-disco.mjs");
  const { localVacio } = await import("./categorizacion-local.mjs");
  const { filas } = componerLedger(db, { tax, local: localVacio(), store: null, hoy: "2026-07-20" });
  const delMes = filas.filter((f) => String(f.fecha).startsWith("2026-07-"));
  return {
    n: delMes.length,
    provisionales: delMes.filter((f) => f.provisional === true).length,
    gasto: delMes.reduce((a, f) => a + (f.monto_centavos < 0 ? -f.monto_centavos : 0), 0),
    porMes: composicionPorMes({ filas, tax }).porMes["2026-07"],
  };
};
const AMEX = { hoy: "2026-07-20", allowlist: ALLOW, institucion: "amex" };
const GASTO_JULIO = 12_000 + 30_000 + 9_000 + 8_000 + 4_500;

test("§AP-7a · I9 export ANTES del estado: conserva evidencia y suma una sola vez por casado", async () => {
  const db = sembrar(openLedger(":memory:"));
  const r = reemplazarActividadProvisional(db, metaJulio, prepararActividadProvisional(CSV_AMEX, AMEX).filas);
  assert.equal(r.insertadas, 5);
  ingerirEstadoAmexJulio(db);
  const quedan = db.prepare("SELECT fecha FROM actividad_provisional WHERE institucion = 'amex' ORDER BY fecha").all().map((x) => x.fecha);
  assert.deepEqual(quedan, ["2026-07-03", "2026-07-05", "2026-07-12", "2026-07-17", "2026-07-19"], "I9 conserva también las filas confirmadas");
  const j = await julioDe(db);
  assert.equal(j.n, 5, "3 del estado + 2 provisionales: ni uno de más");
  assert.equal(j.provisionales, 2);
  assert.equal(j.gasto, GASTO_JULIO, "el acumulado del mes = lo del estado + lo provisional posterior al corte");
  assert.equal(seguimientoDelMes({ porMes: { "2026-07": j.porMes }, hoy: "2026-07-20" }).n_provisional, 2);
  db.close();
});

test("§AP-7b · export DESPUÉS del estado: se acepta, entra sólo lo posterior al corte y el total es el mismo", async () => {
  const db = sembrar(openLedger(":memory:"));
  ingerirEstadoAmexJulio(db);
  assert.equal(cortesProvisionales(db).amex, "2026-07-12", "el corte que el libro conoce es el último movimiento del estado");
  const p = prepararActividadProvisional(CSV_AMEX, { ...AMEX, cortes: cortesProvisionales(db) });
  assert.equal(p.ok, true);
  assert.equal(p.filas.length, 2);
  assert.equal(p.meta.cubiertas_por_corte, 3);
  // I9 conserva las cinco filas, y el casado impide sumar las confirmadas.
  const r = reemplazarActividadProvisional(db, metaJulio, prepararActividadProvisional(CSV_AMEX, AMEX).filas);
  assert.equal(r.insertadas, 5);
  assert.equal(r.cubiertas, 0);
  const j = await julioDe(db);
  assert.equal(j.n, 5);
  assert.equal(j.gasto, GASTO_JULIO, "mismo acumulado que cargando en el otro orden");
  db.close();
});

test("§AP-7c · el CLI con el estado a medio mes ya ingerido GUARDA lo posterior (antes decía estado-ya-ingerido)", () => {
  const dir = mkdtempSync(join(tmpdir(), "actprov-"));
  try {
    const db = join(dir, "l.sqlite");
    const l = sembrar(openLedger(db));
    ingerirEstadoAmexJulio(l);
    l.close();
    const csv = join(dir, "actividad.csv");
    const allow = join(dir, "cuentas.json");
    writeFileSync(csv, CSV_AMEX);
    writeFileSync(allow, JSON.stringify(ALLOW));
    const r = node(["scripts/actividad-provisional.mjs", "--file", csv, "--institucion", "amex", "--hoy", "2026-07-20", "--db", db, "--allowlist", allow]);
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /GUARDADA — filas=5 reemplazadas=0 cubiertas_por_corte=0/);
    assert.ok(!salida(r).includes("2026-07-12") && !salida(r).includes("-00001"), "ni la fecha del corte ni la cuenta salen");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── §AP-8 · un export con DOS tarjetas: cada fila a SU carpeta ──────────────────────────────

const CSV_DOS = [
  CABECERA,
  renglon("14 Jul 2026", "TACOS SINTA", "120.00", "-00001"),
  renglon("15 Jul 2026", "SUPER SINTA", "300.00", "-00002"),
  renglon("17 Jul 2026", "UBER SINTA", "80.00", "-00001"),
  renglon("18 Jul 2026", "TACOS SINTA", "45.00", "-00002"),
].join("\n");
const MAPA = { "-00001": "amex", "-00002": "amex/Amex2" };
const DOS = { hoy: "2026-07-20", allowlist: Object.keys(MAPA), institucionDe: MAPA };

test("§AP-8a · se separa por tarjeta y el estado de una NO descarta lo de la otra", () => {
  const db = sembrar(openLedger(":memory:"));
  const p = prepararActividadProvisional(CSV_DOS, DOS);
  assert.equal(p.ok, true);
  assert.deepEqual(p.meta.por_institucion.map((x) => [x.institucion, x.filas]), [["amex", 2], ["amex/Amex2", 2]]);
  assert.ok(p.filas.every((f) => !("cuenta" in f)), "la cuenta no viaja: sólo ató la fila");
  reemplazarActividadProvisional(db, metaJulio, p.filas);
  const porInst = () => db.prepare("SELECT institucion, COUNT(*) c FROM actividad_provisional GROUP BY institucion ORDER BY institucion").all().map((x) => [x.institucion, x.c]);
  assert.deepEqual(porInst(), [["amex", 2], ["amex/Amex2", 2]]);
  // el estado de amex corta el 17: descarta SUS dos filas; las de Amex2 (15 y 18) siguen
  const sha = "d".repeat(64);
  const e = insertEstado(db, { institucion: "amex", periodo: "2026-07", archivo: "amex-07.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-07-19T00:00:00Z" });
  insertTransacciones(db, e, [
    { fecha: "2026-07-14", descripcion: "TACOS SINTA", monto_centavos: -12_000, moneda: "MXN" },
    { fecha: "2026-07-17", descripcion: "UBER SINTA", monto_centavos: -8_000, moneda: "MXN" },
  ], sha);
  assert.deepEqual(porInst(), [["amex", 2], ["amex/Amex2", 2]], "I9 no borra la evidencia de ninguna cuenta");
  const seguimiento = actividadDelCasado(leerCasado(db));
  assert.equal(seguimiento.n, 2);
  assert.ok(seguimiento.movimientos.every((m) => m.institucion === 'amex/Amex2'), 'sólo la compra de SU cuenta confirma');
  db.close();
});

test("§AP-8b · sin con qué atar cada fila a su tarjeta, la foto se NIEGA (no se adivina)", () => {
  // allowlist de DOS tarjetas sin mapa: no se sabe a qué carpeta va cada una
  const sinMapa = prepararActividadProvisional(CSV_DOS, { hoy: "2026-07-20", allowlist: Object.keys(MAPA), institucion: "amex" });
  // (y sin evidencia en el libro con qué DERIVARLO): las dos quedan sin atar
  assert.equal(sinMapa.ok, false);
  assert.equal(sinMapa.motivo, "cuentas-sin-atar");
  assert.equal(sinMapa.cuentas_sin_atar, 2);
  assert.equal(sinMapa.sin_evidencia, 2);
  // aunque el export traiga UNA sola de ellas: la allowlist conoce dos y --institucion no dice cuál es cuál
  assert.equal(prepararActividadProvisional(CSV_JULIO, { hoy: "2026-07-20", allowlist: Object.keys(MAPA), institucion: "amex" }).motivo, "cuentas-sin-atar");
  // una fila sin su tarjeta, con dos posibles
  const vacia = prepararActividadProvisional(`${CSV_DOS}\n${renglon("16 Jul 2026", "TACOS SINTA", "1.00", "")}`, DOS);
  assert.equal(vacia.motivo, "fila-sin-tarjeta");
  assert.equal(vacia.filas_sin_tarjeta, 1);
  // con UNA tarjeta posible, la fila sin cuenta es de esa
  const una = prepararActividadProvisional(`${CSV_JULIO}\n${renglon("16 Jul 2026", "TACOS SINTA", "1.00", "")}`, UNA);
  assert.equal(una.ok, true);
  assert.equal(una.filas.length, 5);
  // un export SIN la columna Cuenta no se puede atar ni validar
  const sinColumna = CSV_DOS.split("\n").map((l) => l.split(",").filter((_, i) => i !== 4).join(",")).join("\n");
  assert.equal(prepararActividadProvisional(sinColumna, DOS).motivo, "csv-sin-fecha-o-cuenta");
  // una cuenta que el mapa no nombra y que nada en el libro ata, no se ata
  assert.equal(prepararActividadProvisional(CSV_DOS, { ...DOS, institucionDe: { "-00001": "amex" } }).motivo, "cuentas-sin-atar");
});

test("§AP-8c · el CLI con la allowlist-mapa guarda por carpeta; sin mapa se niega; la cuenta nunca sale", () => {
  const dir = mkdtempSync(join(tmpdir(), "actprov-"));
  try {
    const db = join(dir, "l.sqlite");
    const l = sembrar(openLedger(db));
    l.exec("INSERT INTO tarjeta (etiqueta, institucion) VALUES ('Uno', 'amex'), ('Dos', 'amex/Amex2')");
    l.close();
    const csv = join(dir, "actividad.csv");
    writeFileSync(csv, CSV_DOS);
    const lista = join(dir, "lista.json");
    writeFileSync(lista, JSON.stringify(Object.keys(MAPA)));
    const mapa = join(dir, "mapa.json");
    writeFileSync(mapa, JSON.stringify({ cuentas: MAPA }));
    const base = ["scripts/actividad-provisional.mjs", "--file", csv, "--institucion", "amex", "--hoy", "2026-07-20", "--db", db];

    const no = node([...base, "--allowlist", lista]);
    assert.equal(no.status, 1);
    assert.match(salida(no), /cuentas-sin-atar/);
    assert.match(salida(no), /cuentas_sin_atar: 2/);

    const si = node([...base, "--allowlist", mapa]);
    assert.equal(si.status, 0, salida(si));
    assert.match(si.stdout, /GUARDADA — filas=4/);
    assert.match(si.stdout, /2 cuentas atadas: 1 a amex \(1 por el mapa\), 1 a amex\/Amex2 \(1 por el mapa\)/);
    assert.match(si.stdout, /  amex: filas=2 /);
    assert.match(si.stdout, /  amex\/Amex2: filas=2 /);
    for (const c of ["-00001", "-00002", "TACOS", "120"]) assert.ok(!salida(si).includes(c) && !salida(no).includes(c), `la salida no lleva ${c}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
