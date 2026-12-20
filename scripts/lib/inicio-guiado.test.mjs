// tanda: rapida
// Guided start (FINC-62, part primer-uso of FINC-48): with no income, no account and no statement the board
// shows ONE panel of three steps, one filled button on the next step and one dashed line per board section.
// Intent: the captain's words «un solo inicio guiado», «exactly one filled button», «never a $0, an empty chart
// axis or fabricated progress», «each finished step replaces its stubs with the real sections».
import { test } from "node:test";
import assert from "node:assert/strict";
import { estadoDelInicio, huecosDelTablero, panelDeInicio } from "./app-local/pantallas/inicio.mjs";
import { countFilledButtons } from "../../tests/herramientas/arnes-reglas.mjs";

test("nothing done: step 1 is next, 0 of 3, all four sections wait", () => {
  const e = estadoDelInicio({ ingresos: 0, cosas: 0, movimientos: 0 });
  assert.equal(e.hechos, 0);
  assert.equal(e.siguiente, 1);
  assert.equal(e.completo, false);
  assert.deepEqual(Object.keys(huecosDelTablero(e)).sort(), ["futuro", "hoy", "mes", "nivel"]);
});

test("the panel has three numbered steps, «0 de 3» and exactly one filled button, on step 1", () => {
  const html = panelDeInicio(estadoDelInicio({}), { donde: "tablero" });
  assert.match(html, /Tu tablero se arma con tres cosas/);
  assert.equal((html.match(/class="ini-paso"/g) ?? []).length, 3);
  assert.match(html, /0 de 3/);
  assert.equal(countFilledButtons(html), 1);
  assert.match(html, /data-paso="1" data-estado="siguiente"/);
  assert.doesNotMatch(html, /\$\s?0|\$0\.00/);
});

test("income done: the next step is 2, the filled button moves, «Nivel de ajuste» is the only section that arrives", () => {
  const e = estadoDelInicio({ ingresos: 1 });
  assert.equal(e.hechos, 1);
  assert.equal(e.siguiente, 2);
  const html = panelDeInicio(e, { donde: "tablero" });
  assert.match(html, /1 de 3/);
  assert.equal(countFilledButtons(html), 1);
  assert.match(html, /data-paso="2" data-estado="siguiente"/);
  assert.deepEqual(Object.keys(huecosDelTablero(e)).sort(), ["futuro", "hoy", "mes"]);
});

test("a statement without income still asks for the income first; all three done leaves no stubs", () => {
  const sinIngreso = estadoDelInicio({ cosas: 2, movimientos: 40 });
  assert.equal(sinIngreso.siguiente, 1);
  assert.deepEqual(Object.keys(huecosDelTablero(sinIngreso)), ["nivel"]);
  const todo = estadoDelInicio({ ingresos: 1, cosas: 1, movimientos: 1 });
  assert.equal(todo.completo, true);
  assert.deepEqual(huecosDelTablero(todo), {});
});

test("«Trae tus datos» appears only where the Mac window can serve its link", () => {
  assert.doesNotMatch(panelDeInicio(estadoDelInicio({}), { donde: "tablero", ventana: false }), /Trae tus datos/);
  assert.match(panelDeInicio(estadoDelInicio({}), { donde: "tablero", ventana: true }), /Trae tus datos/);
});
