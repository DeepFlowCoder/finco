// Tests de ledger. Base SINTÉTICA en /tmp, nunca la real.
//
// Existe por un bug concreto, encontrado sobre datos reales el 2026-08-10:
// `borrarEstado` se escribió para `--reingerir`, que corre justo después de ingerir y
// ANTES de categorizar. En ese momento del ciclo ninguna transacción tiene categorización
// y la FK `categorizacion → transaccion` nunca se toca. El supuesto no estaba escrito en
// ningún lado: estaba horneado en QUIÉN la llamaba.
//
// El día que apareció un segundo llamador (`--retirar`, sobre un estado ya categorizado)
// sqlite tiró FOREIGN KEY constraint failed. El ROLLBACK salvó la base — pero el guard
// que hacía falta no era ése: faltaba borrar la capa derivada.
//
// Correr: node --test scripts/lib/ledger.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  openLedger, migrate, insertEstado, insertTransacciones, insertCategorizacion,
  borrarEstado, contarTransacciones, leerTransacciones,
  insertMovimientosFueraDeDetalle, movimientosFueraDeDetalle,
} from "./ledger.mjs";

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");

function ledgerCon(dir, { categorizado }) {
  const db = openLedger(join(dir, "l.sqlite"));
  migrate(db, MIGRATIONS);
  const id = insertEstado(db, {
    institucion: "banco-sintetico", periodo: "2026-01", archivo: "f.csv",
    origen_sha256: "a".repeat(64), formato: "csv", ingerido_en: "2026-01-31T00:00:00Z",
  });
  insertTransacciones(db, id, [
    { fecha: "2026-01-05", descripcion: "COMERCIO UNO", monto_centavos: -1000, moneda: "MXN" },
    { fecha: "2026-01-06", descripcion: "COMERCIO DOS", monto_centavos: -2000, moneda: "MXN" },
  ], "a".repeat(64));
  if (categorizado) {
    for (const t of leerTransacciones(db)) {
      insertCategorizacion(db, t.id, { categoria: "gasto.compras", meta: null, regla: "comercio" });
    }
  }
  return { db, id };
}

test("borrarEstado deja el ledger vacío cuando el estado NO estaba categorizado", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const { db, id } = ledgerCon(dir, { categorizado: false });
    assert.equal(borrarEstado(db, id), 2);
    assert.equal(contarTransacciones(db), 0);
    assert.equal(db.prepare("SELECT COUNT(*) c FROM estado_cuenta").get().c, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("ROJO→VERDE: borrarEstado también borra un estado YA CATEGORIZADO", () => {
  // Éste es el bug. Antes del fix: FOREIGN KEY constraint failed, sobre datos reales.
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const { db, id } = ledgerCon(dir, { categorizado: true });
    assert.equal(db.prepare("SELECT COUNT(*) c FROM categorizacion").get().c, 2);
    assert.equal(borrarEstado(db, id), 2, "no pudo borrar un estado categorizado");
    assert.equal(contarTransacciones(db), 0);
    assert.equal(
      db.prepare("SELECT COUNT(*) c FROM categorizacion").get().c, 0,
      "quedaron categorizaciones huérfanas apuntando a transacciones que ya no existen",
    );
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("borrar UN estado no toca las transacciones ni las categorizaciones del otro", () => {
  // Un DELETE sin el WHERE bien puesto se lleva la capa derivada de todo el ledger, y el
  // conteo de transacciones seguiría bien: la pérdida sólo se vería al recategorizar.
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const { db, id } = ledgerCon(dir, { categorizado: true });
    const id2 = insertEstado(db, {
      institucion: "banco-sintetico", periodo: "2026-02", archivo: "g.csv",
      origen_sha256: "b".repeat(64), formato: "csv", ingerido_en: "2026-02-28T00:00:00Z",
    });
    insertTransacciones(db, id2, [
      { fecha: "2026-02-01", descripcion: "OTRO COMERCIO", monto_centavos: -500, moneda: "MXN" },
    ], "b".repeat(64));
    for (const t of leerTransacciones(db)) {
      insertCategorizacion(db, t.id, { categoria: "gasto.compras", meta: null, regla: "comercio" });
    }

    borrarEstado(db, id);

    assert.equal(contarTransacciones(db), 1, "se llevó puestas transacciones del otro estado");
    assert.equal(
      db.prepare("SELECT COUNT(*) c FROM categorizacion").get().c, 1,
      "se llevó puesta la capa derivada del otro estado — el conteo de transacciones no lo mostraría",
    );
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("borrar un estado que no existe no rompe ni borra de más", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const { db } = ledgerCon(dir, { categorizado: true });
    assert.equal(borrarEstado(db, 9999), 0);
    assert.equal(contarTransacciones(db), 2);
    assert.equal(db.prepare("SELECT COUNT(*) c FROM categorizacion").get().c, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─── SPEC-F2§D1 — EL CAJÓN APARTE en el ledger ───────────────────────────────────────────────

const CAPTURA = {
  ref: "p6:7", pagina: 6, y0: 240, y1: 249,
  texto: "22-ENE-2026 ACLARACION SINTETICA - 30.00",
  importe_centavos: 3000, importe_motivo: null,
  motivo: "fuera-del-detalle-cuadrable",
  clasificacion: "no-establecida", clasificacion_motivo: "mapa-de-columnas-de-otra-tabla",
};

test("§D1 — el renglón fuera del detalle se conserva, y NO en `transaccion`", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const { db, id } = ledgerCon(dir, { categorizado: false });
    assert.equal(insertMovimientosFueraDeDetalle(db, id, [CAPTURA], "2026-02-01T00:00:00Z"), 1);
    // La mitad que hace cuadrar el mes: NO entró a las transacciones, así que no lo suma nadie.
    assert.equal(contarTransacciones(db), 2, "el cajón no engorda el ledger de movimientos");
    // La otra mitad, la que acotar a secas no tenía: se puede encontrar, con su procedencia.
    const [f] = movimientosFueraDeDetalle(db, id);
    assert.equal(f.ref, "p6:7");
    assert.equal(f.texto, CAPTURA.texto, "la fila como se imprimió");
    assert.equal(f.clasificacion, "no-establecida");
    assert.equal(f.institucion, "banco-sintetico", "y se sabe de qué estado salió, sin buscarlo aparte");
    assert.equal(f.periodo, "2026-01");
    assert.ok(f.importe_centavos >= 0, "magnitud, nunca un número con signo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§D1 — la CLASE y la PROCEDENCIA de la magnitud viajan al ledger, no se quedan en memoria", () => {
  // Migración 0023. Un `importe_centavos` a secas dice CUÁNTO y pierde CON QUÉ — la lección que
  // ya partió `reconstruida_importe_por` / `reconstruida_resto_por` en la 0021. Acá las dos
  // procedencias son "el banco dijo dónde está el monto" y "sólo había un candidato", y quien
  // lea la fila mañana tiene derecho a saber cuál le tocó.
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const { db, id } = ledgerCon(dir, { categorizado: false });
    const declarado = {
      ...CAPTURA, ref: "p6:8",
      clasificacion: "registro-de-aclaracion",
      clasificacion_motivo: "encabezado-cargos-no-reconocidos",
      importe_via: "columna-monto",
    };
    assert.equal(insertMovimientosFueraDeDetalle(db, id, [CAPTURA, declarado], "2026-02-01T00:00:00Z"), 2);
    const filas = movimientosFueraDeDetalle(db, id);
    const porRef = Object.fromEntries(filas.map((f) => [f.ref, f]));
    assert.equal(porRef["p6:8"].clasificacion, "registro-de-aclaracion");
    assert.equal(porRef["p6:8"].clasificacion_motivo, "encabezado-cargos-no-reconocidos",
      "la evidencia viaja con la clase: clasificar sin decir con qué es media respuesta");
    assert.equal(porRef["p6:8"].importe_via, "columna-monto");
    // Y una captura SIN procedencia (las anteriores a la 0023, y las que no la pudieron derivar)
    // queda en NULL. NULL es "no se sabe", no un tercer valor del vocabulario.
    assert.equal(porRef["p6:7"].importe_via, null);
    // Sigue sin ser una transacción: clasificarlo no lo mueve de tabla.
    assert.equal(contarTransacciones(db), 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§D1 — re-ingerir el mismo estado no duplica el cajón", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const { db, id } = ledgerCon(dir, { categorizado: false });
    insertMovimientosFueraDeDetalle(db, id, [CAPTURA], "2026-02-01T00:00:00Z");
    assert.equal(insertMovimientosFueraDeDetalle(db, id, [CAPTURA], "2026-03-01T00:00:00Z"), 0,
      "UNIQUE(estado_id, ref): la misma fila del mismo estado es la misma fila");
    assert.equal(movimientosFueraDeDetalle(db, id).length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§D1 — ROJO→VERDE: borrarEstado se lleva también el cajón (la FK del segundo llamador)", () => {
  // La lección del docstring de borrarEstado, aplicada ANTES de que la enseñe el incidente: sin
  // el DELETE, este borrado tira FOREIGN KEY constraint failed sobre un ledger real con --retirar.
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const { db, id } = ledgerCon(dir, { categorizado: true });
    insertMovimientosFueraDeDetalle(db, id, [CAPTURA], "2026-02-01T00:00:00Z");
    assert.equal(borrarEstado(db, id), 2);
    assert.equal(movimientosFueraDeDetalle(db).length, 0, "quedó un renglón huérfano apuntando a un estado que ya no existe");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§D1 — borrar UN estado no toca el cajón del otro", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    const { db, id } = ledgerCon(dir, { categorizado: false });
    const id2 = insertEstado(db, {
      institucion: "banco-sintetico", periodo: "2026-02", archivo: "g.csv",
      origen_sha256: "b".repeat(64), formato: "csv", ingerido_en: "2026-02-28T00:00:00Z",
    });
    insertMovimientosFueraDeDetalle(db, id, [CAPTURA], "2026-02-01T00:00:00Z");
    insertMovimientosFueraDeDetalle(db, id2, [{ ...CAPTURA, ref: "p7:3" }], "2026-03-01T00:00:00Z");
    borrarEstado(db, id);
    assert.deepEqual(movimientosFueraDeDetalle(db).map((f) => f.ref), ["p7:3"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
