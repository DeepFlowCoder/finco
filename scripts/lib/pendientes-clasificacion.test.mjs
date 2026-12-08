import { test } from "node:test";
import assert from "node:assert/strict";
import { pendientesDeClasificacion } from "./pendientes-clasificacion.mjs";

const fila = (mes, institucion, categoria = "sin-categoria") => ({ fecha: `${mes}-04`, institucion, categoria,
  ref: "REFERENCIA PRIVADA", descripcion: "DESCRIPCIÓN PRIVADA", monto_centavos: -1 });
const contar = (filas) => pendientesDeClasificacion({ filas, sinCategoria: "sin-categoria" });

test("PP1: conteos por mes e institución, sin identidad de movimiento ni claves de pendiente", () => {
  const filas = [fila("2026-10", "banco-a"), fila("2026-11", "banco-a"),
    fila("2026-11", "banco-a", "gasto.compras"), fila("2026-11", "banco-b")];
  const antes = structuredClone(filas);
  const c = contar(filas);
  assert.equal(c.observados, 4);
  assert.deepEqual(c.meses, [
    { mes: "2026-11", movimientos: 3, sin_categoria: 2, pct: 2 / 3 * 100 },
    { mes: "2026-10", movimientos: 1, sin_categoria: 1, pct: 100 },
  ]);
  assert.deepEqual(c.por_institucion, [
    { institucion: "banco-a", meses: [
      { mes: "2026-11", movimientos: 2, sin_categoria: 1, pct: 50 },
      { mes: "2026-10", movimientos: 1, sin_categoria: 1, pct: 100 },
    ] },
    { institucion: "banco-b", meses: [{ mes: "2026-11", movimientos: 1, sin_categoria: 1, pct: 100 }] },
  ]);
  assert.deepEqual(contar([...filas].reverse()), c);
  assert.deepEqual(filas, antes);
  assert.doesNotMatch(JSON.stringify(c), /clave|ref|descripcion|centavos|PRIVAD/);
});

test("PP1: ausente es desconocido; vacío es observado sin movimientos; categoría conocida es cero", () => {
  assert.equal(contar(null), null);
  assert.equal(pendientesDeClasificacion(), null);
  assert.equal(pendientesDeClasificacion({ filas: [] }), null);
  assert.deepEqual(contar([]), { observados: 0, meses: [], por_institucion: [] });
  assert.equal(contar([fila("2026-11", "banco-a", "gasto.compras")]).meses[0].sin_categoria, 0);
});
