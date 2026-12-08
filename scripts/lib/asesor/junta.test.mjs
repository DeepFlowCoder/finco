// tanda: rapida
// La junta del CFO (FIC-91, cfo-voz-sobre): el captain pidió que la junta quepa en 8 sobres o menos,
// sin herramienta ni clave nueva, y que la compuerta no cambie.

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { PASOS_DE_LA_JUNTA, HERRAMIENTAS_A_PETICION, META_SOBRES_DE_LA_JUNTA, instruccionesDelCFO, juzgarJunta, llamadasDeLaJunta } from "./junta.mjs";
import { NOMBRES_DE_HERRAMIENTA } from "./herramientas.mjs";
import { MARCA_INSTRUCCIONES_INICIO, MARCA_INSTRUCCIONES_FIN } from "../../asesor.mjs";
import { textoVisible, PALABRAS_QUE_NO_LLEGAN } from "../lenguaje-claro.mjs";

const RAIZ = resolve(import.meta.dirname, "../../..");
const correr = (args) => spawnSync("bash", [join(RAIZ, "ops", "asesor.sh"), ...args], { cwd: RAIZ, encoding: "utf8" });

test("la junta usa sólo las 11 herramientas de hoy, sin repetir, y cabe en la meta", () => {
  assert.deepEqual(juzgarJunta(), []);
  assert.equal(NOMBRES_DE_HERRAMIENTA.length, 11);
  assert.ok(PASOS_DE_LA_JUNTA.length <= META_SOBRES_DE_LA_JUNTA);
  assert.equal(PASOS_DE_LA_JUNTA.length + HERRAMIENTAS_A_PETICION.length, NOMBRES_DE_HERRAMIENTA.length, "cada herramienta está en la junta o a petición");
});

test("las llamadas de la junta salen del mismo guion que las instrucciones", () => {
  const llamadas = llamadasDeLaJunta({ mes: "2031-03", abonoMensualCentavos: 1 });
  assert.deepEqual(llamadas.map(([n]) => n), PASOS_DE_LA_JUNTA.map((p) => p.herramienta));
  const t = instruccionesDelCFO();
  PASOS_DE_LA_JUNTA.forEach((p, i) => assert.ok(t.includes(`${i + 1}. ${p.herramienta} —`), p.herramienta));
});

test("las instrucciones no llevan cifras ni palabras que no llegan a una persona", () => {
  const t = instruccionesDelCFO();
  assert.doesNotMatch(t, /\$\s?\d|\d{4,}/);
  const visible = textoVisible(t);
  for (const { id, patron } of PALABRAS_QUE_NO_LLEGAN) assert.doesNotMatch(visible, patron, id);
});

test("probar junta corre la junta completa, dice los sobres gastados y deja el ledger intacto", () => {
  const r = correr(["probar", "junta"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal((r.stdout.match(/^✓ /gm) ?? []).length, PASOS_DE_LA_JUNTA.length);
  const n = Number(r.stdout.match(/la junta gastó (\d+) sobre/)?.[1]);
  assert.equal(n, PASOS_DE_LA_JUNTA.length);
  assert.ok(n <= META_SOBRES_DE_LA_JUNTA);
  assert.match(r.stdout, /meta: 8 o menos/);
  assert.match(r.stdout, /ledger sintético intacto/);
});

test("conectar imprime las instrucciones del proyecto entre sus marcas", () => {
  const r = correr(["conectar"]);
  assert.equal(r.status, 0, r.stderr);
  const l = r.stdout.split("\n");
  const i = l.indexOf(MARCA_INSTRUCCIONES_INICIO), f = l.indexOf(MARCA_INSTRUCCIONES_FIN);
  assert.ok(i >= 0 && f > i);
  assert.equal(l.slice(i + 1, f).join("\n"), instruccionesDelCFO());
});
