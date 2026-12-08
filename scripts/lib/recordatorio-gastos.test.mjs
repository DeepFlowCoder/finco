// recordatorio-gastos.test — la lista contra el olvido tiene que salir de SU gasto, no de un
// catálogo inventado (SPEC-PL§N1, enmienda 2026-09-06).
//
// Estos tests hacen DOS cosas distintas:
//   · afirman que la lista está atada a `taxonomy.json` y no puede quedarse vieja en silencio;
//   · MIDEN los dos huecos que el encargo suponía, contra el categorizador REAL. Si algún día
//     el capitán agrega esas categorías, el test se pone rojo — que es el momento correcto para
//     volver a mirar esta lista, no un año después.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SUGERIDAS, FUERA_DEL_RECORDATORIO, HUECOS_DE_TAXONOMIA,
  recordatorioDeGastos, cruceDeTaxonomia,
} from "./recordatorio-gastos.mjs";
import { categorizar } from "./categorizar.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TAX = JSON.parse(readFileSync(join(RAIZ, "taxonomy.json"), "utf8"));

test("§N1 · TODA categoría de su taxonomía tiene un juicio: sugerida o fuera con motivo", () => {
  const c = cruceDeTaxonomia(TAX);
  assert.deepEqual(c.sinJuicio, [], "una categoría suya sin juicio se quedaría fuera de la lista en silencio");
  assert.deepEqual(c.fantasma, [], "una entrada de acá que ya no existe sugeriría algo que él dejó de medir");
  assert.ok(c.total >= 31, `defensa contra falso verde: esperaba ≥31 categorías (v4), crucé ${c.total}`);
});

test("§N1 SABOTAJE · una categoría NUEVA en la taxonomía se REPORTA, no se ignora", () => {
  const conNueva = { ...TAX, categorias: [...TAX.categorias, { id: "gasto.inventado-para-el-test", tipo: "gasto", reglas: ["x"] }] };
  const c = cruceDeTaxonomia(conNueva);
  assert.equal(c.ok, false);
  assert.deepEqual(c.sinJuicio, ["gasto.inventado-para-el-test"]);
});

test("§N1 · lo que se sugiere de la taxonomía SALE de la taxonomía (no hay catálogo inventado)", () => {
  const ids = new Set(TAX.categorias.map((x) => x.id));
  const r = recordatorioDeGastos(TAX);
  for (const i of r.items.filter((x) => x.origen === "taxonomia")) {
    assert.ok(ids.has(i.id), `${i.id} no es una categoría suya: la lista se estaría inventando`);
  }
  assert.equal(r.derivadas, Object.keys(SUGERIDAS).length);
  // Y el orden es el del ARCHIVO, que es semántico (primer match gana): re-ordenar acá sería
  // una segunda opinión sobre el mismo archivo.
  const orden = TAX.categorias.map((x) => x.id).filter((id) => SUGERIDAS[id]);
  assert.deepEqual(r.items.filter((x) => x.origen === "taxonomia").map((x) => x.id), orden);
});

test("§N1 · SUGERIR NO ES PREGUNTAR POR TODO: la lista es mucho más corta que la taxonomía", () => {
  // 25 casillas cansan hasta que el formulario se abandona, y entonces no recuerdan nada.
  const r = recordatorioDeGastos(TAX);
  assert.ok(r.items.length <= 10, `la lista creció a ${r.items.length}: deja de ser un recordatorio`);
  assert.ok(r.items.length >= 4, "una lista de menos de cuatro no ayuda a recordar nada");
  assert.ok(Object.keys(FUERA_DEL_RECORDATORIO).length > Object.keys(SUGERIDAS).length,
    "la mayoría de sus categorías NO son gastos fijos: si casi todas lo fueran, el juicio no estaría juzgando");
});

test("§N1 MEDIDO · su taxonomía SIGUE sin ahorro/retiro — pero ya NO se lee como retiro de CAJERO", () => {
  // El capitán dio dos ejemplos y los dos eran huecos. Éste era el peor de los dos: no es que
  // falte la categoría, es que la regla `retiro` de `gasto.efectivo` se quedaba con la frase y
  // su ahorro entraba contabilizado como efectivo gastado.
  //
  // ENMENDADO (guard de ambigüedad): la mitad de arriba se cerró — el match se FRENA y queda
  // pendiente de su declaración, con motivo. ENMENDADO (v4, recibo 0236): NO habrá categoría de
  // ahorro a propósito — el ahorro es `mecanica.traspaso-propio`, no un gasto.
  for (const d of ["APORTACION PLAN PERSONAL DE RETIRO", "PLAN PERSONAL DE RETIRO PPR", "APORTACION VOLUNTARIA RETIRO"]) {
    const r = categorizar(d, TAX);
    assert.equal(r.categoria, TAX.sin_categoria, `${d} volvió a caer en una categoría`);
    assert.equal(r.ambiguo, "ambiguo:gasto.efectivo/retiro", `${d} perdió el motivo del freno`);
  }
  // Lo que sólo dice "ahorro" ni siquiera tiene dónde caer — ahí no hay ni match que frenar.
  for (const d of ["AHORRO VOLUNTARIO AFORE", "AHORRO MENSUAL"]) {
    const r = categorizar(d, TAX);
    assert.equal(r.categoria, TAX.sin_categoria, `${d} ya tiene categoría`);
    assert.equal(r.ambiguo, null, `${d} no matchea ninguna regla: no hay nada que frenar`);
  }
  // Y lo que dice "inversión" es un TRASPASO a una cuenta suya (v4): no es gasto.
  assert.equal(categorizar("INVERSION FONDO", TAX).categoria, "mecanica.traspaso-propio");
  assert.ok(!TAX.categorias.some((c) => /ahorro|retiro|patrimonio/i.test(c.id)),
    "apareció una categoría de ahorro/retiro: la v4 decidió que el ahorro NO es gasto — revisá esta lista");
});

test("§N1 MEDIDO · la v4 CERRÓ el hueco de manutención: ahora tiene categoría y se sugiere desde la taxonomía", () => {
  for (const d of ["MANUTENCION HIJOS", "PENSION ALIMENTICIA"]) {
    assert.equal(categorizar(d, TAX, { lado: "cargo" }).categoria, "gasto.manutencion", `${d} perdió su categoría`);
  }
  assert.ok(!HUECOS_DE_TAXONOMIA.some((h) => /manutenci/i.test(h.texto)), "un hueco cerrado no puede seguir declarado como hueco");
  assert.ok(recordatorioDeGastos(TAX).items.some((i) => i.id === "gasto.manutencion" && i.origen === "taxonomia"));
});

test("§N1 · el hueco que queda ENTRA a la lista, pero DECLARADO como hueco y con su evidencia", () => {
  const r = recordatorioDeGastos(TAX);
  const huecos = r.items.filter((x) => x.origen === "hueco");
  assert.equal(huecos.length, 1);
  assert.equal(r.huecos, 1);
  // Va al final: primero lo que sale de su gasto medido, después lo que no.
  assert.deepEqual(r.items.slice(-1).map((x) => x.origen), ["hueco"]);
  for (const h of HUECOS_DE_TAXONOMIA) {
    assert.ok(h.porque && h.evidencia, "un hueco sin evidencia es una lista genérica con otro nombre");
    assert.match(h.evidencia, /^categorizar\(/, "la evidencia es una MEDICIÓN, no una opinión");
  }
  assert.ok(huecos.some((h) => /retiro/i.test(h.texto)));
});

test("§N1 · sin taxonomía la lista va VACÍA (no cae a un catálogo genérico de emergencia)", () => {
  for (const roto of [null, undefined, {}, { categorias: [] }, { categorias: "x" }]) {
    const r = recordatorioDeGastos(roto);
    assert.equal(r.derivadas, 0, "sin taxonomía no se sugiere nada derivado");
    // Los huecos SÍ sobreviven: son los que el capitán nombró él mismo, no los que salen del archivo.
    assert.equal(r.items.length, HUECOS_DE_TAXONOMIA.length);
  }
});

test("FUGA §N1 · la lista no lleva un solo dato suyo: son textos fijos e ids de categoría", () => {
  const r = recordatorioDeGastos(TAX);
  // Lo que se IMPRIME son los textos y los ids. Ni un dígito y ni un signo de pesos: una cifra
  // ahí sólo podría venir de sus datos, así que la barra es CERO dígitos. (Los conteos del
  // resumen —`derivadas`, `huecos`— son números y no se imprimen: son para el test y el CLI.)
  const impreso = r.items.map((i) => `${i.texto} ${i.id ?? ""}`).join("\n");
  assert.ok(!/\d/.test(impreso), `un número se coló en la lista: ${impreso.match(/.{0,20}\d.{0,20}/)}`);
  assert.ok(!impreso.includes("$"), "ni un signo de pesos");
});
