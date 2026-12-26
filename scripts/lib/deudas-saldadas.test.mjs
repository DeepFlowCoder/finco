// tanda: rapida
// Pedido del capitán (FINC-106, idea 2; tarea FINC-200): el tablero cuenta las deudas saldadas
// (debía en una foto anterior, hoy debe cero), conserva el orden de avalancha y muestra lo pagado
// de la siguiente. TODO SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { openLedger, insertSnapshotCompleto } from "./ledger.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { seccionDeuda } from "./tablero-hogar-pantalla.mjs";
import { progresoDeDeudas } from "./deudas-saldadas.mjs";
import { avanceDeDeuda } from "./tablero-hogar-saldadas.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const celda = (centavos) => ({ estado: "medido", centavos });
const foto = (tipo, etiqueta, saldo_centavos) => ({ tipo, etiqueta, saldo_centavos });

test("una deuda con saldo en una foto y cero hoy cuenta como saldada", () => {
  const p = progresoDeDeudas({
    excluidas: [{ etiqueta: "Beta sint", tipo: "tarjeta", motivo: "sin-saldo" }],
    filas: [{ entidad: "prestamo", etiqueta: "Familiar sint", saldo: celda(600000) }],
    historial: [foto("tarjeta", "Beta sint", 400000), foto("tarjeta", "Beta sint", 0)],
  });
  assert.equal(p.n_saldadas, 1);
  assert.deepEqual(p.saldadas, [{ etiqueta: "Beta sint", tipo: "tarjeta" }]);
});

test("una tarjeta que nunca tuvo saldo y un saldo a favor no son avance", () => {
  const p = progresoDeDeudas({
    excluidas: [
      { etiqueta: "Nueva sint", tipo: "tarjeta", motivo: "sin-saldo" },
      { etiqueta: "Beta sint", tipo: "tarjeta", motivo: "saldo-a-favor" },
    ],
    filas: [],
    historial: [foto("tarjeta", "Nueva sint", 0), foto("tarjeta", "Beta sint", 400000)],
  });
  assert.equal(p.n_saldadas, 0);
});

test("el historial se cotejó por etiqueta sin distinguir mayúsculas ni el tipo", () => {
  const p = progresoDeDeudas({
    excluidas: [{ etiqueta: "Beta Sint", tipo: "tarjeta", motivo: "sin-saldo" }],
    filas: [],
    historial: [foto("prestamo", "Beta sint", 900000), foto("tarjeta", "beta sint", 400000)],
  });
  assert.equal(p.n_saldadas, 1);
  assert.equal(progresoDeDeudas({ excluidas: [{ etiqueta: "Beta sint", tipo: "tarjeta", motivo: "sin-saldo" }], historial: [foto("prestamo", "Beta sint", 900000)] }).n_saldadas, 0);
});

test("lo pagado de la siguiente es contra el saldo más alto visto, y sin foto no hay porcentaje", () => {
  const filas = [{ entidad: "tarjeta", etiqueta: "Alfa sint", saldo: celda(300000) }];
  const con = progresoDeDeudas({ filas, historial: [foto("tarjeta", "Alfa sint", 1000000), foto("tarjeta", "Alfa sint", 500000)] });
  assert.equal(con.siguiente.pagado_pct, 70);
  const sin = progresoDeDeudas({ filas, historial: [] });
  assert.equal(sin.siguiente.pagado_pct, null);
  assert.equal(sin.siguiente.motivo, "sin-historial");
  const sube = progresoDeDeudas({ filas, historial: [foto("tarjeta", "Alfa sint", 100000)] });
  assert.equal(sube.siguiente.pagado_pct, 0, "una deuda que creció no muestra avance negativo");
});

test("el renglón dice el conteo y el porcentaje; sin montos sólo el conteo", () => {
  const p = progresoDeDeudas({
    excluidas: [{ etiqueta: "Beta sint", tipo: "tarjeta", motivo: "sin-saldo" }],
    filas: [{ entidad: "tarjeta", etiqueta: "Alfa sint", saldo: celda(250000) }, { entidad: "prestamo", etiqueta: "Familiar sint", saldo: celda(600000) }],
    historial: [foto("tarjeta", "Beta sint", 400000), foto("tarjeta", "Alfa sint", 1000000)],
  });
  const con = avanceDeDeuda(p);
  assert.match(con, /1 deuda saldada<\/b> de 3: Beta sint/);
  assert.match(con, /Alfa sint, ya pagaste el <b>75 %<\/b>/);
  const sin = avanceDeDeuda(p, { montos: false });
  assert.match(sin, /1 deuda saldada/);
  assert.doesNotMatch(sin, /%/);
  assert.equal(avanceDeDeuda({ n_saldadas: 0, saldadas: [], n_quedan: 0, siguiente: null }), "");
});

test("en el tablero armado desde el libro: la saldada se cuenta y el orden de pago no cambia", async () => {
  const dir = mkdtempSync(join(tmpdir(), "saldadas-"));
  const db = join(dir, "l.sqlite");
  try {
    await sembrarHogar(db, { raiz: RAIZ });
    const antes = leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, bitacora: join(dir, "a") });
    const ordenAntes = antes.tablero.deuda.orden.filas.map((f) => f.etiqueta);
    assert.equal(antes.tablero.deuda.progreso.n_saldadas, 0);
    const l = openLedger(db);
    insertSnapshotCompleto(l, {
      fecha: "2026-09-29", generado_en: "2026-09-29T12:00:00Z",
      core: { neto_centavos: 0, ingreso_centavos: 0, gasto_centavos: 0, recuperable_centavos: 0, n_transacciones: 0, porCategoria: {} },
      deuda: {
        metodo: "avalancha", politica: "avalancha+prioritaria", completo: true, deuda_centavos: 5000000, a_favor_centavos: 0, n_deudas: 4, n_listos: 0, n_sin_dato: 0,
        trayectoria: [{ etiqueta: "Beta sint", tipo: "tarjeta", estado: "pendiente", saldo_centavos: 400000, posicion: 2, precedida_por: "Alfa sint", motivo: null }],
      },
    });
    l.prepare("UPDATE tarjeta SET saldo_centavos = 0 WHERE etiqueta = ?").run("Beta sint");
    l.close();
    const r = leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, bitacora: join(dir, "a") });
    const t = r.tablero;
    assert.equal(t.deuda.progreso.n_saldadas, 1);
    assert.equal(t.deuda.progreso.saldadas[0].etiqueta, "Beta sint");
    assert.deepEqual(t.deuda.orden.filas.map((f) => f.etiqueta), ordenAntes.filter((e) => e !== "Beta sint"), "quitar la saldada no reordena las demás");
    assert.match(seccionDeuda(t), /1 deuda saldada<\/b> de \d: Beta sint/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
