// Tests de las DECLARACIONES guardadas (SPEC-tablero§14-H, D2; migración 0031; recibo 0248):
// la lib PURA, el round-trip por el ledger, el CLI que escribe (`set-declaracion`, el monto por
// STDIN) y la superficie que las lee además de `pagos-disco` (`calendario-pagos --cortes`, donde la
// bandera sigue ganando y se anuncia `≠ declarado`). Todo SINTÉTICO, sobre ledgers de descarte.
// El guion `ops/pagos.sh declarar` se mide aparte, en `ops-pagos.test.mjs`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { openLedger, migrate, leerDeclaraciones, guardarDeclaracion } from "./ledger.mjs";
import {
  CLASES_DE_DECLARACION, FORMA_DE_CLASE, GLOSA_DE_ERROR, CADUCA_DIAS_DECLARACION_DE_SALDO,
  erroresDeDeclaracion, declaracionesVigentes, CLASES_PCT,
} from "./declaraciones.mjs";
import { CADUCA_DIAS } from "./verificacion.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const HOY = "2026-10-06";
const OK = { clase: "disponible-mes", mes: "2026-10", centavos: 120000, declarado_en: "2026-10-01" };

// ── el vocabulario: UNA lista, en la lib y en el CHECK de la migración ──────────────────────

test("la lista de clases de la lib es EXACTAMENTE la del CHECK de la ÚLTIMA migración que lo define (0053) — una lista, dos guardias", () => {
  const sql = readFileSync(join(MIGRATIONS, "0053_declaracion_limite_categoria.sql"), "utf8").split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  const m = /clase IN \(([^)]*)\)\)/.exec(sql);
  assert.ok(m, "no encontré el CHECK de clase en la migración");
  const delSql = m[1].split(",").map((x) => x.trim().replace(/'/g, "")).sort();
  assert.deepEqual(delSql, [...CLASES_DE_DECLARACION].sort());
  assert.deepEqual(CLASES_DE_DECLARACION, ["disponible-mes", "abono-extra-mes", "diferido", "parcialidad", "nivel-de-ajuste", "pct-mixto-necesario", "pct-sincat-necesario", "limite-categoria"]);
  // La UNIDAD de cada clase en la lib es la que la forma del CHECK exige en la base.
  const pctEnSql = /clase IN \(([^)]*)\) AND mes IS NOT NULL AND sujeto IS NULL AND pct IS NOT NULL/.exec(sql)[1].split(",").map((x) => x.trim().replace(/'/g, "")).sort();
  assert.deepEqual(pctEnSql, Object.keys(CLASES_PCT).sort());
  assert.deepEqual(CLASES_DE_DECLARACION.filter((c) => FORMA_DE_CLASE[c].unidad === "pct").sort(), pctEnSql);
});

test("cada error del validador tiene su ARREGLO escrito (una compuerta que no nombra la salida se esquiva)", () => {
  const vistos = new Set();
  const casos = [
    {}, { clase: "ahorro" }, { clase: "disponible-mes" }, { clase: "disponible-mes", mes: "2026-13" },
    { clase: "diferido", mes: "2026-10" }, { clase: "disponible-mes", sujeto: "x" }, { clase: "diferido" },
    { ...OK, declarado_en: "ayer" }, { ...OK, declarado_en: "2026-12-01" },
    { clase: "nivel-de-ajuste", mes: "2026-10", pct: 101, declarado_en: "2026-10-01" },
  ];
  const tax = JSON.parse(readFileSync(join(MIGRATIONS, "..", "..", "taxonomy.json"), "utf8"));
  const limite = (sujeto) => ({ clase: "limite-categoria", sujeto, mes: "2026-10", centavos: 1, declarado_en: "2026-10-01" });
  casos.push(...["gasto.msi-parcialidad", "mecanica.traspaso-propio", "ingreso.nomina", "gasto.boda", "sin-categoria", "gasto.no-existe", null].map(limite));
  for (const c of casos) for (const e of erroresDeDeclaracion(c, { hoy: HOY, tax })) vistos.add(e);
  for (const e of vistos) assert.ok(GLOSA_DE_ERROR[e], `sin glosa: ${e}`);
  assert.deepEqual([...vistos].sort(), Object.keys(GLOSA_DE_ERROR).sort(), "hay una glosa que ningún caso produce, o al revés");
});

test("erroresDeDeclaracion: la FORMA de cada clase, el monto ≥ 0 entero y la fecha obligatoria", () => {
  assert.deepEqual(erroresDeDeclaracion(OK, { hoy: HOY }), []);
  assert.deepEqual(erroresDeDeclaracion({ clase: "diferido", sujeto: "T", centavos: 0, declarado_en: "2026-10-01" }, { hoy: HOY }), [],
    "un CERO declarado (sin meses) es un hecho, no un hueco");
  assert.deepEqual(erroresDeDeclaracion({ ...OK, clase: "ahorro" }), ["clase-invalida"]);
  assert.deepEqual(erroresDeDeclaracion({ ...OK, clase: undefined }), ["clase-requerida"]);
  assert.deepEqual(erroresDeDeclaracion({ ...OK, mes: null }), ["mes-requerido"]);
  assert.deepEqual(erroresDeDeclaracion({ ...OK, mes: "2026-1" }), ["mes-invalido"]);
  assert.deepEqual(erroresDeDeclaracion({ ...OK, sujeto: "T" }), ["sujeto-no-aplica"]);
  assert.deepEqual(erroresDeDeclaracion({ clase: "parcialidad", mes: "2026-10", centavos: 1, declarado_en: "2026-10-01" }),
    ["mes-no-aplica", "sujeto-requerido"]);
  for (const c of [-1, 1.5, NaN, null, undefined, "100"]) {
    assert.deepEqual(erroresDeDeclaracion({ ...OK, centavos: c }), ["monto-invalido"], String(c));
  }
  assert.deepEqual(erroresDeDeclaracion({ ...OK, declarado_en: undefined }), ["fecha-requerida"]);
  assert.deepEqual(erroresDeDeclaracion({ ...OK, declarado_en: "2026-10-1" }), ["fecha-invalida"]);
  assert.deepEqual(erroresDeDeclaracion({ ...OK, declarado_en: "2026-10-07" }, { hoy: HOY }), ["fecha-futura"]);
});

// ── qué declaración VALE hoy: una traducción para las dos superficies ───────────────────────

test("declaracionesVigentes: disponible por su mes, abono vigente DESDE su mes, diferido/parcialidad con caducidad del saldo", () => {
  assert.equal(CADUCA_DIAS_DECLARACION_DE_SALDO, CADUCA_DIAS["tarjeta.saldo"], "la caducidad es la del saldo, no un número nuevo");
  const v = declaracionesVigentes([
    { clase: "disponible-mes", mes: "2026-10", centavos: 100, declarado_en: "2026-09-30" },
    { clase: "disponible-mes", mes: "2026-11", centavos: 200, declarado_en: "2026-10-01" },
    { clase: "abono-extra-mes", mes: "2026-08", centavos: 10, declarado_en: "2026-08-01" },
    { clase: "abono-extra-mes", mes: "2026-10", centavos: 30, declarado_en: "2026-10-01" },
    { clase: "abono-extra-mes", mes: "2026-12", centavos: 99, declarado_en: "2026-10-01" },
    { clase: "diferido", sujeto: "Fresca", centavos: 0, declarado_en: "2026-09-01" },
    { clase: "diferido", sujeto: "Vieja", centavos: 500, declarado_en: "2026-08-31" },
    { clase: "parcialidad", sujeto: "Fresca", centavos: 70, declarado_en: "2026-10-06" },
    { clase: "disponible-mes", mes: "2026-12", centavos: 1, declarado_en: "2026-10-07" },
  ], { hoy: HOY });
  assert.deepEqual(v.disponible_por_mes, { "2026-10": 100, "2026-11": 200 });
  assert.equal(v.abono_extra_mensual, 30, "vale el de MAYOR mes que no sea posterior al mes de hoy");
  assert.equal(v.abono_extra_desde, "2026-10");
  assert.deepEqual(v.diferido_por_etiqueta, { Fresca: { centavos: 0, fuente: "declarado" } });
  assert.deepEqual(v.parcialidad_por_etiqueta, { Fresca: 70 });
  assert.deepEqual(v.caducadas, [{ clase: "diferido", sujeto: "Vieja", declarado_en: "2026-08-31" }],
    "36 días: un ciclo de saldo después, el diferido ya no es el de este corte — y se DICE");
  assert.equal(v.futuras.length, 1, "lo fechado después de hoy no se aplica, y se dice");
  assert.equal(v.fechas.disponible_por_mes["2026-11"], "2026-10-01");
  assert.equal(v.fechas.abono_extra_mensual, "2026-10-01");
});

test("declaracionesVigentes sin filas: todo VACÍO (jamás supuesto), y sin `hoy` se niega", () => {
  const v = declaracionesVigentes([], { hoy: HOY });
  assert.deepEqual([v.disponible_por_mes, v.abono_extra_mensual, v.diferido_por_etiqueta, v.parcialidad_por_etiqueta], [{}, null, {}, {}]);
  assert.throws(() => declaracionesVigentes([], {}), /hoy/);
});

// ── el ledger: round-trip, reemplazo, y el CHECK como segunda guardia ───────────────────────

const ledger = () => { const db = openLedger(":memory:"); migrate(db, MIGRATIONS); return db; };

test("round-trip: guardar → leer → vigentes devuelve lo declarado, con fuente `declarado` y su fecha", () => {
  const db = ledger();
  guardarDeclaracion(db, OK);
  guardarDeclaracion(db, { clase: "diferido", sujeto: "Tarjeta Sint", centavos: 0, declarado_en: "2026-10-02" });
  const filas = leerDeclaraciones(db);
  assert.deepEqual(filas.map((f) => [f.clase, f.sujeto, f.mes, f.centavos, f.fuente, f.declarado_en]), [
    ["diferido", "Tarjeta Sint", null, 0, "declarado", "2026-10-02"],
    ["disponible-mes", null, "2026-10", 120000, "declarado", "2026-10-01"],
  ]);
  const v = declaracionesVigentes(filas, { hoy: HOY });
  assert.equal(v.disponible_por_mes["2026-10"], 120000);
  assert.deepEqual(v.diferido_por_etiqueta["Tarjeta Sint"], { centavos: 0, fuente: "declarado" });
});

test("re-declarar REEMPLAZA y re-fecha: UNA fila por (clase, sujeto, mes), también con el NULL", () => {
  const db = ledger();
  assert.deepEqual(guardarDeclaracion(db, OK), { reemplazo: false });
  assert.deepEqual(guardarDeclaracion(db, { ...OK, centavos: 5, declarado_en: "2026-10-05" }), { reemplazo: true });
  guardarDeclaracion(db, { ...OK, mes: "2026-11" });
  const filas = leerDeclaraciones(db).filter((f) => f.mes === "2026-10");
  assert.equal(filas.length, 1);
  assert.deepEqual([filas[0].centavos, filas[0].declarado_en], [5, "2026-10-05"]);
  // El índice único cubre el NULL: un INSERT crudo duplicado se niega en la BASE, no sólo en el escritor.
  assert.throws(() => db.prepare("INSERT INTO declaracion (clase, mes, centavos, declarado_en) VALUES ('disponible-mes','2026-10',1,'2026-10-01')").run(), /UNIQUE/);
});

test("la BASE rechaza una clase fuera del vocabulario, una forma cruzada, un monto negativo y otra fuente", () => {
  const db = ledger();
  const ins = (clase, sujeto, mes, c, fuente = "declarado") => () => db.prepare(
    "INSERT INTO declaracion (clase, sujeto, mes, centavos, fuente, declarado_en) VALUES (?,?,?,?,?,'2026-10-01')",
  ).run(clase, sujeto, mes, c, fuente);
  assert.throws(ins("ahorro", null, "2026-10", 1), /CHECK/);
  assert.throws(ins("diferido", null, "2026-10", 1), /CHECK/, "un diferido sin tarjeta no lo lee nadie");
  assert.throws(ins("disponible-mes", "T", "2026-10", 1), /CHECK/);
  assert.throws(ins("disponible-mes", null, "2026-10", -1), /CHECK/);
  assert.throws(ins("disponible-mes", null, "2026-10", 1, "estado-de-cuenta"), /CHECK/, "una declaración es SIEMPRE `declarado`");
  assert.equal(leerDeclaraciones(db).length, 0);
});

test("un libro SIN la migración 0031 no tiene declaraciones: [] (ausencia, no error)", () => {
  const db = new DatabaseSync(":memory:");
  assert.deepEqual(leerDeclaraciones(db), []);
});

// ── el CLI que escribe: `set-declaracion`, el monto por STDIN ───────────────────────────────

function libroConTarjeta() {
  const dir = mkdtempSync(join(tmpdir(), "declaraciones-"));
  const ruta = join(dir, "ledger.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO tarjeta (etiqueta, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?)")
    .run("Tarjeta Sint", 500000, 2000000, "40.0", 5, 25, "sint", "s1");
  db.close();
  return { dir, ruta };
}
const mant = (args, input) => spawnSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), "set-declaracion", ...args], { input, encoding: "utf8" });
const filasDe = (ruta) => { const db = openLedger(ruta); try { return leerDeclaraciones(db); } finally { db.close(); } };
const CENTINELA = "7737.19";

test("set-declaracion: el monto llega por STDIN, se guarda fechado, y la salida NO lo imprime", () => {
  const { dir, ruta } = libroConTarjeta();
  try {
    const r = mant(["--clase", "disponible-mes", "--mes", "2026-10", "--fecha", "2026-10-01", "--db", ruta], `${CENTINELA}\n`);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /DECLARADO — disponible-mes · mes 2026-10 · el 2026-10-01/);
    assert.ok(!(r.stdout + r.stderr).includes("7737"), "la salida imprimió el monto");
    assert.deepEqual(filasDe(ruta).map((f) => [f.clase, f.mes, f.centavos, f.fuente]), [["disponible-mes", "2026-10", 773719, "declarado"]]);
    // el sujeto se guarda con la etiqueta CANÓNICA del modelo, aunque se teclee con otra ortografía
    const r2 = mant(["--clase", "diferido", "--sujeto", "tarjeta  sint", "--fecha", "2026-10-01", "--db", ruta], "0\n");
    assert.equal(r2.status, 0, r2.stderr);
    assert.ok(filasDe(ruta).some((f) => f.clase === "diferido" && f.sujeto === "Tarjeta Sint" && f.centavos === 0));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("set-declaracion RECHAZA y no escribe: monto por argv, clase fuera del vocabulario, sin fecha, otra fuente, tarjeta inexistente, stdin vacío", () => {
  const { dir, ruta } = libroConTarjeta();
  try {
    const casos = [
      [["--clase", "disponible-mes", "--mes", "2026-10", "--fecha", "2026-10-01", "--monto", "5"], "5\n", "monto-por-argv"],
      [["--clase", "disponible-mes", "--mes", "2026-10", "--fecha", "2026-10-01", "--valor", "5"], "5\n", "monto-por-argv"],
      [["--clase", "ahorro", "--mes", "2026-10", "--fecha", "2026-10-01"], "5\n", "clase-invalida"],
      [["--clase", "disponible-mes", "--mes", "2026-10"], "5\n", "fecha-requerida"],
      [["--clase", "disponible-mes", "--mes", "2026-10", "--fecha", "2026-10-01", "--fuente", "estado-de-cuenta"], "5\n", "fuente-no-aplica"],
      [["--clase", "diferido", "--sujeto", "No Existe", "--fecha", "2026-10-01"], "5\n", "sujeto-inexistente"],
      [["--clase", "disponible-mes", "--mes", "2026-10", "--fecha", "2026-10-01"], "", "monto-invalido"],
      [["--clase", "disponible-mes", "--mes", "2026-10", "--fecha", "2026-10-01"], "-5\n", "monto-invalido"],
    ];
    for (const [args, input, motivo] of casos) {
      const r = mant([...args, "--db", ruta], input);
      assert.equal(r.status, 1, `${motivo}: ${r.stderr}`);
      assert.match(r.stderr, new RegExp(`\\[[^\\]]*${motivo}`), motivo);
      assert.match(r.stderr, new RegExp(`  ${motivo}: `), `${motivo} sin su arreglo`);
    }
    assert.deepEqual(filasDe(ruta), [], "un rechazo escribió algo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── la otra superficie: `calendario-pagos --cortes` las LEE, y la bandera PISA y lo DICE ────

const cortes = (ruta, extra = []) => spawnSync(process.execPath,
  [join(RAIZ, "scripts", "calendario-pagos.mjs"), "--cortes", "--db", ruta, "--hoy", HOY, ...extra], { encoding: "utf8" });
const lineaDelMes = (out, mes) => out.split("\n").find((l) => l.startsWith(`${mes}  `)) ?? "";

test("calendario-pagos --cortes LEE lo declarado: sin banderas, el mes tiene veredicto y lo dice", () => {
  const { dir, ruta } = libroConTarjeta();
  try {
    assert.match(lineaDelMes(cortes(ruta).stdout, "2026-10"), /sin veredicto/, "el ANTES: sin declarar no hay veredicto");
    const db = openLedger(ruta);
    guardarDeclaracion(db, { clase: "diferido", sujeto: "Tarjeta Sint", centavos: 0, declarado_en: "2026-10-01" });
    guardarDeclaracion(db, { clase: "disponible-mes", mes: "2026-10", centavos: 9000000, declarado_en: "2026-10-01" });
    db.close();
    const r = cortes(ruta);
    assert.match(lineaDelMes(r.stdout, "2026-10"), /CABE/);
    assert.match(r.stdout, /declarado \(sh ops\/pagos\.sh declarar\): disponible en 1 mes\(es\) · 1 diferido\(s\) · 0 parcialidad\(es\)/);
    assert.ok(!r.stdout.includes("≠ declarado"), "sin banderas no hay nada que pisar");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("la BANDERA sigue ganando sobre lo declarado y se anuncia `≠ declarado`; una igual no grita; lo guardado queda intacto", () => {
  const { dir, ruta } = libroConTarjeta();
  try {
    const db = openLedger(ruta);
    guardarDeclaracion(db, { clase: "diferido", sujeto: "Tarjeta Sint", centavos: 0, declarado_en: "2026-10-01" });
    guardarDeclaracion(db, { clase: "disponible-mes", mes: "2026-10", centavos: 9000000, declarado_en: "2026-10-01" });
    guardarDeclaracion(db, { clase: "parcialidad", sujeto: "Tarjeta Sint", centavos: 2500, declarado_en: "2026-10-01" });
    db.close();
    const antes = filasDe(ruta);
    // disponible distinto (1 peso) ⇒ NO CABE y se anuncia; --sin-msi y la parcialidad IGUALES ⇒ silencio
    const r = cortes(ruta, ["--disponible-en", "2026-10=1", "--sin-msi", "Tarjeta Sint", "--parcialidad", "Tarjeta Sint=25"]);
    assert.match(lineaDelMes(r.stdout, "2026-10"), /NO CABE/, "la bandera no ganó");
    assert.match(r.stdout, /--disponible-en 2026-10 ≠ declarado \(el 2026-10-01\) — manda la bandera; lo guardado queda intacto/);
    assert.equal((r.stdout.match(/≠ declarado/g) ?? []).length, 1, "una bandera IGUAL a lo declarado no es un conflicto");
    const r2 = cortes(ruta, ["--diferido", "Tarjeta Sint=1"]);
    assert.match(r2.stdout, /--diferido Tarjeta Sint ≠ declarado \(el 2026-10-01\)/);
    const r3 = cortes(ruta, ["--disponible", "1"]);
    assert.match(r3.stdout, /--disponible 2026-10 ≠ declarado/, "la uniforme también pisa, y también se dice");
    assert.deepEqual(filasDe(ruta), antes, "una bandera de una corrida tocó lo guardado");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("un diferido declarado CADUCADO no se aplica y se DICE (no queda pisando lo medido para siempre)", () => {
  const { dir, ruta } = libroConTarjeta();
  try {
    const db = openLedger(ruta);
    guardarDeclaracion(db, { clase: "diferido", sujeto: "Tarjeta Sint", centavos: 0, declarado_en: "2026-08-01" });
    db.close();
    const r = cortes(ruta);
    assert.match(r.stdout, /⏰ diferido de Tarjeta Sint declarado el 2026-08-01: CADUCÓ/);
    assert.match(r.stdout, /no se midió cuánto del saldo está diferido/, "el caducado se aplicó igual");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── el MODO AHORRO: tres clases de PORCENTAJE (migración 0033; D-A y D-D, SPEC-tablero§14-I) ───

test("una clase de PORCENTAJE exige `pct` entero 0..100 y NO un monto; una de dinero sigue exigiendo `centavos`", () => {
  const N = { clase: "nivel-de-ajuste", mes: "2026-10", pct: 60, declarado_en: "2026-10-01" };
  assert.deepEqual(erroresDeDeclaracion(N, { hoy: HOY }), []);
  assert.deepEqual(erroresDeDeclaracion({ ...N, pct: 0 }), [], "un 0 % declarado es un hecho");
  for (const x of [-1, 101, 60.5, null, undefined, "60"]) assert.deepEqual(erroresDeDeclaracion({ ...N, pct: x }), ["pct-invalido"], String(x));
  assert.deepEqual(erroresDeDeclaracion({ ...N, mes: null }), ["mes-requerido"], "vigente DESDE un mes, como el abono");
  assert.deepEqual(erroresDeDeclaracion({ ...N, sujeto: "T" }), ["sujeto-no-aplica"]);
  assert.deepEqual(erroresDeDeclaracion({ ...OK, pct: 60, centavos: undefined }), ["monto-invalido"], "un pct no reemplaza el monto de una clase de dinero");
});

test("declaracionesVigentes: el nivel y los % de D-D valen DESDE su mes (el mayor ≤ hoy); sin fila, null — jamás el default", () => {
  const v = declaracionesVigentes([
    { clase: "nivel-de-ajuste", mes: "2026-09", pct: 60, declarado_en: "2026-09-01" },
    { clase: "nivel-de-ajuste", mes: "2026-10", pct: 30, declarado_en: "2026-10-02" },
    { clase: "nivel-de-ajuste", mes: "2026-11", pct: 100, declarado_en: "2026-10-03" },
    { clase: "pct-mixto-necesario", mes: "2026-08", pct: 40, declarado_en: "2026-08-01" },
    { clase: "nivel-de-ajuste", mes: "2026-10", centavos: 5, declarado_en: "2026-10-01" },
  ], { hoy: HOY });
  assert.deepEqual(v.nivel_de_ajuste, { pct: 30, desde: "2026-10", declarado_en: "2026-10-02" });
  assert.deepEqual(v.pct_mixto_necesario, { pct: 40, desde: "2026-08", declarado_en: "2026-08-01" });
  assert.equal(v.pct_sincat_necesario, null, "no declarado ⇒ null; el default lo pone y lo DICE quien consume");
  const vacio = declaracionesVigentes([], { hoy: HOY });
  assert.deepEqual([vacio.nivel_de_ajuste, vacio.pct_mixto_necesario, vacio.pct_sincat_necesario], [null, null, null]);
});

test("la BASE (0033) separa las dos unidades: un pct en una clase de dinero, o un monto en una de porcentaje, se rechazan", () => {
  const db = ledger();
  const ins = (clase, mes, c, pct) => () => db.prepare(
    "INSERT INTO declaracion (clase, sujeto, mes, centavos, pct, fuente, declarado_en) VALUES (?,NULL,?,?,?,'declarado','2026-10-01')",
  ).run(clase, mes, c, pct);
  assert.throws(ins("nivel-de-ajuste", "2026-10", 60, null), /CHECK/, "un nivel no es un monto");
  assert.throws(ins("nivel-de-ajuste", "2026-10", null, 101), /CHECK/);
  assert.throws(ins("disponible-mes", "2026-10", 100, 60), /CHECK/);
  assert.throws(ins("disponible-mes", "2026-10", null, null), /CHECK/, "una clase de dinero sin monto no lo lee nadie");
  ins("nivel-de-ajuste", "2026-10", null, 60)();
  assert.deepEqual(leerDeclaraciones(db).map((f) => [f.clase, f.centavos, f.pct]), [["nivel-de-ajuste", null, 60]]);
});

test("la 0033 RECONSTRUYE la tabla sin perder una sola declaración vieja (las copia con su id y su fecha)", () => {
  const dir = mkdtempSync(join(tmpdir(), "declaraciones-0033-"));
  try {
    const ruta = join(dir, "l.sqlite");
    // Un libro detenido en la 0032 (lo que el capitán tiene hoy), con declaraciones de las cuatro clases.
    const solo = join(dir, "hasta-0032");
    mkdirSync(solo);
    for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql") && x < "0033")) copyFileSync(join(MIGRATIONS, f), join(solo, f));
    const db = openLedger(ruta);
    migrate(db, solo);
    const viejas = [
      { clase: "disponible-mes", mes: "2026-10", centavos: 120000, declarado_en: "2026-10-01" },
      { clase: "abono-extra-mes", mes: "2026-09", centavos: 50000, declarado_en: "2026-09-02" },
    ];
    for (const d of viejas) db.prepare("INSERT INTO declaracion (clase, sujeto, mes, centavos, declarado_en) VALUES (?,NULL,?,?,?)").run(d.clase, d.mes, d.centavos, d.declarado_en);
    const antes = db.prepare("SELECT id, clase, mes, centavos, declarado_en FROM declaracion ORDER BY id").all().map((r) => ({ ...r }));
    assert.equal(migrate(db, MIGRATIONS) >= 1, true);
    const despues = db.prepare("SELECT id, clase, mes, centavos, pct, declarado_en FROM declaracion ORDER BY id").all().map((r) => ({ ...r }));
    assert.deepEqual(despues.map(({ pct, ...r }) => r), antes);
    assert.ok(despues.every((r) => r.pct === null));
    assert.throws(() => db.prepare("INSERT INTO declaracion (clase, mes, centavos, declarado_en) VALUES ('disponible-mes','2026-10',1,'2026-10-01')").run(), /UNIQUE/, "el índice único vuelve con la tabla nueva");
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("la 0053 RECONSTRUYE la tabla sin perder ninguna forma de declaración (sujeto, mes, monto, porcentaje) y admite el retiro", () => {
  const dir = mkdtempSync(join(tmpdir(), "declaraciones-0053-"));
  try {
    // Un libro detenido en la 0052, con una fila de CADA clase anterior: las de tarjeta (sujeto), las de mes con monto y las de porcentaje.
    const solo = join(dir, "hasta-0052");
    mkdirSync(solo);
    for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql") && x < "0053")) copyFileSync(join(MIGRATIONS, f), join(solo, f));
    const db = openLedger(join(dir, "l.sqlite"));
    migrate(db, solo);
    const viejas = [
      ["disponible-mes", null, "2026-10", 120000, null, "2026-10-01"], ["abono-extra-mes", null, "2026-09", 50000, null, "2026-09-02"],
      ["diferido", "Tarjeta Oro", null, 30000, null, "2026-10-03"], ["parcialidad", "Tarjeta Oro", null, 4500, null, "2026-10-04"],
      ["nivel-de-ajuste", null, "2026-10", null, 60, "2026-10-05"], ["pct-mixto-necesario", null, "2026-10", null, 45, "2026-10-05"],
      ["pct-sincat-necesario", null, "2026-08", null, 50, "2026-08-06"],
    ];
    const ins = db.prepare("INSERT INTO declaracion (clase, sujeto, mes, centavos, pct, declarado_en) VALUES (?,?,?,?,?,?)");
    for (const v of viejas) ins.run(...v);
    const todas = () => db.prepare("SELECT * FROM declaracion ORDER BY id").all().map((r) => ({ ...r }));
    const antes = todas();
    assert.equal(antes.length, viejas.length);
    assert.equal(migrate(db, MIGRATIONS) >= 1, true);
    assert.deepEqual(todas(), antes, "cada columna de cada fila, con su id");
    ins.run("limite-categoria", "gasto.compras", "2026-10", 0, null, "2026-10-07");
    ins.run("limite-categoria", "gasto.compras", "2026-11", null, null, "2026-10-07");
    assert.throws(() => ins.run("limite-categoria", "gasto.compras", "2026-11", 5, null, "2026-10-07"), /UNIQUE/, "el índice único vuelve con la tabla nueva");
    assert.throws(() => ins.run("limite-categoria", "gasto.compras", "2026-12", null, 5, "2026-10-07"), /CHECK/, "un límite no lleva porcentaje");
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("set-declaracion: un PORCENTAJE llega por STDIN (con o sin %), se guarda en `pct`, y uno fuera de 0..100 se rechaza sin escribir", () => {
  const { dir, ruta } = libroConTarjeta();
  try {
    const r = mant(["--clase", "nivel-de-ajuste", "--mes", "2026-10", "--fecha", HOY, "--db", ruta], "47%\n");
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!(r.stdout + r.stderr).includes("47"), "la salida no repite el valor declarado");
    const r2 = mant(["--clase", "pct-sincat-necesario", "--mes", "2026-10", "--fecha", HOY, "--db", ruta], "250\n");
    assert.equal(r2.status, 1);
    assert.match(r2.stderr, /pct-invalido/);
    assert.deepEqual(filasDe(ruta).map((f) => [f.clase, f.pct, f.centavos]), [["nivel-de-ajuste", 47, null]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── límite por categoría (SPEC-tablero§4, migración 0053): la misma puerta, el monto por STDIN ──

test("set-declaracion limite-categoria: monto por STDIN sin imprimirlo, cero es un hecho, --retirar vuelve a la propuesta desde su mes", () => {
  const { dir, ruta } = libroConTarjeta();
  try {
    const CAT = "gasto.entretenimiento";
    const alta = (mes, sujeto = CAT) => ["--clase", "limite-categoria", "--sujeto", sujeto, "--mes", mes, "--fecha", "2026-10-01", "--db", ruta];
    const lim = () => filasDe(ruta).filter((f) => f.sujeto === CAT).map((f) => [f.mes, f.centavos]);
    // El id se guarda TAL CUAL se valida: sin los espacios alrededor que traiga el argumento.
    const r = mant(alta("2026-09", `  ${CAT} `), `${CENTINELA}\n`);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /DECLARADO — limite-categoria · categoría gasto\.entretenimiento /);
    assert.ok(!(r.stdout + r.stderr).includes("7737"), "la salida imprimió el monto");
    assert.deepEqual(filasDe(ruta).map((f) => [f.clase, f.sujeto, f.mes, f.centavos]), [["limite-categoria", CAT, "2026-09", 773719]]);
    // Un cero declarado es un límite, no una ausencia; el mismo mes lo reemplaza.
    assert.equal(mant(alta("2026-10"), "1\n").status, 0);
    assert.equal(mant(alta("2026-10"), "0\n").status, 0);
    assert.deepEqual(lim(), [["2026-09", 773719], ["2026-10", 0]]);
    // FC-Entry 057: el retiro se fecha y se juzga antes de escribir (sin --mes, o con fecha futura, no escribe).
    const retirar = (...extra) => mant(["--clase", "limite-categoria", "--sujeto", CAT, "--retirar", "--db", ruta, ...extra], "");
    for (const [extra, motivo] of [[["--fecha", "2026-10-02"], "mes-requerido"], [["--mes", "2026-11"], "fecha-requerida"], [["--mes", "2026-11", "--fecha", "2999-01-01"], "fecha-futura"]]) {
      const x = retirar(...extra);
      assert.equal(x.status, 1, `${extra.join(" ")}: ${x.stdout}`);
      assert.match(x.stderr, new RegExp(motivo));
    }
    assert.deepEqual(lim(), [["2026-09", 773719], ["2026-10", 0]], "un retiro negado no escribe");
    const ret = retirar("--mes", "2026-11", "--fecha", "2026-10-02");
    assert.equal(ret.status, 0, ret.stderr);
    assert.match(ret.stdout, /RETIRADO — limite-categoria · gasto\.entretenimiento · desde 2026-11 rige la propuesta/);
    assert.deepEqual(lim(), [["2026-09", 773719], ["2026-10", 0], ["2026-11", null]], "los meses anteriores conservan su límite");
    for (const mes of ["2026-11", "2026-12"]) assert.match(retirar("--mes", mes, "--fecha", "2026-10-02").stdout, /SIN CAMBIO/);
    assert.match(mant(["--clase", "limite-categoria", "--sujeto", "gasto.compras", "--retirar", "--mes", "2026-10", "--fecha", "2026-10-02", "--db", ruta], "").stdout, /SIN CAMBIO/);
    assert.deepEqual(lim(), [["2026-09", 773719], ["2026-10", 0], ["2026-11", null]]);
    const otra = mant(["--clase", "disponible-mes", "--retirar", "--mes", "2026-10", "--fecha", "2026-10-02", "--db", ruta], "");
    assert.match(otra.stderr, /retirar-no-aplica/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("set-declaracion limite-categoria se juzga sólo contra la taxonomía: unas reglas locales ilegibles en el directorio de trabajo no la niegan", () => {
  const { dir, ruta } = libroConTarjeta();
  try {
    mkdirSync(join(dir, "data"));
    writeFileSync(join(dir, "data", "categorizacion-local.json"), "{ no es json");
    const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), "set-declaracion", "--clase", "limite-categoria", "--sujeto", "gasto.compras", "--mes", "2026-10", "--fecha", "2026-10-01", "--db", ruta], { input: "100\n", encoding: "utf8", cwd: dir });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(filasDe(ruta).map((f) => [f.sujeto, f.centavos]), [["gasto.compras", 10000]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("set-declaracion limite-categoria RECHAZA con motivo nombrado y no escribe: deuda, mecánica, ingreso, sin categoría, desconocida, sin sujeto", () => {
  const { dir, ruta } = libroConTarjeta();
  try {
    const tax = JSON.parse(readFileSync(join(RAIZ, "taxonomy.json"), "utf8"));
    const id = (f) => tax.categorias.find(f).id;
    const casos = [
      [id((c) => c.necesidad === "deuda"), "limite-en-deuda"],
      [id((c) => c.tipo === "mecanica"), "limite-en-mecanica"],
      [id((c) => c.tipo === "ingreso"), "limite-en-ingreso"],
      [tax.sin_categoria, "limite-en-sin-categoria"],
      ["no.existe", "categoria-desconocida"],
    ];
    for (const [sujeto, motivo] of casos) {
      const r = mant(["--clase", "limite-categoria", "--sujeto", sujeto, "--mes", "2026-10", "--fecha", "2026-10-01", "--db", ruta], "100\n");
      assert.notEqual(r.status, 0, `${sujeto} debió negarse`);
      assert.ok((r.stdout + r.stderr).includes(motivo), `${sujeto}: falta ${motivo} en ${r.stderr}`);
    }
    // Sin --sujeto, en el alta y en el retiro, el arreglo pide el id de la categoría, no una tarjeta.
    for (const extra of [[], ["--retirar"]]) {
      const r = mant(["--clase", "limite-categoria", "--mes", "2026-10", "--fecha", "2026-10-01", "--db", ruta, ...extra], "100\n");
      assert.notEqual(r.status, 0, `${extra} sin sujeto debió negarse`);
      assert.ok(r.stderr.includes(`categoria-requerida: ${GLOSA_DE_ERROR["categoria-requerida"]}`), r.stderr);
      assert.doesNotMatch(r.stderr, /tarjeta/);
    }
    assert.deepEqual(filasDe(ruta), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
