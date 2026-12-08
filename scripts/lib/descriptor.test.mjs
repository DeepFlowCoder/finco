// Tests de descriptor: qué del texto de un movimiento es FORMATO del banco y qué NOMBRA algo.
// Descripciones INVENTADAS, nunca las reales.
//
// Correr: node --test scripts/lib/descriptor.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  normalizarSpei, quitarPrefijoDeFecha, textoParaAgrupar, esPalabraDeFormato, MESES, VOCABULARIO_DE_FORMATO,
  INTERMEDIARIOS_DE_PAGO, esIntermediarioDePago, formaDeTraspaso,
} from "./descriptor.mjs";

test("§DESC-1 · las SIETE variantes OCR medidas de SPEI vuelven a ser `spei`, en mayúsculas o minúsculas", () => {
  for (const v of ["SPEI", "SPEl", "SPE|", "SPEIl", "SPEl|", "SPE]", "SPEI|", "spel"]) {
    assert.equal(normalizarSpei(`PAGO TRANSFERENCIA ${v} HORA 10:11:12`), "PAGO TRANSFERENCIA spei HORA 10:11:12", v);
  }
  assert.equal(normalizarSpei("PAGO SPEl, ENVIADO"), "PAGO spei, ENVIADO", "la puntuación final se conserva");
});

test("§DESC-2 · el mapa es CERRADO: sólo una palabra ENTERA de forma `spe`+glifos de la I; nada más se toca", () => {
  // Ninguna de éstas es una lectura de SPEI: una palabra que la contiene, otra letra al final,
  // tres glifos, o `spe` solo. Adivinar acá sería el mapa general letra→dígito que el repo rechaza.
  for (const t of ["SPEIX", "ESPEL", "SPEA", "SPEIII", "SPE", "SPELUNCA", "ASPEI"]) {
    assert.equal(normalizarSpei(`PAGO ${t} UNO`), `PAGO ${t} UNO`, t);
  }
  assert.equal(normalizarSpei("  dos   espacios  "), "  dos   espacios  ", "los separadores originales sobreviven");
  assert.equal(normalizarSpei(null), "");
});

test("§DESC-3 · el `de <mes>` del ARRANQUE (resto de la fecha de amex) se quita; en otro lugar, o sin mes, no", () => {
  assert.equal(quitarPrefijoDeFecha("de marzo ZORVEX MONTERREY"), "ZORVEX MONTERREY");
  assert.equal(quitarPrefijoDeFecha("DE SEPTIEMBRE ZORVEX"), "ZORVEX");
  assert.equal(quitarPrefijoDeFecha("de setiembre ZORVEX"), "ZORVEX");
  assert.equal(quitarPrefijoDeFecha("ZORVEX de marzo"), "ZORVEX de marzo", "sólo en el arranque");
  assert.equal(quitarPrefijoDeFecha("de la paz ZORVEX"), "de la paz ZORVEX", "sin mes no hay prefijo de fecha");
  assert.equal(quitarPrefijoDeFecha("de marzoXYZ ZORVEX"), "de marzoXYZ ZORVEX", "el mes es una palabra entera");
  assert.equal(MESES.length, 13);
});

test("§DESC-4 · textoParaAgrupar compone las dos normalizaciones", () => {
  assert.equal(textoParaAgrupar("de abril PAGO TRANSFERENCIA SPEl HORA"), "PAGO TRANSFERENCIA spei HORA");
});

test("§DESC-5 · el vocabulario de formato: lo MEDIDO está, los meses están, y no hay nombres", () => {
  for (const w of ["spei", "hora", "codi", "pago", "transferencia", "transf", "enero", "diciembre"]) assert.ok(esPalabraDeFormato(w), w);
  assert.ok(esPalabraDeFormato("SPEI"), "no distingue mayúsculas");
  for (const w of ["zorvex", "centinela", "oxxo", "netflix"]) assert.equal(esPalabraDeFormato(w), false, w);
  // Ninguna entrada lleva dígitos ni espacios: son PALABRAS sueltas.
  for (const w of VOCABULARIO_DE_FORMATO) assert.match(w, /^\p{L}+$/u, w);
});

const tax = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "taxonomy.json"), "utf8"));

test("§DESC-6 · formaDeTraspaso reconoce la forma de una mecánica (también la que sólo vale con par), y nada más", () => {
  assert.equal(formaDeTraspaso("DOMICILIACION SERVICIO SINTETICO", tax), "mecanica.pago-deuda");
  assert.equal(formaDeTraspaso("ENLACE ENTRE CUENTAS", tax), "mecanica.traspaso-propio");
  assert.equal(formaDeTraspaso("ZORVEX MONTERREY", tax), null);
});

test("§DESC-7 · la pasarela de pago es formato del banco: se salta para agrupar/proponer; nombres PÚBLICOS, cerrados, sin dígitos ni espacios", () => {
  // Los tres que el encargo cita por nombre, más las demás pasarelas MEDIDAS en el residuo del
  // capitán (nombres públicos, jamás comercios ni personas).
  for (const w of ["paypal", "mercadopago", "clip", "openpay", "payu", "netpay", "conekta", "stripe"]) {
    assert.ok(esIntermediarioDePago(w), w);
    assert.ok(esPalabraDeFormato(w), `la pasarela ${w} se salta como formato`);
    assert.ok(esPalabraDeFormato(w.toUpperCase()), `${w} no distingue mayúsculas`);
  }
  assert.equal(esIntermediarioDePago("zorvex"), false, "un comercio no es pasarela");
  assert.equal(esIntermediarioDePago("paypal2"), false, "la lista es de PALABRAS: un token con dígitos no es la pasarela");
  // La lista es CERRADA y de palabras sueltas (sin dígitos ni espacios), como VOCABULARIO_DE_FORMATO.
  assert.ok(INTERMEDIARIOS_DE_PAGO.size >= 8);
  for (const w of INTERMEDIARIOS_DE_PAGO) assert.match(w, /^\p{L}+$/u, w);
});
