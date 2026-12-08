// Tests de cadena-saldo — la desambiguación de columna-saldo por aritmética de la cadena.
// Fixtures SINTÉTICAS (nunca un PDF real): centavos inventados que modelan cada desenlace.
// Los conteos que se esperan son exactos, no aproximados.

import { test } from "node:test";
import assert from "node:assert/strict";
import { contarCadena, interpretar, UMBRAL_DOMINANCIA } from "./cadena-saldo.mjs";

// Construye filas [movimiento_en_col0, saldo_en_col1] a partir de una serie de saldos: el
// movimiento de cada fila es |saldo[n] − saldo[n-1]|. Modela una cuenta donde el 2º importe
// es el saldo corrido (H_A). La 1ª fila no tiene transición previa: su col0 es un valor mudo.
function filasSaldoEnSegundo(saldos, col0Inicial = 999) {
  return saldos.map((s, i) => (i === 0 ? [col0Inicial, s] : [Math.abs(s - saldos[i - 1]), s]));
}
// Espejo: el saldo va en col0 (H_B).
function filasSaldoEnPrimero(saldos, col1Inicial = 999) {
  return saldos.map((s, i) => (i === 0 ? [s, col1Inicial] : [s, Math.abs(s - saldos[i - 1])]));
}

test("§CAD-1: saldo en el 2º importe (H_A) ⇒ h_a=N, h_b=0, veredicto saldo-segundo-importe", () => {
  const filas = filasSaldoEnSegundo([100000, 150000, 120000, 200000, 175000]);
  const c = contarCadena(filas);
  assert.equal(c.n_transiciones, 4);
  assert.equal(c.h_a, 4);
  assert.equal(c.h_b, 0);
  assert.equal(interpretar(c).veredicto, "saldo-segundo-importe");
});

test("§CAD-2: saldo en el 1º importe (H_B) ⇒ h_b=N, h_a=0, veredicto saldo-primer-importe", () => {
  const filas = filasSaldoEnPrimero([100000, 150000, 120000, 200000, 175000]);
  const c = contarCadena(filas);
  assert.equal(c.n_transiciones, 4);
  assert.equal(c.h_b, 4);
  assert.equal(c.h_a, 0);
  assert.equal(interpretar(c).veredicto, "saldo-primer-importe");
});

test("§CAD-3: TERCER DESENLACE — retiro|depósito SIN saldo corrido ⇒ ninguna (no se fuerza)", () => {
  // Dos columnas independientes (retiro en col0, depósito en col1); no hay cadena en ninguna.
  const filas = [
    [12000, 0],
    [0, 45000],
    [8000, 0],
    [0, 30000],
    [5500, 0],
  ];
  const c = contarCadena(filas);
  assert.equal(c.n_transiciones, 4);
  assert.equal(c.h_a, 0);
  assert.equal(c.h_b, 0);
  assert.equal(interpretar(c).veredicto, "ninguna");
});

test("§CAD-4: transiciones insuficientes ⇒ insuficiente (modela CUENTA CORRIENTE, nunca al azar)", () => {
  // jul: 1 fila ⇒ 0 transiciones
  assert.equal(contarCadena([[100, 200]]).n_transiciones, 0);
  assert.equal(interpretar(contarCadena([[100, 200]])).veredicto, "insuficiente");
  // ene: 2 filas ⇒ 1 transición — por debajo del piso MIN_TRANSICIONES, insuficiente ES correcto
  const dosFilas = filasSaldoEnSegundo([100000, 150000]);
  assert.equal(contarCadena(dosFilas).n_transiciones, 1);
  assert.equal(interpretar(contarCadena(dosFilas)).veredicto, "insuficiente");
  assert.equal(interpretar(contarCadena([])).veredicto, "insuficiente");
});

test("§CAD-5: cadena degenerada (todo cero) ⇒ ambigua, no se elige al azar", () => {
  const filas = [[0, 0], [0, 0], [0, 0]];
  const c = contarCadena(filas);
  assert.equal(c.h_a, 2);
  assert.equal(c.h_b, 2);
  assert.equal(interpretar(c).veredicto, "ambigua");
});

test("§CAD-6: tolerancia de redondeo — un desfase ≤ tol cuenta como coincidencia", () => {
  const filas = filasSaldoEnSegundo([100000, 150000, 120000, 200000, 175000]);
  filas[2][0] += 2; // 2¢ de redondeo en la transición 2
  assert.equal(contarCadena(filas, 0).h_a, 3);   // sin tolerancia, esa transición no cuenta
  assert.equal(contarCadena(filas, 50).h_a, 4);  // con 50¢, sí
});

test("§CAD-7: un glitch de OCR en una fila (23/24) sigue dominando por el umbral", () => {
  const saldos = Array.from({ length: 25 }, (_, i) => 100000 + i * 1000 - (i % 3) * 500);
  const filas = filasSaldoEnSegundo(saldos); // 25 filas = 24 transiciones, modela CAPTACION ene
  filas[10][0] += 777; // rompe UNA transición: la nº 10 (el movimiento de la fila 10)
  const c = contarCadena(filas);
  assert.equal(c.n_transiciones, 24);
  assert.equal(c.h_a, 23);
  assert.equal(c.h_b, 0);
  assert.deepEqual(c.fallos_a, [10]); // ÍNDICE del corte, no el valor — leak-safe y localizado
  assert.ok(c.h_a / c.n_transiciones >= UMBRAL_DOMINANCIA);
  assert.equal(interpretar(c).veredicto, "saldo-segundo-importe");
});

test("§CAD-8: conteos crudos exactos con índices de falla — contarCadena no interpreta, cuenta", () => {
  const filas = filasSaldoEnSegundo([100000, 150000, 120000]);
  const c = contarCadena(filas);
  assert.deepEqual(c, { n_transiciones: 2, h_a: 2, h_b: 0, fallos_a: [], fallos_b: [1, 2] });
});

test("§CAD-9: entrada malformada ⇒ TypeError (fail-closed, no cuenta basura)", () => {
  assert.throws(() => contarCadena("nope"), TypeError);
  assert.throws(() => contarCadena([[1]]), TypeError);
  assert.throws(() => contarCadena([[1, 2, 3]]), TypeError);
  assert.throws(() => contarCadena([[1, NaN]]), TypeError);
});
