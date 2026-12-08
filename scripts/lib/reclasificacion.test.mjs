// Tests de reclasificación. Hashes y categorías INVENTADOS, nunca los reales.
//
// Lo que se falsea acá son las cuatro creencias sin las cuales el bucle "corrijo a mano
// y el sistema aprende" se rompe en silencio:
//   1. La clave es `linea_hash`, NO el `id`. Si fuera el id, re-ingerir un estado
//      evaporaría todas las correcciones — y hoy se retiró un estado y se reinsertaron
//      467 filas, así que no es hipotético.
//   2. El override GANA sobre la taxonomía. Si no, corregir no hace nada.
//   3. Un override a una categoría que ya no existe SE PLANTA, no cae a `sin-categoria`.
//      Una corrección que se evapora porque alguien renombró una categoría no se nota
//      hasta que el tablero miente.
//   4. Un override cuya transacción no está en el ledger NO se borra: si ese estado
//      vuelve, la corrección vuelve con él.
// Correr: node --test scripts/lib/reclasificacion.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  storeVacio, indexar, validarOverride, ponerOverride, quitarOverride,
  aplicarOverrides, resumenAprendizaje, categoriasValidas, expandirObjetivos, colaDeMarcado,
} from "./reclasificacion.mjs";

const H = (s) => s.repeat(64).slice(0, 64);
const TAX = {
  sin_categoria: "sin-categoria",
  categorias: [{ id: "gasto.despensa" }, { id: "gasto.compras" }, { id: "ingreso.reembolso" }],
};
const OV = (h, categoria) => ({ linea_hash: H(h), categoria, fecha: "2026-08-10" });

test("store vacío es válido y no rompe el índice", () => {
  assert.deepEqual(indexar(storeVacio()).size, 0);
  assert.deepEqual(indexar(null).size, 0);
  assert.deepEqual(indexar({ overrides: "no soy array" }).size, 0);
});

test("validar: categoría inexistente se rechaza", () => {
  assert.equal(validarOverride(OV("a", "gasto.despensa"), TAX).ok, true);
  assert.deepEqual(validarOverride(OV("a", "gasto.inventada"), TAX).errores, ["categoria-inexistente"]);
  assert.deepEqual(validarOverride({ linea_hash: "corto", categoria: "gasto.despensa" }, TAX).errores, ["linea-hash-invalido"]);
});

test("categoriasValidas incluye el fallback", () => {
  assert.ok(categoriasValidas(TAX).has("sin-categoria"));
});

test("poner es upsert por linea_hash y no muta el store original", () => {
  const s0 = storeVacio();
  const s1 = ponerOverride(s0, OV("a", "gasto.despensa"));
  const s2 = ponerOverride(s1, OV("a", "gasto.compras"));
  assert.equal(s0.overrides.length, 0, "mutó el store original");
  assert.equal(s2.overrides.length, 1, "duplicó en vez de reemplazar");
  assert.equal(s2.overrides[0].categoria, "gasto.compras");
  assert.equal(quitarOverride(s2, H("a")).overrides.length, 0);
});

test("ROJO→VERDE: el override GANA sobre lo que dijo la taxonomía", () => {
  const filas = [{ id: 1, linea_hash: H("a") }, { id: 2, linea_hash: H("b") }];
  const base = new Map([
    [1, { categoria: "gasto.compras", regla: "tienda" }],
    [2, { categoria: "gasto.compras", regla: "tienda" }],
  ]);
  const store = ponerOverride(storeVacio(), OV("a", "gasto.despensa"));
  const r = aplicarOverrides(filas, base, store, TAX);
  assert.equal(r.aplicados, 1);
  assert.equal(r.porId.get(1).categoria, "gasto.despensa", "corregir a mano no hizo nada");
  assert.equal(r.porId.get(1).regla, "manual", "se perdió la trazabilidad de que fue manual");
  assert.equal(r.porId.get(2).categoria, "gasto.compras", "tocó una transacción que nadie corrigió");
});

test("ROJO→VERDE: la clave es linea_hash — los ids cambian al re-ingerir", () => {
  // Mismo hash, id distinto: es lo que pasa cuando se retira un estado y se re-ingiere.
  const store = ponerOverride(storeVacio(), OV("a", "gasto.despensa"));
  const antes = aplicarOverrides([{ id: 1, linea_hash: H("a") }], new Map([[1, { categoria: "gasto.compras" }]]), store, TAX);
  const despues = aplicarOverrides([{ id: 9001, linea_hash: H("a") }], new Map([[9001, { categoria: "gasto.compras" }]]), store, TAX);
  assert.equal(antes.porId.get(1).categoria, "gasto.despensa");
  assert.equal(despues.porId.get(9001).categoria, "gasto.despensa",
    "la corrección se evaporó al re-ingerir: la clave debe ser el hash, no el id");
});

test("ROJO→VERDE: un override a una categoría que ya no existe se DENUNCIA, no se traga", () => {
  const store = ponerOverride(storeVacio(), OV("a", "gasto.categoria-borrada"));
  const r = aplicarOverrides([{ id: 1, linea_hash: H("a") }], new Map([[1, { categoria: "gasto.compras" }]]), store, TAX);
  assert.equal(r.aplicados, 0);
  assert.equal(r.invalidos.length, 1, "se evaporó una corrección sin que nadie se entere");
  assert.equal(r.porId.get(1).categoria, "gasto.compras", "cayó a otra cosa en vez de dejarla como estaba");
});

test("un override cuya transacción no está en el ledger se conserva y se informa", () => {
  // Pasa cuando se retira un estado. Si esa transacción vuelve, la corrección vuelve.
  const store = ponerOverride(storeVacio(), OV("z", "gasto.despensa"));
  const r = aplicarOverrides([{ id: 1, linea_hash: H("a") }], new Map([[1, { categoria: "gasto.compras" }]]), store, TAX);
  assert.equal(r.aplicados, 0);
  assert.equal(r.noEncontrados.length, 1);
  assert.equal(r.invalidos.length, 0, "un override huérfano no es un override inválido");
});

test("resumenAprendizaje ordena por cuántas veces corregiste hacia esa categoría", () => {
  let s = storeVacio();
  s = ponerOverride(s, OV("a", "gasto.despensa"));
  s = ponerOverride(s, OV("b", "gasto.despensa"));
  s = ponerOverride(s, OV("c", "gasto.compras"));
  assert.deepEqual(resumenAprendizaje(s), [
    { categoria: "gasto.despensa", n: 2 },
    { categoria: "gasto.compras", n: 1 },
  ]);
});

// ---------------------------------------------------------------- marcar en lote (gasto.boda)
const TAXM = {
  sin_categoria: "sin-categoria",
  categorias: [
    { id: "gasto.efectivo", tipo: "gasto", lado: "cargo" },
    { id: "gasto.compras", tipo: "gasto", lado: "cargo" },
    { id: "gasto.boda", tipo: "gasto", lado: "cargo", solo_override: true },
    { id: "mecanica.traspaso-propio", tipo: "mecanica", lado: "ambos" },
    { id: "ingreso.transferencia", tipo: "ingreso", lado: "abono" },
  ],
};
const FILA = (id, actual, monto, fecha, descripcion = "MOVIMIENTO SINTETICO") =>
  ({ id, actual, monto_centavos: monto, fecha, descripcion, linea_hash: H(String(id % 10)) });

test("§MARCA-1 · `gasto.*` expande por PREFIJO; una entrada que no nombra nada se devuelve, no se traga", () => {
  const r = expandirObjetivos(["sin-categoria", "gasto.*", "gasto.no-existe", "luna.*"], TAXM);
  assert.deepEqual([...r.objetivos].sort(), ["gasto.boda", "gasto.compras", "gasto.efectivo", "sin-categoria"]);
  assert.deepEqual(r.desconocidas, ["gasto.no-existe", "luna.*"]);
  assert.deepEqual([...expandirObjetivos(["mecanica.traspaso-propio"], TAXM).objetivos], ["mecanica.traspaso-propio"]);
});

test("§MARCA-2 · la cola: sólo lo que admite el LADO del destino, dentro de la ventana, sin lo ya marcado, por peso", () => {
  const filas = [
    FILA(1, "sin-categoria", -5000, "2026-01-10"),
    FILA(2, "gasto.efectivo", -90000, "2026-02-03"),
    FILA(3, "ingreso.transferencia", 70000, "2026-02-04"), // un abono: JAMÁS se marca como gasto
    FILA(4, "mecanica.traspaso-propio", 40000, "2026-02-05"), // abono de una mecánica de dos lados
    FILA(5, "gasto.boda", -60000, "2026-02-06"), // ya marcado
    FILA(6, "sin-categoria", -80000, "2026-05-01"), // fuera de la ventana
    FILA(7, "gasto.compras", -1000, "2026-03-31"),
  ];
  const { objetivos } = expandirObjetivos(["sin-categoria", "gasto.*", "mecanica.traspaso-propio", "ingreso.transferencia"], TAXM);
  const c = colaDeMarcado(filas, { destino: "gasto.boda", tax: TAXM, objetivos, desde: "2026-01", hasta: "2026-03" });
  assert.equal(c.ok, true);
  assert.deepEqual(c.cola.map((f) => f.id), [2, 1, 7]);
});

test("§MARCA-3 · --texto ACOTA la cola (sin distinguir mayúsculas); vacío, sin objetivos o destino inexistente se NIEGA", () => {
  const filas = [FILA(1, "sin-categoria", -5000, "2026-01-10", "SPEI ENVIADO PERSONA SINTETICA"), FILA(2, "sin-categoria", -9000, "2026-01-11", "OTRA COSA")];
  const objetivos = new Set(["sin-categoria"]);
  assert.deepEqual(colaDeMarcado(filas, { destino: "gasto.boda", tax: TAXM, objetivos, texto: "persona sintetica" }).cola.map((f) => f.id), [1]);
  assert.equal(colaDeMarcado(filas, { destino: "gasto.boda", tax: TAXM, objetivos, texto: "  " }).motivo, "texto-vacio");
  assert.equal(colaDeMarcado(filas, { destino: "gasto.boda", tax: TAXM, objetivos: new Set() }).motivo, "sin-objetivos");
  assert.equal(colaDeMarcado(filas, { destino: "gasto.luna", tax: TAXM, objetivos }).motivo, "destino-inexistente");
  // Un importe cero no es ni cargo ni abono: no entra a la cola de nadie.
  assert.deepEqual(colaDeMarcado([FILA(9, "sin-categoria", 0, "2026-01-01")], { destino: "gasto.boda", tax: TAXM, objetivos }).cola, []);
});
