// tanda: rapida
// FC-Entry 153: «¿Es su pago?» appears on an incoming transfer whose sender, as the bank prints it, holds every word of
// exactly one person's name of the parents' book, accents and case ignored; two who fit, or none, is no card. It asks only
// about transfers of the last 60 days, the captain's choice on the review of the bridge.

import test from "node:test";
import assert from "node:assert/strict";
import { pendientesDelPuente } from "./puente-modelo.mjs";

const vacio = { gastos: new Map(), pagos: new Map() };
const vista = (personas) => ({ libro: "a".repeat(32), personas, pagos: [], gastos: [] });
const entrada = (remitente) => ({ linea_hash: "h1", fecha: "2026-09-25", monto_centavos: 60000, remitente });
const HOY = "2026-10-06";
const quien = (remitente, personas, hoy = HOY) =>
  pendientesDelPuente({ filas: [entrada(remitente)], etiquetas: new Map(), puente: vacio, vista: vista(personas), hoy }).pagos.map((p) => p.persona.nombre);

test("«¿Es su pago?» names the one person whose every name word is in the sender, accents and case ignored", () => {
  assert.deepEqual(quien("BETO EJEMPLO SINT", [{ id: 2, nombre: "Beto" }, { id: 3, nombre: "Carla" }]), ["Beto"]);
  assert.deepEqual(quien("SPEI JOSE PEREZ SINT", [{ id: 2, nombre: "José Pérez" }, { id: 3, nombre: "José Luis" }]), ["José Pérez"]);
});

test("«¿Es su pago?» never guesses: two people who fit, a name only part of a word, or nobody, ask nothing", () => {
  assert.deepEqual(quien("BETO EJEMPLO SINT", [{ id: 2, nombre: "Beto" }, { id: 3, nombre: "Beto Ejemplo" }]), []);
  assert.deepEqual(quien("ROBERTOS SINT", [{ id: 2, nombre: "Beto" }, { id: 3, nombre: "Roberto" }]), []);
  assert.deepEqual(quien("NOMINA EMPRESA SINT", [{ id: 2, nombre: "Beto" }]), []);
});

test("«¿Es su pago?» asks only on money coming in, and only while the parents' book could be read", () => {
  const personas = [{ id: 2, nombre: "Beto" }];
  const cargo = { ...entrada("BETO EJEMPLO SINT"), monto_centavos: -60000 };
  assert.deepEqual(pendientesDelPuente({ filas: [cargo], etiquetas: new Map(), puente: vacio, vista: vista(personas), hoy: HOY }).pagos, []);
  assert.deepEqual(pendientesDelPuente({ filas: [entrada("BETO EJEMPLO SINT")], etiquetas: new Map(), puente: vacio, vista: null, hoy: HOY }).pagos, []);
});

test("«¿Es su pago?» asks about a transfer until it is 60 days old, and after that only to finish a «Sí» cut short", () => {
  // The transfer is dated 2026-09-25: 2026-11-24 is 60 days later, 2026-11-25 is 61.
  assert.deepEqual(quien("BETO EJEMPLO SINT", [{ id: 2, nombre: "Beto" }], "2026-11-24"), ["Beto"]);
  assert.deepEqual(quien("BETO EJEMPLO SINT", [{ id: 2, nombre: "Beto" }], "2026-11-25"), []);
  // A «Sí» cut short before then keeps its card, so the same tap can finish it with its one-use number.
  const cortado = { gastos: new Map(), pagos: new Map([["h1", { linea_hash: "h1", estado: "enviando" }]]) };
  const pendiente = pendientesDelPuente({ filas: [entrada("BETO EJEMPLO SINT")], etiquetas: new Map(), puente: cortado, vista: vista([{ id: 2, nombre: "Beto" }]), hoy: "2026-11-25" });
  assert.deepEqual(pendiente.pagos.map((p) => [p.persona.nombre, p.cortado]), [["Beto", true]]);
});
