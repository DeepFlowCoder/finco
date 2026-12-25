// Tests de aserciones de saldo (SPEC-F1 Mejora A) — node:test, fixtures SINTÉTICAS,
// db :memory: siempre. Ningún test lee data/, config/, output/ ni finanzas-datos/.
//
// Correr: node --test scripts/lib/aserciones.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate, upsertAsercion, leerAserciones, actualizarVeredictoAsercion, tablaExiste, insertEstado, insertTransacciones, borrarEstado, movimientosPorEstado } from "./ledger.mjs";
import { extraerTotales } from "./pdf-estado.mjs";
import {
  persistirAsercionDeIngesta, asercionSeriaPosible, evaluarAserciones, resumirSaldos, lineasSaldos,
  mesAnterior, deltaSaldo, backfillAserciones, clasificarParaBackfill, veredictoSaldos,
} from "./aserciones.mjs";

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");

function dbMigrada() {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  return db;
}

const A = (over = {}) => ({
  institucion: "banco-sintetico", periodo: "2026-01", convencion: "deuda",
  saldo_anterior_centavos: 100000, saldo_cierre_centavos: 123456,
  origen_sha256: "a".repeat(64), fuente: "documento", creada_en: "2026-02-01T00:00:00Z",
  ...over,
});

// ─── SPEC-F1§A1 — la aserción de saldo como tabla que sobrevive ───

test("§A1-1: migrate aplica 0011 sin error y la tabla existe", () => {
  const db = dbMigrada();
  assert.ok(tablaExiste(db, "asercion_saldo"), "0011 debe crear asercion_saldo");
});

test("§A1-2: upsert con el mismo (institucion, periodo) deja UNA fila — la última gana", () => {
  const db = dbMigrada();
  upsertAsercion(db, A({ saldo_cierre_centavos: 111111, origen_sha256: "a".repeat(64) }));
  upsertAsercion(db, A({ saldo_cierre_centavos: 222222, origen_sha256: "b".repeat(64) }));
  const filas = leerAserciones(db);
  assert.equal(filas.length, 1, "una aserción por cuenta-mes");
  assert.equal(filas[0].saldo_cierre_centavos, 222222, "la última reemplaza");
  assert.equal(filas[0].origen_sha256, "b".repeat(64));
});

test("§A1-3: leerAserciones sobre db sin migrar devuelve [] y no explota", () => {
  const db = openLedger(":memory:"); // SIN migrate: la tabla no existe
  assert.deepEqual(leerAserciones(db), [], "degrada como leerRetiradas / leerVerificaciones");
});

// ─── SPEC-F1§A2 — al ingerir, el cuadre PERSISTE ───
// Páginas sintéticas: extraerTotales agrupa filas por y y busca el importe de cada fila.

function paginaDe(filasTok) {
  const palabras = [];
  filasTok.forEach((toks, r) => {
    toks.forEach((t, c) => palabras.push({ x: 10 + c * 20, y: 100 + r * 10, x2: 25 + c * 20, texto: String(t) }));
  });
  return [{ numero: 1, palabras }];
}

// Perfil sintético con los 4 totales declarados por etiqueta (regex de encabezado, leak-safe).
const PERFIL_4 = {
  id: "sintetico-4", signo: -1, minTokens: 3, corte: null, convencionSaldo: "deuda",
  etiquetasTotales: {
    saldo_anterior: /saldo anterior/,
    cargos: /cargos/,
    pagos: /pagos/,
    saldo_cierre: /saldo al corte/,
  },
  esMovimiento() { return false; },
};
// Perfil sin la clave saldo_cierre (verificable, pero no persistible).
const PERFIL_SIN_CIERRE = {
  ...PERFIL_4, id: "sintetico-sin-cierre",
  etiquetasTotales: { saldo_anterior: /saldo anterior/, cargos: /cargos/, pagos: /pagos/ },
};
const PAGINAS_4 = paginaDe([
  ["Saldo", "anterior", "$1,000.00"],
  ["Cargos", "del", "periodo", "$500.00"],
  ["Pagos", "y", "abonos", "$200.00"],
  ["Saldo", "al", "corte", "$1,300.00"],
]);
const dbMig = () => { const d = openLedger(":memory:"); migrate(d, MIGRATIONS); return d; };
const SHA1 = "1".repeat(64), SHA2 = "2".repeat(64);
const CREADA = "2026-02-01T00:00:00Z";

test("§A2-1: perfil con los 4 totales ⇒ 1 fila fuente='documento' con el sha correcto", () => {
  const db = dbMig();
  const totales = extraerTotales(PAGINAS_4, PERFIL_4);
  assert.equal(totales.verificable, true);
  const r = persistirAsercionDeIngesta(db, { institucion: "banco-x", periodo: "2026-01", totales, convencion: "deuda", origenSha: SHA1, creadaEn: CREADA });
  assert.equal(r.persistida, true);
  const filas = leerAserciones(db);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].fuente, "documento");
  assert.equal(filas[0].origen_sha256, SHA1);
  assert.equal(filas[0].saldo_cierre_centavos, 130000);
  assert.equal(filas[0].saldo_anterior_centavos, 100000);
});

test("§A2-2: --dry-run ⇒ 0 filas (dry-run no escribe NADA, tampoco aserciones)", () => {
  const db = dbMig();
  const totales = extraerTotales(PAGINAS_4, PERFIL_4);
  const r = persistirAsercionDeIngesta(db, { institucion: "banco-x", periodo: "2026-01", totales, convencion: "deuda", origenSha: SHA1, creadaEn: CREADA, dryRun: true });
  assert.equal(r.persistida, false);
  assert.equal(leerAserciones(db).length, 0);
});

test("§A2-3: perfil sin etiquetasTotales ⇒ 0 filas y aviso 'sin' presente", () => {
  const db = dbMig();
  const totales = extraerTotales(PAGINAS_4, { ...PERFIL_4, etiquetasTotales: null });
  const r = persistirAsercionDeIngesta(db, { institucion: "banco-x", periodo: "2026-01", totales, convencion: "deuda", origenSha: SHA1, creadaEn: CREADA });
  assert.equal(r.persistida, false);
  assert.ok(/sin|totales/.test(r.motivo), "el motivo leak-safe alimenta el aviso 'sin aserción'");
  assert.equal(leerAserciones(db).length, 0);
});

test("§A2-4: totales verificables pero SIN clave saldo_cierre ⇒ 0 filas + aviso (no se deriva)", () => {
  const db = dbMig();
  const totales = extraerTotales(PAGINAS_4, PERFIL_SIN_CIERRE);
  assert.equal(totales.verificable, true, "cargos/pagos/anterior presentes: verificable");
  assert.equal(totales.saldo_cierre, undefined, "pero sin la clave de cierre");
  const r = persistirAsercionDeIngesta(db, { institucion: "banco-x", periodo: "2026-01", totales, convencion: "deuda", origenSha: SHA1, creadaEn: CREADA });
  assert.equal(r.persistida, false);
  assert.equal(r.motivo, "sin-saldo-cierre");
  assert.equal(leerAserciones(db).length, 0);
});

test("§A2-5: re-ingerir (mismo institucion/periodo, otro sha) ⇒ sigue 1 fila, con el sha nuevo", () => {
  const db = dbMig();
  const totales = extraerTotales(PAGINAS_4, PERFIL_4);
  persistirAsercionDeIngesta(db, { institucion: "banco-x", periodo: "2026-01", totales, convencion: "deuda", origenSha: SHA1, creadaEn: CREADA });
  persistirAsercionDeIngesta(db, { institucion: "banco-x", periodo: "2026-01", totales, convencion: "deuda", origenSha: SHA2, creadaEn: CREADA });
  const filas = leerAserciones(db);
  assert.equal(filas.length, 1, "el documento gana: reemplaza, no acumula");
  assert.equal(filas[0].origen_sha256, SHA2);
});

// ─── SPEC-F1§A3 — TODO el histórico, en cada corrida ───
// Helper: arma un mes en la db (estado + 1 transacción con la suma dada + aserción).
let shaSeq = 0;
function mesEnDb(db, { institucion, periodo, suma, anterior, cierre, convencion = "deuda", conTransacciones = true }) {
  const sha = String(++shaSeq).padStart(64, "0");
  const estadoId = insertEstado(db, { institucion, periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-01-01T00:00:00Z" });
  if (conTransacciones) {
    insertTransacciones(db, estadoId, [
      { fecha: `${periodo}-15`, descripcion: "MOVIMIENTO SINTETICO", monto_centavos: suma, moneda: "MXN" },
    ], sha);
  }
  upsertAsercion(db, {
    institucion, periodo, convencion,
    saldo_anterior_centavos: anterior, saldo_cierre_centavos: cierre,
    origen_sha256: sha, fuente: "documento", creada_en: "2026-01-01T00:00:00Z",
  });
  return estadoId;
}

// Cadena deuda de 3 meses que CUADRA: Δ=−suma. cierre = anterior + Δ.
function cadenaDeuda3(db) {
  mesEnDb(db, { institucion: "banco-x", periodo: "2026-01", suma: -100000, anterior: 0, cierre: 100000 });
  mesEnDb(db, { institucion: "banco-x", periodo: "2026-02", suma: -50000, anterior: 100000, cierre: 150000 });
  mesEnDb(db, { institucion: "banco-x", periodo: "2026-03", suma: -30000, anterior: 150000, cierre: 180000 });
}

function evaluar(db) {
  const filas = evaluarAserciones(leerAserciones(db), movimientosPorEstado(db));
  return { filas, res: resumirSaldos(filas) };
}
const filaDe = (filas, periodo) => filas.find((f) => f.periodo === periodo);

test("§A3 helpers: mesAnterior y deltaSaldo (la convención decide el signo, sin abs)", () => {
  assert.equal(mesAnterior("2026-01"), "2025-12");
  assert.equal(mesAnterior("2026-03"), "2026-02");
  assert.equal(deltaSaldo("deuda", -100000), 100000, "deuda: Δ = −Σ");
  assert.equal(deltaSaldo("activo", 100000), 100000, "activo: Δ = +Σ");
});

test("§A3-1: cadena deuda de 3 meses que cuadra ⇒ E1/E2/E3 cuadra, exit 0", () => {
  const db = dbMig();
  cadenaDeuda3(db);
  const { filas, res } = evaluar(db);
  assert.equal(res.rotas, 0);
  assert.equal(res.exit, 0);
  const feb = filaDe(filas, "2026-02");
  assert.equal(feb.E1.estado, "cuadra");
  assert.equal(feb.E2.estado, "cuadra");
  assert.equal(feb.E3.estado, "cuadra");
});

test("§A3-2: editar UN monto ⇒ E1 y E2 rotas en ESE periodo, exit 4, salida nombra inst+periodo", () => {
  const db = dbMig();
  cadenaDeuda3(db);
  // rompemos febrero: cambiamos el monto de su transacción (simula 'una edición rompió el pasado')
  db.exec("UPDATE transaccion SET monto_centavos = -70000 WHERE fecha = '2026-02-15'");
  const { filas, res } = evaluar(db);
  const feb = filaDe(filas, "2026-02");
  assert.equal(feb.E1.estado, "rota");
  assert.equal(feb.E2.estado, "rota");
  assert.equal(res.exit, 4);
  const salida = lineasSaldos(filas, res, {}).join("\n");
  assert.ok(salida.includes("banco-x") && salida.includes("2026-02"), "la salida nombra CUÁL mes de CUÁL cuenta");
});

test("§A3-3: hueco (falta el mes de en medio) ⇒ E2 del posterior no-evaluable [hueco]; sin rojo por el hueco", () => {
  const db = dbMig();
  mesEnDb(db, { institucion: "banco-x", periodo: "2026-01", suma: -100000, anterior: 0, cierre: 100000 });
  // falta 2026-02
  mesEnDb(db, { institucion: "banco-x", periodo: "2026-03", suma: -30000, anterior: 150000, cierre: 180000 });
  const { filas, res } = evaluar(db);
  const mar = filaDe(filas, "2026-03");
  assert.equal(mar.E2.estado, "no-evaluable");
  assert.equal(mar.E2.motivo, "hueco-mes-anterior");
  assert.ok(res.noEvaluables >= 1, "el hueco se CUENTA como no-evaluable en el resumen");
  // E1 de cada mes presente sí se evalúa; el hueco no genera rojo por sí mismo
  assert.equal(filaDe(filas, "2026-01").E1.estado, "cuadra");
});

test("§A3-4: aserción huérfana (estado borrado) ⇒ no-evaluable [sin-transacciones], nunca cuadra, exit 3", () => {
  const db = dbMig();
  const estadoId = mesEnDb(db, { institucion: "banco-y", periodo: "2026-01", suma: -100000, anterior: 0, cierre: 100000 });
  borrarEstado(db, estadoId); // la aserción SOBREVIVE (sin FK), pero pierde sus transacciones
  const { filas, res } = evaluar(db);
  assert.equal(filas.length, 1, "la aserción huérfana sigue ahí");
  assert.equal(filas[0].E1.estado, "no-evaluable");
  assert.equal(filas[0].E1.motivo, "sin-transacciones");
  assert.equal(res.exit, 3, "nada evaluable: no-evaluable NO es verde");
});

test("§A3-5: db con 0 aserciones ⇒ exit 3 (resumen vacío)", () => {
  const db = dbMig();
  const { res } = evaluar(db);
  assert.equal(res.exit, 3);
  assert.equal(res.evaluables, 0);
});

test("§A3-6: la MISMA cadena con convencion='activo' y signos ajustados ⇒ cuadra (Δ, no abs)", () => {
  const db = dbMig();
  // activo: Δ = +Σ. cierre = anterior + Σ. Depósitos = monto positivo.
  mesEnDb(db, { institucion: "ahorro", periodo: "2026-01", suma: 100000, anterior: 0, cierre: 100000, convencion: "activo" });
  mesEnDb(db, { institucion: "ahorro", periodo: "2026-02", suma: 50000, anterior: 100000, cierre: 150000, convencion: "activo" });
  mesEnDb(db, { institucion: "ahorro", periodo: "2026-03", suma: 30000, anterior: 150000, cierre: 180000, convencion: "activo" });
  const { filas, res } = evaluar(db);
  assert.equal(res.rotas, 0);
  assert.equal(res.exit, 0);
  assert.equal(filaDe(filas, "2026-02").E1.estado, "cuadra");
});

test("§A3-6b — deuda NO-revolvente (BBVA saldo a meses): E1/E2/E3 cierran con el componente; sin él E1 rota", () => {
  const db = dbMig();
  // Cadena de 2 meses con deuda a meses. cierre = anterior + Δ + a_meses (E1); el encadenado
  // suma el CAMBIO del componente (E2); E3 compara anterior + a_meses_prev contra el cierre previo.
  mesEnDb(db, { institucion: "banco-x", periodo: "2026-01", suma: -30000, anterior: 0, cierre: 45000 });
  mesEnDb(db, { institucion: "banco-x", periodo: "2026-02", suma: -20000, anterior: 30000, cierre: 60000 });
  const ponAMeses = (periodo, v) => db.prepare("UPDATE asercion_saldo SET saldo_a_meses_centavos = ? WHERE institucion = 'banco-x' AND periodo = ?").run(v, periodo);
  ponAMeses("2026-01", 15000);
  ponAMeses("2026-02", 10000);

  // SIN el componente en las filas de evaluación (simula el modelo viejo) ⇒ E1 rota en ambos meses.
  const sinComponente = evaluarAserciones(leerAserciones(db).map((a) => ({ ...a, saldo_a_meses_centavos: null })), movimientosPorEstado(db));
  assert.equal(filaDe(sinComponente, "2026-01").E1.estado, "rota");
  assert.equal(filaDe(sinComponente, "2026-02").E1.estado, "rota");

  // CON el componente ⇒ E1/E2/E3 cuadran.
  const { filas, res } = evaluar(db);
  assert.equal(res.rotas, 0);
  assert.equal(res.exit, 0);
  const ene = filaDe(filas, "2026-01");
  const feb = filaDe(filas, "2026-02");
  assert.equal(ene.E1.estado, "cuadra");
  assert.equal(feb.E1.estado, "cuadra");
  assert.equal(feb.E2.estado, "cuadra");
  assert.equal(feb.E3.estado, "cuadra");
});

test("§A3-7: la salida DEFAULT no contiene ningún monto (canario 123456)", () => {
  const db = dbMig();
  // canario: un monto distintivo que rompe el cuadre; en default NO debe imprimirse.
  mesEnDb(db, { institucion: "banco-x", periodo: "2026-01", suma: -123456, anterior: 0, cierre: 100000 });
  const { filas, res } = evaluar(db);
  const salidaDefault = lineasSaldos(filas, res, {}).join("\n");
  assert.ok(!salidaDefault.includes("123456"), "el default es leak-safe: dirección, jamás el delta");
  assert.ok(!salidaDefault.includes("1234.56"), "tampoco el monto en pesos");
  // con --montos SÍ viaja el delta (opt-in explícito)
  const salidaMontos = lineasSaldos(filas, res, { montos: true }).join("\n");
  assert.ok(/\$-?\d/.test(salidaMontos), "con --montos el delta (en pesos) viaja");
});

// ─── SPEC-F1§A4 — backfill: el pasado ya ingerido, sin inventar nada ───
// Estado con transacciones; el saldo_centavos de la de MAYOR ordinal es el cierre derivable.
function estadoConSaldos(db, { institucion, periodo, saldos }) {
  const sha = String(++shaSeq).padStart(64, "0");
  const estadoId = insertEstado(db, { institucion, periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-01-01T00:00:00Z" });
  const filas = saldos.map((s, i) => ({ fecha: `${periodo}-1${i}`, descripcion: `MOV ${i}`, monto_centavos: -1000 * (i + 1), moneda: "MXN", saldo_centavos: s }));
  insertTransacciones(db, estadoId, filas, sha);
  return estadoId;
}
const CREADA_BF = "2026-04-01T00:00:00Z";

test("§A4-1: última transacción (por ordinal) con saldo ⇒ 1 aserción fuente='backfill' con ESE cierre", () => {
  const db = dbMig();
  estadoConSaldos(db, { institucion: "banco-x", periodo: "2026-01", saldos: [null, null, 987600] }); // la última trae saldo
  const r = backfillAserciones(db, { convencion: "deuda", creadaEn: CREADA_BF });
  assert.equal(r.derivadas.length, 1);
  const filas = leerAserciones(db);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].fuente, "backfill");
  assert.equal(filas[0].saldo_cierre_centavos, 987600, "el cierre es el saldo de la transacción de mayor ordinal");
  assert.equal(filas[0].saldo_anterior_centavos, null, "backfill no inventa el anterior");
});

test("§A4-2: transacciones todas con saldo NULL ⇒ 0 filas nuevas, aparece en no-derivables", () => {
  const db = dbMig();
  estadoConSaldos(db, { institucion: "banco-y", periodo: "2026-02", saldos: [null, null, null] });
  const r = backfillAserciones(db, { convencion: "deuda", creadaEn: CREADA_BF });
  assert.equal(r.derivadas.length, 0);
  assert.equal(leerAserciones(db).length, 0, "NO se escribe fila para un no-derivable");
  assert.equal(r.noDerivables.length, 1);
  assert.equal(r.noDerivables[0].institucion, "banco-y");
  assert.equal(r.noDerivables[0].periodo, "2026-02");
});

test("§A4-3: correr el backfill dos veces ⇒ misma cantidad de filas (idempotencia)", () => {
  const db = dbMig();
  estadoConSaldos(db, { institucion: "banco-x", periodo: "2026-01", saldos: [null, 500000] });
  backfillAserciones(db, { convencion: "deuda", creadaEn: CREADA_BF });
  const tras1 = leerAserciones(db).length;
  const r2 = backfillAserciones(db, { convencion: "deuda", creadaEn: CREADA_BF });
  assert.equal(leerAserciones(db).length, tras1, "re-correr no acumula");
  assert.equal(r2.derivadas.length, 0, "la segunda corrida no deriva nada nuevo");
  assert.equal(r2.yaTenian.length, 1);
});

test("§A4-4: estado que YA tiene aserción documento ⇒ el backfill NO la toca", () => {
  const db = dbMig();
  estadoConSaldos(db, { institucion: "banco-x", periodo: "2026-01", saldos: [null, 500000] });
  upsertAsercion(db, { institucion: "banco-x", periodo: "2026-01", convencion: "deuda", saldo_anterior_centavos: 100000, saldo_cierre_centavos: 111111, origen_sha256: "d".repeat(64), fuente: "documento", creada_en: CREADA });
  const r = backfillAserciones(db, { convencion: "deuda", creadaEn: CREADA_BF });
  assert.equal(r.derivadas.length, 0);
  assert.equal(r.yaTenian.length, 1);
  const fila = leerAserciones(db)[0];
  assert.equal(fila.fuente, "documento", "el documento gana sobre la derivación");
  assert.equal(fila.saldo_cierre_centavos, 111111);
});

test("§A4-5: sin --convencion ⇒ throw (fail-closed); el CLI lo traduce a exit 2, cero escrituras", () => {
  const db = dbMig();
  estadoConSaldos(db, { institucion: "banco-x", periodo: "2026-01", saldos: [null, 500000] });
  assert.throws(() => backfillAserciones(db, { convencion: undefined, creadaEn: CREADA_BF }), /convencion obligatoria/);
  assert.equal(leerAserciones(db).length, 0, "no se escribió nada");
});

// ─── SPEC-F1§A5 — veredicto del chequeo omitible del self-audit ───

test("§A5-6: self-audit sin ledger ⇒ omitido, NO pass (omitido ≠ verde)", () => {
  const v = veredictoSaldos({ existe: false });
  assert.equal(v.estado, "omitido");
  assert.notEqual(v.estado, "pass");
  assert.equal(v.rompe, false, "un repo sin datos no puede estar en rojo perpetuo");
});

test("§A5: veredictoSaldos traduce cada exit — 4 rompe, 0 pass, 3 aviso no rompe", () => {
  assert.deepEqual(veredictoSaldos({ existe: true, exit: 4 }), { estado: "rotas", rompe: true });
  assert.deepEqual(veredictoSaldos({ existe: true, exit: 0 }), { estado: "pass", rompe: false });
  assert.deepEqual(veredictoSaldos({ existe: true, exit: 3 }), { estado: "aviso", rompe: false });
  assert.deepEqual(veredictoSaldos({ existe: true, exit: 2 }), { estado: "error", rompe: true });
});

// ─── SPEC-F2§B10 — cableado del veredicto `descuadre-explicable` (integración :memory:) ───
// El mes tipificado se PERSISTE, la re-verificación acepta el tipo ESTABLE (residual que cambia ⇒
// ROJO), y `saldos` lo muestra VISIBLE (nunca verde liso). Con anterior=100000, cierre=130000,
// convención deuda: E1.delta = 30000 + Σmov. Σmov=-36000 ⇒ E1.delta=-6000 (falta).
const persisteTipificada = (db, residual) => persistirAsercionDeIngesta(db, {
  institucion: "amex", periodo: "2026-06",
  totales: { verificable: true, saldo_anterior: 100000, saldo_cierre: 130000 },
  convencion: "deuda", origenSha: "sha6", creadaEn: "2026-08-12",
  veredicto: { veredicto: "descuadre-explicable", direccion: "falta", residual_centavos: residual },
});

test("§B10 cableado — persiste el veredicto; residual ESTABLE ⇒ E1 `tipificado` (visible, NO rota, exit 0)", () => {
  const db = dbMigrada();
  const r = persisteTipificada(db, -6000);
  assert.equal(r.tipificada, true);
  const ase = leerAserciones(db);
  assert.equal(ase[0].veredicto_tipo, "descuadre-explicable");
  assert.equal(ase[0].residual_centavos, -6000);
  const mov = [{ institucion: "amex", periodo: "2026-06", suma_centavos: -36000, n: 5 }];
  const filas = evaluarAserciones(ase, mov);
  assert.equal(filas[0].E1.estado, "tipificado", "E1 rota + residual estable ⇒ tipificado, no rota");
  assert.equal(filas[0].E1.direccion, "falta");
  const res = resumirSaldos(filas);
  assert.equal(res.rotas, 0, "un tipificado NO cuenta como rota");
  assert.equal(res.tipificados, 1);
  assert.equal(res.exit, 0, "algo se confirmó ⇒ exit 0, no 4");
  const lineas = lineasSaldos(filas, res).join("\n");
  assert.ok(/E1: tipificado \[descuadre-explicable: falta\]/.test(lineas), "el tipo y la dirección se VEN");
  assert.ok(!/\d+\.\d{2}/.test(lineas), "leak-safe: sin montos por default");
});

// SPEC-F2§B10: re-veredicto relabels an existing assertion and never touches its balances or creates one.
test("§B10 re-veredicto — actualizarVeredictoAsercion rewrites only the verdict columns of an existing assertion", () => {
  const db = dbMigrada();
  upsertAsercion(db, A());
  upsertAsercion(db, A({ periodo: "2026-02" }));
  const columnas = (periodo) => {
    const a = leerAserciones(db).find((x) => x.periodo === periodo);
    return [a.veredicto_tipo, a.veredicto_direccion, a.residual_centavos, a.saldo_anterior_centavos, a.saldo_cierre_centavos];
  };
  const tipo = { institucion: "banco-sintetico", periodo: "2026-01", veredicto_tipo: "descuadre-explicable", veredicto_direccion: "falta", residual_centavos: -30 };
  assert.equal(actualizarVeredictoAsercion(db, tipo), 1);
  assert.deepEqual(columnas("2026-01"), ["descuadre-explicable", "falta", -30, 100000, 123456]);
  assert.deepEqual(columnas("2026-02"), [null, null, null, 100000, 123456], "another month keeps its verdict");
  assert.equal(actualizarVeredictoAsercion(db, { institucion: "banco-sintetico", periodo: "2026-01" }), 1);
  assert.deepEqual(columnas("2026-01"), [null, null, null, 100000, 123456], "an ok verdict clears the three columns");
  assert.equal(actualizarVeredictoAsercion(db, { ...tipo, periodo: "2026-03" }), 0, "no assertion, nothing created");
  assert.equal(leerAserciones(db).length, 2);
});

test("§B10 cableado — E2 ENCADENADA también acepta el tipo estable (salida real 9ª sesión: E2 no re-alarma)", () => {
  const db = dbMigrada();
  // mes previo 05: ok, cierre 100000 (para que E3[06] cuadre: anterior[06]==cierre[05])
  persistirAsercionDeIngesta(db, {
    institucion: "amex", periodo: "2026-05",
    totales: { verificable: true, saldo_anterior: 80000, saldo_cierre: 100000 },
    convencion: "deuda", origenSha: "sha5", creadaEn: "2026-08-12",
  });
  persisteTipificada(db, -6000); // 06: anterior=100000, cierre=130000, residual -6000
  const mov = [
    { institucion: "amex", periodo: "2026-05", suma_centavos: -20000, n: 3 }, // E1[05] cuadra
    { institucion: "amex", periodo: "2026-06", suma_centavos: -36000, n: 5 },
  ];
  const f06 = evaluarAserciones(leerAserciones(db), mov).find((f) => f.periodo === "2026-06");
  assert.equal(f06.E1.estado, "tipificado");
  assert.equal(f06.E2.estado, "tipificado", "E2 ya NO da rota alarmista sobre un mes tipificado");
  assert.equal(f06.E3.estado, "cuadra");
  assert.equal(resumirSaldos(evaluarAserciones(leerAserciones(db), mov)).rotas, 0);
});

test("§B10 cableado — residual ALMACENADO que ya no coincide (el extract cambió) ⇒ E1 sigue ROJA", () => {
  const db = dbMigrada();
  persisteTipificada(db, -6000);
  const ase = leerAserciones(db);
  const mov = [{ institucion: "amex", periodo: "2026-06", suma_centavos: -40000, n: 5 }]; // E1.delta = -10000 ≠ -6000
  const filas = evaluarAserciones(ase, mov);
  assert.equal(filas[0].E1.estado, "rota", "residual movido bajo un tipo persistido ⇒ ROJO");
  assert.equal(resumirSaldos(filas).exit, 4);
});

test("§B10 cableado (sabotaje-testigo) — SIN veredicto persistido, el mismo descuadre queda ROJA (bloquea)", () => {
  const db = dbMigrada();
  persistirAsercionDeIngesta(db, {
    institucion: "amex", periodo: "2026-06",
    totales: { verificable: true, saldo_anterior: 100000, saldo_cierre: 130000 },
    convencion: "deuda", origenSha: "sha6", creadaEn: "2026-08-12", // sin veredicto
  });
  const filas = evaluarAserciones(leerAserciones(db), [{ institucion: "amex", periodo: "2026-06", suma_centavos: -36000, n: 5 }]);
  assert.equal(filas[0].E1.estado, "rota", "sin veredicto tipificado, un descuadre es rota — no se perdona solo");
});

// ─── PLAN-0087 — asercionSeriaPosible: el predicado COMPARTIDO por el gate del CLI y el persister ───
// UNA sola fuente (§2): si el gate lo computara aparte, gate y persister podrían DIVERGIR y el
// estado entraría sin aserción en silencio — el modo de falla exacto de §B5. El predicado es
// "¿este documento produce una aserción?" = verificable && saldo_cierre != null. JAMÁS "¿cuadra?".
test("asercionSeriaPosible — totales NO verificable ⇒ no posible, con el motivo del documento", () => {
  assert.deepEqual(asercionSeriaPosible({ verificable: false, motivo: "tabla-sin-encabezados" }),
    { posible: false, motivo: "tabla-sin-encabezados" });
});
test("asercionSeriaPosible — null / undefined ⇒ no posible [sin-totales]", () => {
  assert.deepEqual(asercionSeriaPosible(null), { posible: false, motivo: "sin-totales" });
  assert.deepEqual(asercionSeriaPosible(undefined), { posible: false, motivo: "sin-totales" });
});
test("asercionSeriaPosible — verificable pero saldo_cierre null ⇒ no posible [sin-saldo-cierre]", () => {
  assert.deepEqual(asercionSeriaPosible({ verificable: true, saldo_cierre: null }),
    { posible: false, motivo: "sin-saldo-cierre" });
});
test("asercionSeriaPosible — verificable con saldo_cierre entero ⇒ posible", () => {
  assert.deepEqual(asercionSeriaPosible({ verificable: true, saldo_cierre: 123456 }), { posible: true });
});
test("★ asercionSeriaPosible NO mira el cuadre — descuadre-explicable con saldo_cierre ⇒ posible", () => {
  // El caso que NO debe bloquearse: 4 de los 8 amex bendecidos NO cuadran por diseño y producen
  // aserción igual. El predicado sólo ve `totales`, JAMÁS `ver.ok` — el gate no es sobre el cuadre.
  assert.deepEqual(asercionSeriaPosible({ verificable: true, saldo_cierre: 987654 }), { posible: true });
});
