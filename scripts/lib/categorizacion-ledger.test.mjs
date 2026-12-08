// Tests de categorizacion-ledger — las CUATRO capas compuestas una vez (recibo 0236), y los dos
// lectores del ledger que la alimentan. Ledger SINTÉTICO en un sqlite de descarte.
//
// Correr: node --test scripts/lib/categorizacion-ledger.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  openLedger, migrate, insertEstado, insertTransacciones, leerTransacciones, leerMovimientosParaEstructura,
  convencionesPorInstitucion,
} from "./ledger.mjs";
import { categorizarLedger, coberturaPorLado } from "./categorizacion-ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const DEB = "_cuentas/banco-sintetico/cheques";
const TAR = "banco-sintetico/tarjeta";

// Un mes sintético con UN ejemplar de cada caso que P1 cura (y de los que no debe tocar).
function ledgerSintetico(dir) {
  const db = openLedger(join(dir, "l.sqlite"));
  migrate(db, MIGRATIONS);
  const sha = (c) => c.repeat(64);
  const eD = insertEstado(db, { institucion: DEB, periodo: "2026-03", archivo: "d.pdf", origen_sha256: sha("d"), formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
  const eT = insertEstado(db, { institucion: TAR, periodo: "2026-03", archivo: "t.pdf", origen_sha256: sha("e"), formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
  insertTransacciones(db, eD, [
    { fecha: "2026-03-02", descripcion: "PAGO TRANSFERENCIA SPEI SINTETICO", monto_centavos: -40000, moneda: "MXN" }, // por declarar
    { fecha: "2026-03-03", descripcion: "ABONO TRANSFERENCIA SPEI SINTETICO", monto_centavos: 90000, moneda: "MXN" }, // ingreso
    { fecha: "2026-03-05", descripcion: "RETIRO SIN TARJETA EN ATM SINTETICO", monto_centavos: -111100, moneda: "MXN" }, // tanda (local)
    { fecha: "2026-03-06", descripcion: "RETIRO SIN TARJETA EN ATM SINTETICO", monto_centavos: -7700, moneda: "MXN" }, // efectivo
    { fecha: "2026-03-10", descripcion: "DOMICILIACION PAGO SERVICIO SINTETICO", monto_centavos: -50000, moneda: "MXN" }, // par
    { fecha: "2026-03-12", descripcion: "ABONO SINTETICO INTERESES INVERSION PLAZO", monto_centavos: 300, moneda: "MXN" }, // rendimiento
  ], sha("d"));
  insertTransacciones(db, eT, [
    { fecha: "2026-03-09", descripcion: "SU PAGO GRACIAS SINTETICO", monto_centavos: 50000, moneda: "MXN" },
    { fecha: "2026-03-11", descripcion: "COMERCIO MESES EN AUTOMATICO SINTETICO", monto_centavos: -33333, moneda: "MXN" },
    { fecha: "2026-03-04", descripcion: "SINTETICO MONTO A DIFERIR MESES EN AUTOMATICO", monto_centavos: 100000, moneda: "MXN" },
    { fecha: "2026-03-15", descripcion: "AMAZON MX SINTETICO", monto_centavos: -2500, moneda: "MXN" },
  ], sha("e"));
  const asercion = db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, '2026-03', ?, 0, ?, 'documento', '2026-04-01T00:00:00Z')`);
  asercion.run(DEB, "activo", sha("d"));
  asercion.run(TAR, "deuda", sha("e"));
  return db;
}

function componer(db, extra = {}) {
  const texto = leerTransacciones(db);
  const movimientos = leerMovimientosParaEstructura(db);
  return { movimientos, r: categorizarLedger({ texto, movimientos, tax, convenciones: convencionesPorInstitucion(db), ...extra }) };
}
const catDe = (r, db, descripcionPrefijo, montoSigno = null) => {
  const ids = db.prepare("SELECT id, descripcion, monto_centavos FROM transaccion").all()
    .filter((f) => f.descripcion.startsWith(descripcionPrefijo) && (montoSigno == null || Math.sign(f.monto_centavos) === montoSigno));
  return ids.map((f) => r.asignaciones.find((a) => a.id === f.id));
};

test("§LED-1 · el lector de TEXTO trae el LADO (calculado en SQL) y la institución — y NINGÚN monto", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerSintetico(dir);
    const t = leerTransacciones(db);
    for (const f of t) assert.deepEqual(Object.keys(f).sort(), ["descripcion", "id", "institucion", "lado"], "el lector de texto ganó o perdió una clave");
    assert.deepEqual(t.filter((f) => f.lado === "cargo").length, 6);
    const m = leerMovimientosParaEstructura(db);
    for (const f of m) assert.ok(!("descripcion" in f), "el lector de ESTRUCTURA no lleva descripción");
    assert.equal(convencionesPorInstitucion(db).get(TAR), "deuda");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§LED-2 · las cuatro capas, de punta a punta, sobre el mes sintético", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerSintetico(dir);
    const { r, movimientos } = componer(db);
    const [spei] = catDe(r, db, "PAGO TRANSFERENCIA SPEI");
    assert.equal(spei.categoria, "sin-categoria");
    assert.equal(spei.ladoContradicho, "ingreso.transferencia", "un cargo nunca a ingreso: queda POR DECLARAR");
    assert.equal(catDe(r, db, "ABONO TRANSFERENCIA SPEI")[0].categoria, "ingreso.transferencia");
    assert.deepEqual(catDe(r, db, "RETIRO SIN TARJETA").map((a) => a.categoria), ["gasto.efectivo", "gasto.efectivo"], "sin archivo local, los retiros siguen siendo efectivo");
    assert.equal(catDe(r, db, "DOMICILIACION")[0].categoria, "mecanica.pago-deuda");
    assert.equal(catDe(r, db, "DOMICILIACION")[0].origen, "par");
    assert.equal(catDe(r, db, "ABONO SINTETICO INTERESES")[0].categoria, "ingreso.rendimientos");
    assert.equal(catDe(r, db, "COMERCIO MESES EN AUTOMATICO")[0].categoria, "mecanica.pago-msi");
    assert.equal(catDe(r, db, "AMAZON")[0].categoria, "gasto.compras");
    assert.equal(r.estructura.paresAplicados, 1);
    assert.equal(r.estructura.ligadas, 1);
    // Ningún cargo con categoría de ingreso; ningún abono con categoría de gasto.
    const monto = new Map(movimientos.map((x) => [x.id, x.monto_centavos]));
    for (const a of r.asignaciones) {
      assert.ok(!(monto.get(a.id) < 0 && a.categoria.startsWith("ingreso.")));
      assert.ok(!(monto.get(a.id) > 0 && a.categoria.startsWith("gasto.")));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§LED-3 · ORDEN: la regla local gana a la taxonomía; el override gana a la regla local", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerSintetico(dir);
    const renta = { texto: "sin tarjeta", categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB], importes_centavos: [111100] };
    const { r } = componer(db, { reglasLocales: [renta] });
    const [tanda, otro] = catDe(r, db, "RETIRO SIN TARJETA");
    assert.equal(tanda.categoria, "gasto.vivienda");
    assert.equal(tanda.regla, "local:1");
    assert.equal(otro.categoria, "gasto.efectivo", "un retiro de otro importe sigue siendo efectivo para gastar");
    assert.deepEqual(r.local.capturas, [1]);
    // El override por linea_hash le gana a la regla local.
    const hash = db.prepare("SELECT linea_hash FROM transaccion WHERE monto_centavos = -111100").get().linea_hash;
    const store = { version: 1, overrides: [{ linea_hash: hash, categoria: "gasto.efectivo" }] };
    const r2 = componer(db, { reglasLocales: [renta], store }).r;
    assert.equal(catDe(r2, db, "RETIRO SIN TARJETA")[0].categoria, "gasto.efectivo");
    assert.equal(catDe(r2, db, "RETIRO SIN TARJETA")[0].origen, "manual");
    assert.equal(r2.overrides.aplicados, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§LED-4 · la liquidación (o un finiquito) entra por override a ingreso.extraordinario, nunca por texto", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerSintetico(dir);
    const hash = db.prepare("SELECT linea_hash FROM transaccion WHERE monto_centavos = 90000").get().linea_hash;
    const r = componer(db, { store: { version: 1, overrides: [{ linea_hash: hash, categoria: "ingreso.extraordinario" }] } }).r;
    assert.equal(catDe(r, db, "ABONO TRANSFERENCIA SPEI")[0].categoria, "ingreso.extraordinario");
    assert.equal(r.porCategoria["ingreso.extraordinario"], 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§LED-5 · cobertura por DINERO, por LADO, en porcentaje — y nada más", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerSintetico(dir);
    const { r, movimientos } = componer(db);
    const c = coberturaPorLado(r.asignaciones, movimientos, tax);
    assert.equal(c.cargos.filas, 6);
    assert.equal(c.abonos.filas, 4);
    // Cargos: el SPEI por declarar (40000 de 244633) queda sin categoría.
    assert.equal(c.cargos.pct, Number((((244633 - 40000) / 244633) * 100).toFixed(1)));
    assert.equal(c.abonos.pct, 100);
    assert.deepEqual(coberturaPorLado([], [], tax), { cargos: { filas: 0, pct: null }, abonos: { filas: 0, pct: null } }, "sin datos NO es 0% ni 100%");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("FUGA §LED · la composición devuelve ids, categorías, reglas y conteos — ni descripciones ni montos", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerSintetico(dir);
    const { r } = componer(db, { reglasLocales: [{ texto: "sin tarjeta", categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB], importes_centavos: [111100] }] });
    for (const a of r.asignaciones) assert.deepEqual(Object.keys(a).sort(), ["ambiguo", "categoria", "id", "ladoContradicho", "meta", "origen", "regla"]);
    const s = JSON.stringify(r);
    assert.ok(!s.includes("SINTETICO"), "una descripción salió de la composición");
    assert.ok(!/111100|33333|244633/.test(s), "un importe salió de la composición");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- 2b · VIVIENDA POR TOTAL MENSUAL (recibo 0237) -----------------------------------------
// Tres meses sintéticos: uno que CUADRA (con un retiro extra y una transferencia que una regla por
// importe llamaría mantenimiento), uno AMBIGUO (dos transferencias caben) y uno SIN combinación.
const RET_V = "RETIRO SIN TARJETA EN ATM SINTETICO";
const TRF_V = "PAGO TRANSFERENCIA SPEI SINTETICA";
const VIV = { total_centavos: 900000, tolerancia_centavos: 5000, instituciones: [DEB], texto_retiro: "sin tarjeta", texto_transferencia: "pago transf", min_retiros: 2, max_retiros: 3 };
const RENTA = { texto: "sin tarjeta", categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB], importes_centavos: [400000, 111100] };
const MANTEN = { texto: "pago transf", categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB], importes_centavos: [22200] };

function ledgerVivienda(dir) {
  const db = openLedger(join(dir, "v.sqlite"));
  migrate(db, MIGRATIONS);
  const filas = {
    "2026-01": [[RET_V, -400000, "02"], [RET_V, -400000, "03"], [TRF_V, -99900, "10"], [TRF_V, -22200, "11"], [RET_V, -111100, "25"]],
    "2026-02": [[RET_V, -400000, "02"], [RET_V, -400000, "03"], [TRF_V, -100000, "10"], [TRF_V, -101100, "12"]],
    "2026-03": [[RET_V, -300000, "02"], [RET_V, -300000, "03"], [TRF_V, -100000, "10"]],
  };
  for (const [periodo, fs] of Object.entries(filas)) {
    const sha = (periodo.at(-1)).repeat(64);
    const e = insertEstado(db, { institucion: DEB, periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
    insertTransacciones(db, e, fs.map(([descripcion, monto_centavos, dia], i) => ({ fecha: `${periodo}-${dia}`, descripcion: `${descripcion} ${i}`, monto_centavos, moneda: "MXN" })), sha);
    db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, ?, 'activo', 0, ?, 'documento', '2026-04-01T00:00:00Z')`).run(DEB, periodo, sha);
  }
  return db;
}
const fila = (db, mes, monto) => db.prepare("SELECT id, linea_hash FROM transaccion WHERE fecha LIKE ? AND monto_centavos = ?").all(`${mes}-%`, monto);
const asig = (r, id) => r.asignaciones.find((a) => a.id === id);

test("§VIVL-1 · sin la regla mensual la composición es la de siempre (y lo dice: vivienda null)", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerVivienda(dir);
    const { r: a } = componer(db, { reglasLocales: [RENTA, MANTEN] });
    const { r: b } = componer(db, { reglasLocales: [RENTA, MANTEN], viviendaMensual: null });
    assert.equal(a.vivienda, null);
    assert.deepEqual(a.asignaciones, b.asignaciones);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§VIVL-2 · EN UN MES RESUELTO MANDA ELLA: lo elegido es vivienda, el retiro extra es efectivo y la regla por importe no suma otra pieza", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerVivienda(dir);
    const { r } = componer(db, { reglasLocales: [RENTA, MANTEN], viviendaMensual: VIV });
    const [t1, t2] = fila(db, "2026-01", -400000);
    const [m] = fila(db, "2026-01", -99900);
    for (const x of [t1, t2, m]) assert.deepEqual([asig(r, x.id).categoria, asig(r, x.id).regla, asig(r, x.id).origen], ["gasto.vivienda", "vivienda-mensual", "vivienda-mensual"]);
    const [extra] = fila(db, "2026-01", -111100);
    assert.deepEqual([asig(r, extra.id).categoria, asig(r, extra.id).regla], ["gasto.efectivo", "vivienda-mensual:resto"],
      "la regla por importe lo llamaba renta; el total del mes dice que sobra");
    const [otra] = fila(db, "2026-01", -22200);
    assert.notEqual(asig(r, otra.id).categoria, "gasto.vivienda", "la vivienda del mes ya está entera: la transferencia no elegida vuelve a la taxonomía");
    assert.equal(asig(r, otra.id).categoria, tax.sin_categoria);
    assert.equal(asig(r, otra.id).ladoContradicho, "ingreso.transferencia", "vuelve a lo que la taxonomía dice: POR DECLARAR");
    // Los conteos de las reglas por importe dicen lo que de verdad deciden: renta sólo el mes ambiguo.
    assert.deepEqual(r.local.capturas, [2, 0]);
    const v = r.vivienda;
    assert.deepEqual([v.resueltos, v.ambiguos, v.sinCombinacion, v.aVivienda, v.aEfectivo, v.devueltas], [1, 1, 1, 3, 1, 1]);
    assert.equal(r.porOrigen["vivienda-mensual"], 4);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§VIVL-3 · NEGATIVA: en un mes AMBIGUO o SIN combinación no toca nada — deciden las reglas por importe y la taxonomía, como antes", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerVivienda(dir);
    const { r: sin } = componer(db, { reglasLocales: [RENTA, MANTEN] });
    const { r: con } = componer(db, { reglasLocales: [RENTA, MANTEN], viviendaMensual: VIV });
    const ids = db.prepare("SELECT id FROM transaccion WHERE fecha >= '2026-02'").all().map((x) => x.id);
    for (const id of ids) assert.deepEqual(asig(con, id), asig(sin, id), `el mes no resuelto cambió la fila ${id}`);
    // Y sin reglas por importe, el mes ambiguo NO se vuelve vivienda: sus retiros siguen efectivo.
    const { r: sola } = componer(db, { viviendaMensual: VIV });
    for (const x of fila(db, "2026-02", -400000)) assert.equal(asig(sola, x.id).categoria, "gasto.efectivo");
    assert.deepEqual(sola.vivienda.meses.map((m) => [m.mes, m.estado]), [["2026-01", "resuelto"], ["2026-02", "ambiguo"], ["2026-03", "sin-combinacion"]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§VIVL-4 · TUS HECHOS RESTRINGEN: un override a vivienda resuelve el mes ambiguo; uno a otra categoría o una regla tuya la excluyen", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerVivienda(dir);
    const [b] = fila(db, "2026-02", -101100);
    const store = { version: 1, overrides: [{ linea_hash: b.linea_hash, categoria: "gasto.vivienda" }] };
    const { r } = componer(db, { viviendaMensual: VIV, store });
    assert.deepEqual(r.vivienda.meses.map((m) => m.estado), ["resuelto", "resuelto", "sin-combinacion"]);
    assert.equal(r.vivienda.fijadas, 1);
    for (const x of fila(db, "2026-02", -400000)) assert.equal(asig(r, x.id).regla, "vivienda-mensual");
    assert.equal(asig(r, b.id).regla, "manual", "el override sigue ganando al final");
    // Excluir: el mantenimiento del mes resuelto marcado como otra cosa ⇒ ya no hay combinación.
    const [m] = fila(db, "2026-01", -99900);
    const { r: r2 } = componer(db, { viviendaMensual: VIV, store: { version: 1, overrides: [{ linea_hash: m.linea_hash, categoria: "gasto.comisiones" }] } });
    assert.equal(r2.vivienda.meses[0].estado, "sin-combinacion");
    // Una regla LOCAL tuya que manda una candidata a otra categoría también la excluye.
    const propia = { texto: "spei sintetica", categoria: "mecanica.traspaso-propio", lado: "cargo", instituciones: [DEB], importes_centavos: [100000] };
    const { r: r3 } = componer(db, { reglasLocales: [propia], viviendaMensual: VIV });
    assert.equal(r3.vivienda.meses[1].estado, "resuelto", "sin la excluida, queda una sola transferencia que cabe");
    const [a] = fila(db, "2026-02", -100000);
    assert.equal(asig(r3, a.id).categoria, "mecanica.traspaso-propio");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§VIVL-5 · FUGA: el resumen de la regla mensual lleva estados y conteos — ni ids, ni importes, ni textos", () => {
  const dir = mkdtempSync(join(tmpdir(), "catled-"));
  try {
    const db = ledgerVivienda(dir);
    const { r } = componer(db, { reglasLocales: [RENTA, MANTEN], viviendaMensual: VIV });
    const s = JSON.stringify(r.vivienda);
    assert.ok(!/elegidas|"resto"|"otras"/.test(s), "un id de fila viajó en el resumen");
    assert.ok(!/400000|99900|111100|900000|SINTETIC/.test(s), "un importe o una descripción salió en el resumen");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
