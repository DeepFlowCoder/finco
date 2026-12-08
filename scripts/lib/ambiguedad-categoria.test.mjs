// Tests de ambiguedad-categoria — node:test, sin deps.
//
// Se usa la taxonomía REAL (`taxonomy.json`, trackeada, sin valores) más taxonomías
// SINTÉTICAS armadas acá para los sabotajes. Las descripciones son inventadas y no salen de
// ningún estado de cuenta: ni un monto, ni un folio, ni un nombre.
//
// Correr: node --test scripts/lib/ambiguedad-categoria.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  REGLAS_AMBIGUAS, motivoDeAmbiguedad, reglaAmbigua, reglasQueCorroboran,
  juzgarMatch, cruceDeAmbiguedad, lineasDeAmbiguedad,
} from "./ambiguedad-categoria.mjs";
import { categorizar, categorizarLista } from "./categorizar.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const TAX = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));

// --- §AMB-1..3 · el cruce contra la taxonomía real ----------------------------------------

test("§AMB-1 · las reglas declaradas ambiguas EXISTEN hoy en taxonomy.json", () => {
  const c = cruceDeAmbiguedad(TAX);
  assert.deepEqual(c.fantasma, [], "una regla declarada ambigua que ya no está en el archivo deja el guard apagado");
  assert.deepEqual(c.sinCorroborador, []);
  assert.ok(c.ok);
  assert.equal(c.declaradas, REGLAS_AMBIGUAS.length);
});

test("§AMB-2 ROJO · si el capitán borra o reescribe la regla, el cruce se pone rojo (fantasma)", () => {
  const sinRetiro = {
    ...TAX,
    categorias: TAX.categorias.map((c) =>
      c.id === "gasto.efectivo" ? { ...c, reglas: c.reglas.filter((r) => r !== "retiro") } : c),
  };
  const c = cruceDeAmbiguedad(sinRetiro);
  assert.equal(c.ok, false);
  assert.deepEqual(c.fantasma, ["gasto.efectivo/retiro"]);
});

test("§AMB-3 ROJO · una categoría cuya ÚNICA regla es la ambigua quedaría inalcanzable", () => {
  // No es un caso de laboratorio: alcanza con que el capitán limpie las otras cuatro reglas de
  // `gasto.efectivo`. Ahí el freno dejaría de ser puntual y la categoría entera desaparecería
  // de los reportes sin que nadie la borrara.
  const soloRetiro = {
    ...TAX,
    categorias: TAX.categorias.map((c) => (c.id === "gasto.efectivo" ? { ...c, reglas: ["retiro"] } : c)),
  };
  const c = cruceDeAmbiguedad(soloRetiro);
  assert.equal(c.ok, false);
  assert.deepEqual(c.sinCorroborador, ["gasto.efectivo"]);
  assert.deepEqual(c.fantasma, []);
});

// --- §AMB-4..7 · el juicio ----------------------------------------------------------------

test("§AMB-4 · LA PARTICIÓN MEDIDA: corroborado entra, no corroborado se FRENA", () => {
  // Corroborado por OTRA regla de su propia categoría (`cajero`, `atm `, `efectivo`,
  // `disposicion de efectivo`): la categoría se sostiene y nada cambia.
  for (const d of ["RETIRO CAJERO AUTOMATICO", "RETIRO DE EFECTIVO", "RETIRO ATM SUCURSAL", "RETIRO DISPOSICION DE EFECTIVO"]) {
    const r = categorizar(d, TAX);
    assert.equal(r.categoria, "gasto.efectivo", `${d} dejó de ser efectivo`);
    assert.equal(r.regla, "retiro");
    assert.equal(r.ambiguo, null);
  }
  // Sin corroborar: la palabra sola no alcanza. Fail-closed CON motivo.
  for (const d of ["APORTACION PLAN PERSONAL DE RETIRO", "RETIRO", "APORTACION VOLUNTARIA RETIRO"]) {
    const r = categorizar(d, TAX);
    assert.equal(r.categoria, TAX.sin_categoria, `${d} se categorizó igual`);
    assert.equal(r.ambiguo, "ambiguo:gasto.efectivo/retiro");
    assert.equal(r.regla, r.ambiguo, "el motivo viaja también en la columna `regla` (trazabilidad, sin migración)");
  }
});

test("§AMB-5 · el freno NO reabre el primer-match-gana: no se lo queda una categoría posterior", () => {
  // `gasto.efectivo` va ANTES que `gasto.tarjeta` y que las de ingreso. Un movimiento frenado
  // no puede terminar clasificado por una regla que nunca ganó: eso sería cambiar el orden
  // semántico del archivo por la puerta de atrás, y el movimiento entraría igual.
  const r = categorizar("RETIRO PARA SU PAGO DE ABONO", TAX);
  assert.equal(r.categoria, TAX.sin_categoria);
  assert.equal(r.ambiguo, "ambiguo:gasto.efectivo/retiro");
  // Y al revés: una categoría ANTERIOR sigue ganando sin que el guard intervenga.
  assert.equal(categorizar("MONTO A DIFERIR RETIRO", TAX).categoria, "mecanica.msi-diferimiento");
});

test("§AMB-6 · dos tokens que nombran lo mismo NO son dos evidencias", () => {
  // Si `cajero` también se declarara ambiguo, `retiro cajero` volvería a ser indecidible.
  // `reglasQueCorroboran` excluye las ambiguas justamente para que la corroboración no se
  // gane por acumulación de sinónimos.
  const corroboran = reglasQueCorroboran("gasto.efectivo", TAX);
  assert.ok(!corroboran.includes("retiro"), "una regla ambigua no puede corroborarse a sí misma");
  assert.ok(corroboran.includes("cajero") && corroboran.includes("efectivo"));
  assert.deepEqual(reglasQueCorroboran("categoria.inexistente", TAX), []);
});

test("§AMB-7 · el juicio sólo mira el par exacto (categoria, regla) declarado", () => {
  assert.equal(reglaAmbigua("gasto.efectivo", "retiro").regla, "retiro");
  assert.equal(reglaAmbigua("gasto.efectivo", "cajero"), null);
  assert.equal(reglaAmbigua("gasto.despensa", "retiro"), null, "el mismo token en otra categoría no está declarado");
  assert.deepEqual(juzgarMatch("RETIRO", "gasto.despensa", "retiro", TAX), { ambiguo: false });
});

// --- §AMB-8..9 · la lista, y lo que tiene que decir ---------------------------------------

test("§AMB-8 · cada entrada declara qué OTRA cosa nombra, qué decide de verdad, y su comando corto", () => {
  const LIMITE_COLUMNAS = 40;  // el mismo de `plan-verificacion.mjs`: su terminal mide ~56
  for (const e of REGLAS_AMBIGUAS) {
    assert.ok(e.tambienNombra && e.loQueDecide && e.declaraEn && e.porque,
      "una regla frenada sin motivo escrito es un bloqueo sin explicación");
    assert.ok(e.comando, "nombrar un bloqueo sin dar la puerta es media herramienta");
    assert.ok(e.comando.length <= LIMITE_COLUMNAS,
      `${e.comando} mide ${e.comando.length} columnas: al pegarlo se parte en dos comandos`);
    assert.equal(motivoDeAmbiguedad(e), `ambiguo:${e.categoria}/${e.regla}`);
  }
  assert.ok(REGLAS_AMBIGUAS.length <= 3,
    "la lista es una afirmación fuerte por entrada: si crece, alguien la está usando como cajón");
});

test("§AMB-9 · las líneas dicen el conteo, la puerta, y que NO se contaron como gasto", () => {
  assert.deepEqual(lineasDeAmbiguedad([]), [], "sin pendientes no se imprime ruido");
  const texto = lineasDeAmbiguedad([
    "ambiguo:gasto.efectivo/retiro",
    "ambiguo:gasto.efectivo/retiro",
  ]).join("\n");
  assert.match(texto, /2 movimiento\(s\) NO se categorizaron/);
  assert.match(texto, /sh ops\/gasto\.sh fijo/);
  assert.match(texto, /quedan pendientes/);
  // Un motivo que ya no tiene entrada declarada se CUENTA igual: callarlo dejaría movimientos
  // frenados sin una sola línea que lo dijera.
  assert.match(lineasDeAmbiguedad(["ambiguo:viejo/token"]).join("\n"), /1 movimiento\(s\) NO se categorizaron/);
});

// --- §AMB-10..11 · la lista completa, y la fuga -------------------------------------------

test("§AMB-10 · categorizarLista cuenta los pendientes DENTRO de sin-categoria, y aparte", () => {
  const filas = [
    { id: 1, descripcion: "RETIRO CAJERO SYNTHETIC", lado: "cargo" },
    { id: 2, descripcion: "APORTACION PLAN PERSONAL DE RETIRO SYNTHETIC", lado: "cargo" },
    { id: 3, descripcion: "ZZZQWERTY SYNTHETIC", lado: "cargo" },
  ];
  const res = categorizarLista(filas, TAX);
  assert.equal(res.categorizadas, 1);
  assert.equal(res.sinCategoria, 2, "el pendiente NO se cuenta como categorizado: la cobertura tiene que decirlo");
  assert.equal(res.ambiguos, 1, "…pero tampoco se confunde con el residuo que ninguna regla reconoció");
  assert.deepEqual(res.porAmbiguedad, { "ambiguo:gasto.efectivo/retiro": 1 });
});

test("FUGA §AMB-11 · de este módulo salen ids, tokens de taxonomy.json y textos fijos", () => {
  const salida = JSON.stringify(REGLAS_AMBIGUAS) + lineasDeAmbiguedad(["ambiguo:gasto.efectivo/retiro"]).join("\n");
  assert.ok(!/\$|\d[\d.,]{2,}/.test(salida), "apareció algo con forma de importe");
  const res = categorizarLista([{ id: 1, descripcion: "APORTACION PLAN PERSONAL DE RETIRO SYNTHETIC", lado: "cargo" }], TAX);
  assert.ok(!JSON.stringify(res.asignaciones).includes("SYNTHETIC"),
    "el motivo del freno no puede arrastrar la descripción que lo disparó");
});
