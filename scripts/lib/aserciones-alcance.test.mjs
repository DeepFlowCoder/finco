// Tests del TÉRMINO DE ALCANCE pie↔resumen (migración 0030; SPEC-F2§D1/§H1; opción R1-c1 del
// diagnóstico de las aserciones rotas, decisión del capitán 2026-10-05). node:test, fixtures
// SINTÉTICAS, db :memory: siempre. Ningún test lee data/, config/, output/ ni finanzas-datos/.
//
// Correr: node --test scripts/lib/aserciones-alcance.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, rmSync, copyFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate, upsertAsercion, leerAserciones, insertEstado, insertTransacciones, movimientosPorEstado, rellenarAlcanceDeAsercion } from "./ledger.mjs";
import { parsePaginas, extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES } from "./pdf-estado.mjs";
import { adoptarComprasNuevasAMeses } from "./compras-nuevas-a-meses.mjs";
import { alcanceDePieYResumen, payloadDeAsercionDeIngesta, evaluarAserciones, resumirSaldos, lineasSaldos, reproduccionDeAsercion, GLOSA_DE_REPRODUCCION } from "./aserciones.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const MIGRATIONS = join(AQUI, "..", "..", "db", "migrations");
const leer = (n) => parsePaginas(readFileSync(join(FIX, n), "utf8"));

// La fixture del grupo A: identidad del resumen verde, pie con OTRO alcance por los DOS lados, y
// el detalle cuadrando EXACTO contra el pie. D = (170 − 150) − (50 − 60) = 30.00 ⇒ 3000 ¢.
const ALCANCES = "estado-bbva-alcances-del-pie-y-del-resumen.xhtml";
const PERIODO = "2026-01";
function lecturaBBVA(fixture = ALCANCES) {
  const pgs = leer(fixture);
  const r = extraerMovimientos(pgs, { periodo: PERIODO, perfil: PERFILES.bbva });
  const totales = extraerTotales(pgs, PERFILES.bbva);
  return { r, totales, ver: verificarContraTotales(r.filas, totales, 0) };
}
const sumaDe = (filas) => filas.reduce((a, f) => a + f.monto_centavos, 0);
// El residuo de E1 SIN el término, escrito a mano con la ecuación de §A3 (deuda: Δ = −Σ).
const residuoE1 = (t, filas) => t.saldo_cierre - (t.saldo_anterior - sumaDe(filas) + (t.saldo_a_meses ?? 0));

// ─── la función PURA ───

test("§ALC-1 — sobre la fixture: el mes CUADRA contra su pie, la identidad del resumen es verde y D = 3000¢", () => {
  const { r, totales, ver } = lecturaBBVA();
  assert.equal(r.ok, true);
  assert.equal(ver.ok, true, "el detalle cuadra EXACTO contra el pie: el mes entraría `ok`");
  assert.equal(ver.delta_centavos, 0);
  assert.deepEqual(alcanceDePieYResumen(totales, "deuda"), { ok: true, alcance_centavos: 3000 });
});

test("§ALC-2 — r_E1 ≡ D: el residuo de E1 sin el término ES el término (la prueba del diagnóstico, por álgebra)", () => {
  const { r, totales } = lecturaBBVA();
  const d = alcanceDePieYResumen(totales, "deuda").alcance_centavos;
  assert.equal(residuoE1(totales, r.filas), d, "un mes sano de dos bloques: E1 no puede ponerse verde sin D");
  assert.notEqual(d, 0, "CONTROL: el fixture tiene dientes — D distinto de cero");
});

test("§ALC-3 — los DOS lados pesan: el de cargos (intereses sin fila) y el de pagos (abono que el resumen no cuenta)", () => {
  const { totales } = lecturaBBVA();
  // Sólo el lado de cargos: el pie de abonos igual al pago del resumen ⇒ D = 20.00.
  assert.equal(alcanceDePieYResumen({ ...totales, pagos: totales.resumen.pagos }, "deuda").alcance_centavos, 2000);
  // Sólo el lado de pagos: el pie de cargos igual a la Σ de componentes ⇒ D = 10.00.
  const suma = totales.resumen.cargos.reduce((a, b) => a + b, 0);
  assert.equal(alcanceDePieYResumen({ ...totales, cargos: suma }, "deuda").alcance_centavos, 1000);
});

test("§ALC-4 — hsbc (§H1) con la compra nueva ADOPTADA de la tabla A (C3): D también explica E1 al centavo", () => {
  const pgs = leer("estado-hsbc-compra-nueva-a-meses.xhtml");
  const perfil = PERFILES.hsbc;
  const r = extraerMovimientos(pgs, { periodo: PERIODO, perfil });
  const totales = extraerTotales(pgs, perfil);
  const ver = verificarContraTotales(r.filas, totales, 0);
  const adop = adoptarComprasNuevasAMeses({ paginas: pgs, perfil, periodo: PERIODO, extraccion: r, totales, verificacion: ver });
  assert.equal(adop.aplicado, true, "CONTROL: el mes entra por C3, con la compra a meses COMPLETA como fila");
  const d = alcanceDePieYResumen(totales, perfil.convencionSaldo);
  assert.equal(d.ok, true);
  assert.equal(residuoE1(totales, adop.filas), d.alcance_centavos,
    "el pie cuenta la compra entera y el bloque sólo su parcialidad: ésa es la diferencia, y es D");
});

test("§ALC-5 — sin la CLAVE `resumen` NO hay término: amex, débito y santander-crédito quedan como siempre", () => {
  const cuatro = { verificable: true, saldo_anterior: 100000, cargos: 5000, pagos: 1000, saldo_cierre: 104000 };
  assert.deepEqual(alcanceDePieYResumen(cuatro, "deuda"), { ok: false, motivo: "sin-bloque-de-resumen" });
  // santander-crédito (recibo 0146): dos bloques SIN bloque de flujo impreso — fuera de alcance,
  // declarado: no hay D que persistir, y esta función no inventa uno.
  assert.deepEqual(alcanceDePieYResumen({ ...cuatro, operandos_de_dos_bloques: true }, "deuda"),
    { ok: false, motivo: "sin-bloque-de-resumen" });
  assert.deepEqual(alcanceDePieYResumen(null, "deuda"), { ok: false, motivo: "sin-bloque-de-resumen" });
});

test("§ALC-6 — FAIL-CLOSED: ciego, identidad que no cierra, pie incompleto y convención sin bloque NO producen término", () => {
  const { totales } = lecturaBBVA();
  assert.deepEqual(alcanceDePieYResumen({ ...totales, resumen: null }, "deuda"), { ok: false, motivo: "resumen-no-legible" });
  assert.deepEqual(alcanceDePieYResumen(totales, "activo"), { ok: false, motivo: "convencion-sin-bloque-de-flujo" });
  assert.deepEqual(alcanceDePieYResumen(totales, undefined), { ok: false, motivo: "convencion-sin-bloque-de-flujo" });
  const roto = { ...totales.resumen, cargos: [...totales.resumen.cargos.slice(0, -1), 1] };
  assert.deepEqual(alcanceDePieYResumen({ ...totales, resumen: roto }, "deuda"), { ok: false, motivo: "identidad-interna-rota" });
  const noSuman = { ...totales.resumen, saldo_cierre: totales.resumen.saldo_cierre + 1 };
  assert.deepEqual(alcanceDePieYResumen({ ...totales, resumen: noSuman, saldo_cierre: noSuman.saldo_cierre }, "deuda"),
    { ok: false, motivo: "saldos-del-bloque-no-suman" });
  assert.deepEqual(alcanceDePieYResumen({ ...totales, cargos: null }, "deuda"), { ok: false, motivo: "pie-incompleto" });
});

test("§ALC-7 — LA LIGA: si los saldos que la aserción persiste no son los del bloque juzgado, no se elige — no hay término", () => {
  const { totales } = lecturaBBVA();
  const NO_LIGA = { ok: false, motivo: "resumen-no-liga-con-la-asercion" };
  assert.deepEqual(alcanceDePieYResumen({ ...totales, saldo_anterior: totales.saldo_anterior + 1 }, "deuda"), NO_LIGA);
  assert.deepEqual(alcanceDePieYResumen({ ...totales, saldo_cierre: totales.saldo_cierre + 1 }, "deuda"), NO_LIGA);
  assert.deepEqual(alcanceDePieYResumen({ ...totales, saldo_a_meses: 500 }, "deuda"), NO_LIGA);
  // An absent `a_meses` and a zero one read alike, as in the §A3 equations.
  assert.equal(totales.resumen.saldo_a_meses, null, "CONTROL: the fixture prints no deferred line");
  assert.equal(alcanceDePieYResumen({ ...totales, saldo_a_meses: null }, "deuda").ok, true);
  assert.equal(alcanceDePieYResumen({ ...totales, saldo_a_meses: 0 }, "deuda").ok, true);
});

// ─── el PAYLOAD de la ingesta ───

test("§ALC-8 — el término VIAJA con la aserción de ingesta; NULL donde el perfil no declara bloque", () => {
  const { totales } = lecturaBBVA();
  const base = { institucion: "bbva", periodo: PERIODO, convencion: "deuda", origenSha: "f".repeat(64), creadaEn: "2026-02-01T00:00:00Z" };
  const con = payloadDeAsercionDeIngesta({ ...base, totales });
  assert.equal(con.payload.alcance_pie_resumen_centavos, 3000);
  assert.deepEqual(con.alcance, { declarado: true }, "leak-safe: el acuse dice QUE se declaró, jamás cuánto");
  const sin = payloadDeAsercionDeIngesta({ ...base, totales: { verificable: true, saldo_anterior: 1, cargos: 0, pagos: 0, saldo_cierre: 1 } });
  assert.equal(sin.payload.alcance_pie_resumen_centavos, null);
  assert.deepEqual(sin.alcance, { declarado: false, motivo: "sin-bloque-de-resumen" });
});

// ─── la EVALUACIÓN (§A3) ───

const dbMig = () => { const d = openLedger(":memory:"); migrate(d, MIGRATIONS); return d; };
let shaSeq = 0;
// Un mes de la fixture tal como lo deja la ingesta: sus filas en el libro y su aserción con el
// payload de `payloadDeAsercionDeIngesta`. `conAlcance:false` es una aserción de antes de la 0030.
function mesDeLaFixture(db, { periodo = PERIODO, conAlcance = true } = {}) {
  const { r, totales } = lecturaBBVA();
  const sha = String(++shaSeq).padStart(64, "c");
  const estadoId = insertEstado(db, { institucion: "bbva", periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-02-01T00:00:00Z" });
  insertTransacciones(db, estadoId, r.filas, sha);
  const { payload } = payloadDeAsercionDeIngesta({ institucion: "bbva", periodo, totales, convencion: "deuda", origenSha: sha, creadaEn: "2026-02-01T00:00:00Z" });
  upsertAsercion(db, conAlcance ? payload : { ...payload, alcance_pie_resumen_centavos: null });
  return { estadoId, sha, totales };
}
const evaluar = (db) => evaluarAserciones(leerAserciones(db), movimientosPorEstado(db));
const filaDe = (filas, periodo) => filas.find((f) => f.periodo === periodo);

test("§ALC-9 — EL ANTES Y EL DESPUÉS del grupo A: sin el término E1 rota (sobra), con él CUADRA", () => {
  const sin = dbMig();
  mesDeLaFixture(sin, { conAlcance: false });
  const e1Sin = filaDe(evaluar(sin), PERIODO).E1;
  assert.deepEqual(e1Sin, { estado: "rota", direccion: "sobra", delta_centavos: 3000 }, "la rota que el capitán midió, con el libro fiel");
  const con = dbMig();
  mesDeLaFixture(con);
  assert.deepEqual(filaDe(evaluar(con), PERIODO).E1, { estado: "cuadra" });
});

test("§ALC-10 — E2 lleva el término del MISMO mes; E3 NO se toca", () => {
  const db = dbMig();
  // Mes previo sintético que deja el cierre exactamente en el anterior de la fixture ⇒ E3 cuadra.
  const { totales } = lecturaBBVA();
  const shaPrev = "d".repeat(64);
  const idPrev = insertEstado(db, { institucion: "bbva", periodo: "2025-12", archivo: "p.pdf", origen_sha256: shaPrev, formato: "pdf", ingerido_en: "2026-01-01T00:00:00Z" });
  insertTransacciones(db, idPrev, [{ fecha: "2025-12-10", descripcion: "MOV SINTETICO", monto_centavos: -totales.saldo_anterior, moneda: "MXN" }], shaPrev);
  upsertAsercion(db, { institucion: "bbva", periodo: "2025-12", convencion: "deuda", saldo_anterior_centavos: 0,
    saldo_cierre_centavos: totales.saldo_anterior, origen_sha256: shaPrev, fuente: "documento", creada_en: "2026-01-01T00:00:00Z" });
  mesDeLaFixture(db);
  const f = filaDe(evaluar(db), PERIODO);
  assert.deepEqual(f.E2, { estado: "cuadra" });
  assert.deepEqual(f.E3, { estado: "cuadra" });
  // Sin el término: E2 ≡ E1 (con E3 cuadrando son la MISMA rota contada dos veces) y E3 idéntica.
  db.prepare("UPDATE asercion_saldo SET alcance_pie_resumen_centavos = NULL WHERE periodo = ?").run(PERIODO);
  const g = filaDe(evaluar(db), PERIODO);
  assert.deepEqual(g.E2, g.E1);
  assert.deepEqual(g.E3, f.E3, "E3 es una identidad entre DOS documentos: no lleva Δ ni término");
  // Y un término cualquiera tampoco la mueve.
  db.prepare("UPDATE asercion_saldo SET alcance_pie_resumen_centavos = 777 WHERE periodo = ?").run(PERIODO);
  assert.deepEqual(filaDe(evaluar(db), PERIODO).E3, f.E3);
});

test("★ §ALC-11 — NO ES EL RESIDUO DEL 0224: con el término puesto, una fila borrada o editada vuelve a poner E1 en ROJO", () => {
  // El residuo prohibido era una FILA calculada para que la suma cerrara: con él, E1/E2/E3 son
  // tautológicas y ningún cambio del libro las mueve. D sale de dos bloques impresos y no mira las
  // filas, así que E1 sigue midiendo el libro: Δ(filas) == Δ(pie).
  const db = dbMig();
  const { estadoId } = mesDeLaFixture(db);
  assert.equal(filaDe(evaluar(db), PERIODO).E1.estado, "cuadra", "CONTROL: el mes sano cuadra con su término");
  const una = db.prepare("SELECT id, monto_centavos FROM transaccion WHERE estado_id = ? ORDER BY id LIMIT 1").get(estadoId);
  db.prepare("UPDATE transaccion SET monto_centavos = monto_centavos - 100 WHERE id = ?").run(una.id);
  const editada = filaDe(evaluar(db), PERIODO).E1;
  assert.equal(editada.estado, "rota", "una edición de UNA fila se ve");
  assert.equal(editada.delta_centavos, -100, "y su residuo es exactamente la edición: no la absorbe nadie");
  db.prepare("DELETE FROM transaccion WHERE id = ?").run(una.id);
  assert.equal(filaDe(evaluar(db), PERIODO).E1.estado, "rota", "un borrado también");
});

test("§ALC-12 — NULL degrada a la forma de siempre: la evaluación es IDÉNTICA a la de una aserción sin la clave", () => {
  const db = dbMig();
  mesDeLaFixture(db, { conAlcance: false });
  const conNull = evaluar(db);
  const sinClave = evaluarAserciones(leerAserciones(db).map(({ alcance_pie_resumen_centavos, ...a }) => a), movimientosPorEstado(db));
  assert.deepEqual(conNull.map(({ E1, E2, E3 }) => ({ E1, E2, E3 })), sinClave.map(({ E1, E2, E3 }) => ({ E1, E2, E3 })));
  assert.equal(conNull[0].alcance_declarado, false);
});

test("§ALC-13 — la salida dice QUE el mes se evaluó con el término, y es leak-safe (jamás su valor)", () => {
  const db = dbMig();
  mesDeLaFixture(db);
  const filas = evaluar(db);
  const out = lineasSaldos(filas, resumirSaldos(filas), {}).join("\n");
  assert.match(out, /bbva 2026-01 \(deuda, documento, alcance pie↔resumen declarado\)/);
  assert.ok(!out.includes("3000") && !out.includes("30.00"), "el término no se imprime");
  const sin = dbMig();
  mesDeLaFixture(sin, { conAlcance: false });
  const f2 = evaluar(sin);
  assert.match(lineasSaldos(f2, resumirSaldos(f2), {}).join("\n"), /bbva 2026-01 \(deuda, documento\)\n/,
    "sin término, el renglón de siempre, palabra por palabra");
});

// ─── el LEDGER ───

test("§ALC-14 — rellenarAlcanceDeAsercion llena SÓLO el NULL y SÓLO con la huella del documento", () => {
  const db = dbMig();
  const { sha } = mesDeLaFixture(db, { conAlcance: false });
  const k = { institucion: "bbva", periodo: PERIODO };
  assert.equal(rellenarAlcanceDeAsercion(db, { ...k, origen_sha256: "e".repeat(64), alcance_pie_resumen_centavos: 3000 }), 0,
    "otra huella: la aserción es de OTRO documento, no se toca");
  assert.equal(leerAserciones(db)[0].alcance_pie_resumen_centavos, null);
  assert.equal(rellenarAlcanceDeAsercion(db, { ...k, origen_sha256: sha, alcance_pie_resumen_centavos: 3000 }), 1);
  assert.equal(leerAserciones(db)[0].alcance_pie_resumen_centavos, 3000);
  assert.equal(rellenarAlcanceDeAsercion(db, { ...k, origen_sha256: sha, alcance_pie_resumen_centavos: 1 }), 0,
    "un relleno jamás pisa un valor");
  assert.equal(leerAserciones(db)[0].alcance_pie_resumen_centavos, 3000);
  assert.throws(() => rellenarAlcanceDeAsercion(db, { ...k, origen_sha256: sha, alcance_pie_resumen_centavos: null }));
  // Y no tocó ningún saldo.
  const a = leerAserciones(db)[0];
  const { totales } = lecturaBBVA();
  assert.equal(a.saldo_cierre_centavos, totales.saldo_cierre);
  assert.equal(a.saldo_anterior_centavos, totales.saldo_anterior);
});

test("§ALC-15 — una re-ingesta REEMPLAZA el término como a los saldos (el documento manda)", () => {
  const db = dbMig();
  mesDeLaFixture(db);
  const a = leerAserciones(db)[0];
  upsertAsercion(db, { ...a, alcance_pie_resumen_centavos: null });
  assert.equal(leerAserciones(db)[0].alcance_pie_resumen_centavos, null);
});

test("§ALC-16 — leerAserciones sobre un ledger SIN la 0030 degrada a NULL (verificar saldos no migra)", () => {
  const dir = mkdtempSync(join(tmpdir(), "alcance-sin-0030-"));
  try {
    const sin = join(dir, "migraciones");
    mkdirSync(sin);
    for (const f of readdirSync(MIGRATIONS)) if (f.endsWith(".sql") && f < "0030") copyFileSync(join(MIGRATIONS, f), join(sin, f));
    const db = openLedger(":memory:");
    migrate(db, sin);
    upsertAsercionVieja(db);
    const filas = leerAserciones(db);
    assert.equal(filas.length, 1, "no devuelve [] por error");
    assert.equal(filas[0].alcance_pie_resumen_centavos, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
// El INSERT de un esquema viejo: `upsertAsercion` ya nombra la columna nueva.
function upsertAsercionVieja(db) {
  db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_anterior_centavos, saldo_cierre_centavos, origen_sha256, fuente, creada_en)
              VALUES ('bbva', '2026-01', 'deuda', 100, 200, ?, 'documento', '2026-02-01')`).run("a".repeat(64));
}

test("§ALC-17 — reproduccionDeAsercion: la huella y los tres saldos guardados contra lo que el documento declara HOY", () => {
  const { totales } = lecturaBBVA();
  const sha = "f".repeat(64);
  const { payload: a } = payloadDeAsercionDeIngesta({ institucion: "bbva", periodo: PERIODO, totales, convencion: "deuda", origenSha: sha, creadaEn: "x" });
  assert.deepEqual(reproduccionDeAsercion(a, { totales, sha }), { ok: true });
  const motivo = (asercion, t = totales, h = sha) => reproduccionDeAsercion(asercion, { totales: t, sha: h }).motivo;
  assert.equal(motivo(null), "sin-asercion");
  assert.equal(motivo({ ...a, fuente: "backfill" }), "asercion-no-es-de-documento");
  assert.equal(motivo(a, totales, "e".repeat(64)), "sha-distinto");
  assert.equal(motivo({ ...a, saldo_anterior_centavos: a.saldo_anterior_centavos + 1 }), "anterior-no-se-reproduce");
  assert.equal(motivo({ ...a, saldo_cierre_centavos: a.saldo_cierre_centavos - 1 }), "cierre-no-se-reproduce");
  assert.equal(motivo({ ...a, saldo_a_meses_centavos: 7 }), "a-meses-no-se-reproduce");
  // NULL guardado y 0 leído hoy son el MISMO a meses para el verificador; un valor distinto no.
  assert.equal(reproduccionDeAsercion({ ...a, saldo_a_meses_centavos: null }, { totales: { ...totales, saldo_a_meses: 0 }, sha }).ok, true);
  for (const m of ["sin-asercion", "sha-distinto", "cierre-no-se-reproduce"]) assert.ok(GLOSA_DE_REPRODUCCION[m], `glosa de ${m}`);
});
