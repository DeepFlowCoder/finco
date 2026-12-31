// Intent: the CFO may leave a draft of three acts and nothing else (FC-Entry 116, the task's goal). Fixture: the synthetic advisor
// model. Layer: pure; the disk and the phone are covered by `propuestas-e2e.test.mjs` and `preparados-telefono.test.mjs`.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ACTOS_PREPARABLES, conEstadoPreparado, estadoDePreparado, juzgarPreparado, preparadoIntacto, sellarPreparado, validarPreparado } from "./preparados.mjs";
import { NUNCA_DEL_CFO } from "../cfo-actos.mjs";

const modelo = JSON.parse(readFileSync(fileURLToPath(new URL("../../../tests/fixtures/asesor/modelo-sintetico.json", import.meta.url)), "utf8"));
const HOY = "2031-04-10";
const CLAVE = "k".repeat(40);
const etiquetaDe = (seudonimo) => (seudonimo === "tarjeta A" ? { entidad: "tarjeta", etiqueta: "alias-sintetico-alpha" } : seudonimo === "préstamo 1" ? { entidad: "prestamo", etiqueta: "alias-sintetico-beta" } : null);
const juzgar = (args) => juzgarPreparado(modelo, args, { hoy: HOY, etiquetaDe });

test("the list of acts is closed at three, and none of them is something the CFO never does", () => {
  assert.deepEqual([...ACTOS_PREPARABLES], ["pago-hecho", "gasto-dictado", "tope-de-categoria"]);
  assert.deepEqual(ACTOS_PREPARABLES.filter((a) => NUNCA_DEL_CFO.includes(a)), []);
  assert.deepEqual(juzgar({ acto: "pagar" }), { borrador: null, errores: ["acto-fuera-de-la-lista"] });
  assert.deepEqual(juzgar({ acto: "mover-dinero", monto_pesos: 100 }).errores, ["acto-fuera-de-la-lista"]);
});

test("a payment made: the pseudonym becomes the real label only inside the draft", () => {
  const r = juzgar({ acto: "pago-hecho", deuda: "tarjeta A", tipo: "minimo", fecha: "2031-04-09" });
  assert.deepEqual(r, { borrador: { acto: "pago-hecho", campos: { entidad: "tarjeta", etiqueta: "alias-sintetico-alpha", tipo: "minimo", fecha: "2031-04-09", monto: null } }, errores: [] });
  const otro = juzgar({ acto: "pago-hecho", deuda: "tarjeta A", tipo: "otro", fecha: HOY, monto_pesos: 1234.5 });
  assert.equal(otro.borrador.campos.monto, "1234.50");
});

test("a payment made is refused when it names the real label, a future or old date, or a type that is not that debt's", () => {
  const base = { acto: "pago-hecho", deuda: "tarjeta A", tipo: "minimo", fecha: "2031-04-09" };
  assert.deepEqual(juzgar({ ...base, deuda: "alias-sintetico-alpha" }).errores, ["sujeto-no-generico"]);
  assert.deepEqual(juzgar({ ...base, deuda: "tarjeta Z" }).errores, ["deuda-desconocida"]);
  assert.deepEqual(juzgar({ ...base, fecha: "2031-04-11" }).errores, ["fecha-futura"]);
  assert.deepEqual(juzgar({ ...base, fecha: "2031-01-01" }).errores, ["fecha-antigua"]);
  assert.deepEqual(juzgar({ ...base, fecha: "ayer" }).errores, ["fecha-invalida"]);
  assert.deepEqual(juzgar({ ...base, tipo: "otro" }).errores, ["monto-requerido"]);
  assert.deepEqual(juzgar({ ...base, tipo: "otro", monto_pesos: -5 }).errores, ["monto-invalido"]);
  assert.deepEqual(juzgar({ ...base, deuda: "préstamo 1", tipo: "pngi" }).errores, ["tipo-no-aplica"]);
});

test("a dictated expense starts with its amount, stays short and carries no recognizable sensitive datum", () => {
  assert.deepEqual(juzgar({ acto: "gasto-dictado", linea: "  250   tacos ayer " }).borrador, { acto: "gasto-dictado", campos: { texto: "250 tacos ayer" } });
  assert.deepEqual(juzgar({ acto: "gasto-dictado", linea: "tacos 250" }).errores, ["linea-invalida"]);
  assert.deepEqual(juzgar({ acto: "gasto-dictado", linea: `250 ${"x".repeat(130)}` }).errores, ["linea-invalida"]);
  assert.deepEqual(juzgar({ acto: "gasto-dictado", linea: `250 pago con ${["4111", "1111", "1111", "1111"].join(" ")}` }).errores, ["linea-con-datos"]);
});

test("a category cap is for a spending category of the taxonomy, with an amount", () => {
  const id = modelo.tax.categorias.find((c) => c.id.startsWith("gasto."))?.id;
  assert.deepEqual(juzgar({ acto: "tope-de-categoria", categoria: id, monto_pesos: 1500 }).borrador, { acto: "tope-de-categoria", campos: { op: "poner", categoria: id, monto: "1500.00" } });
  assert.deepEqual(juzgar({ acto: "tope-de-categoria", categoria: "gasto.inventada-xyz", monto_pesos: 1500 }).errores, ["categoria-desconocida"]);
  assert.deepEqual(juzgar({ acto: "tope-de-categoria", categoria: "ingreso.nomina", monto_pesos: 1500 }).errores, ["categoria-desconocida"]);
  assert.deepEqual(juzgar({ acto: "tope-de-categoria", categoria: id }).errores, ["monto-requerido"]);
});

test("a sealed draft stops verifying when its figures or its key change, and re-sealing a new state keeps it valid", () => {
  const p = sellarPreparado({ acto: "gasto-dictado", campos: { texto: "250 tacos" } }, { id: "q-2031-04-10-0001", creado_en: "2031-04-10T09:00:00-06:00", clave: CLAVE });
  assert.equal(validarPreparado(p), null);
  assert.equal(preparadoIntacto(p, CLAVE), true);
  assert.equal(preparadoIntacto({ ...p, campos: { texto: "9250 tacos" } }, CLAVE), false);
  assert.equal(preparadoIntacto(p, "j".repeat(40)), false);
  const abierto = conEstadoPreparado(p, "abierto", CLAVE);
  assert.equal(abierto.estado, "abierto");
  assert.equal(preparadoIntacto(abierto, CLAVE), true);
  assert.equal(preparadoIntacto({ ...abierto, estado: "pendiente" }, CLAVE), false, "a handled draft cannot be put back on the shelf by editing the file");
});

test("a draft waits for two days and then expires by itself", () => {
  const p = sellarPreparado({ acto: "gasto-dictado", campos: { texto: "250 tacos" } }, { id: "q-2031-04-10-0001", creado_en: "2031-04-10T09:00:00-06:00", clave: CLAVE });
  const t0 = Date.parse(p.creado_en);
  assert.equal(estadoDePreparado(p, new Date(t0 + 47 * 3_600_000)), "pendiente");
  assert.equal(estadoDePreparado(p, new Date(t0 + 49 * 3_600_000)), "caducado");
});
