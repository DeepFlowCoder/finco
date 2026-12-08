// Tests de dedup-estados — SPEC-F2§B2. Dedup en cascada, nivel 2 (difuso). Fixtures
// sintéticas, :memory:. Correr: node --test scripts/lib/dedup-estados.test.mjs
//
// SABOTAJE (verificado en disco): neutralizar el guard para que NUNCA rechace ("todo pasa" —
// p.ej. subir el umbral por encima de 1) ⇒ §B2.1 ROJO (el 100% de traslape se ingiere).
//
// §B2-DESFASE (enmienda 2026-09-19): la llave dejó de ser exacta en la FECHA y el traslape
// dejó de ser un punto. Los tests de abajo cubren el desfase medido y la NEGATIVA por
// indeterminación. TODAS las cifras acá son SINTÉTICAS: montos inventados de cinco dígitos y
// un mes sintético — la fila del hallazgo se reproduce por su FORMA (desfase de dos días
// sobre la llave), jamás por su importe.

import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { traslapeDifuso, evaluarDedupDifuso, decidirTraslape, reporteRechazoDedup, UMBRAL_DUP, TOLERANCIA_DIAS_DUP } from "./dedup-estados.mjs";
import { openLedger, migrate, insertEstado, insertTransacciones, estadosMismoPeriodo, contarEntidad } from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "..", "db", "migrations");

// filas al estilo del ledger (fecha, descripcion, monto_centavos, moneda, saldo_centavos)
const fila = (fecha, monto, desc) => ({ fecha, descripcion: desc, monto_centavos: monto, moneda: "MXN", saldo_centavos: null });
const CUATRO = [fila("2026-07-05", -12345, "a"), fila("2026-07-06", -67890, "b"), fila("2026-07-08", -25000, "c"), fila("2026-07-20", 50000, "d")];

// ── Material del §B2-DESFASE ──────────────────────────────────────────────────────────────
// Un mes sintético de 16 filas (la cardinalidad del cruce que midió el hallazgo), montos todos
// distintos e inventados. `corridas(k)` es LA MISMA lectura con las k primeras filas fechadas
// DOS DÍAS después: el desfase estructural entre fecha de operación y fecha de aplicación.
const DIA = (n) => `2026-06-${String(n).padStart(2, "0")}`;
const MES = Array.from({ length: 16 }, (_, i) => fila(DIA(10 + i), -(10000 + i * 111), `m${i}`));
const corridas = (k, dias = 2) => MES.map((r, i) => (i < k ? fila(DIA(10 + i + dias), r.monto_centavos, r.descripcion) : r));

// El traslape EXACTO de antes de la enmienda, escrito acá para poder comparar contra él.
// Es la definición vieja, no una reimplementación de la nueva: mide el canje por álgebra.
function ratioExactoViejo(nuevas, existentes) {
  if (nuevas.length === 0) return 0;
  const bolsa = new Map();
  for (const f of existentes) { const k = `${f.fecha}|${f.monto_centavos}`; bolsa.set(k, (bolsa.get(k) || 0) + 1); }
  let n = 0;
  for (const f of nuevas) { const k = `${f.fecha}|${f.monto_centavos}`; const c = bolsa.get(k) || 0; if (c > 0) { n++; bolsa.set(k, c - 1); } }
  return n / nuevas.length;
}

function contarEstados(db) { return db.prepare("SELECT COUNT(*) c FROM estado_cuenta").get().c; }
function sembrarEstado(db, sha, periodo, filas) {
  const id = insertEstado(db, { institucion: "amex", periodo, archivo: `${sha}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-08-11T00:00:00Z" });
  insertTransacciones(db, id, filas, sha);
  return id;
}

test("traslapeDifuso: intersección MULTICONJUNTO por (fecha, monto)", () => {
  assert.deepEqual(traslapeDifuso(CUATRO, CUATRO), { exactos: 4, casi: 0, indeterminados: 0, m: 4, ratioMin: 1, ratioMax: 1 });
  assert.equal(traslapeDifuso(CUATRO, CUATRO.slice(0, 2)).ratioMin, 0.5);
  // multiconjunto: dos cargos idénticos cuentan como dos, no uno
  const dos = [fila("2026-07-05", -100, "x"), fila("2026-07-05", -100, "x")];
  assert.equal(traslapeDifuso(dos, [fila("2026-07-05", -100, "x")]).exactos, 1); // sólo uno matchea
  assert.equal(traslapeDifuso(dos, dos).exactos, 2);
  assert.deepEqual(traslapeDifuso([], CUATRO), { exactos: 0, casi: 0, indeterminados: 0, m: 0, ratioMin: 0, ratioMax: 0 });
  // sin indeterminados la BANDA es un PUNTO: el traslape de antes sigue adentro, intacto
  const t = traslapeDifuso(CUATRO, CUATRO.slice(0, 2));
  assert.equal(t.ratioMin, t.ratioMax);
});

test("§B2.1 — mismo periodo, sha distinto, 100% traslape ⇒ duplicado-difuso, cero escrituras", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  sembrarEstado(db, "aaaaaaaa11", "2026-07", CUATRO);
  const antes = contarEstados(db);
  assert.equal(antes, 1);
  // llega la re-descarga: MISMO mes, OTRO sha, MISMAS filas
  const existentes = estadosMismoPeriodo(db, "amex", "2026-07", "bbbbbbbb22");
  const dd = evaluarDedupDifuso(CUATRO, existentes, UMBRAL_DUP);
  assert.equal(dd.decision, "duplicado-difuso");
  assert.equal(dd.peor.exactos, 4);
  assert.equal(dd.peor.m, 4);
  // el CLI sale ANTES de insertar ⇒ el conteo no cambia
  assert.equal(contarEstados(db), antes, "un rechazo no puede dejar escrituras");
});

test("§B2.2 — mismo periodo, sha distinto, 50% traslape ⇒ variante-detectada, ingesta procede", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  sembrarEstado(db, "aaaaaaaa11", "2026-07", CUATRO);
  const nuevas = [CUATRO[0], CUATRO[1], fila("2026-07-15", -800, "e"), fila("2026-07-18", -900, "f")]; // 2 de 4 coinciden
  const dd = evaluarDedupDifuso(nuevas, estadosMismoPeriodo(db, "amex", "2026-07", "bbbbbbbb22"), UMBRAL_DUP);
  assert.equal(dd.decision, "variante-detectada");
  assert.equal(dd.peor.ratioMin, 0.5);
  assert.equal(dd.peor.ratioMax, 0.5, "sin indeterminados la banda es un punto: procede sin ambigüedad");
  // procede: el CLI inserta ⇒ dos estados del mismo mes conviven
  sembrarEstado(db, "bbbbbbbb22", "2026-07", nuevas);
  assert.equal(contarEstados(db), 2);
});

test("§B2.3 — periodo distinto ⇒ ni se calcula (no frena la carga de meses nuevos)", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  sembrarEstado(db, "aaaaaaaa11", "2026-07", CUATRO);
  // el nuevo es de 2026-08 aunque traiga filas idénticas: no hay contra qué comparar
  const existentes = estadosMismoPeriodo(db, "amex", "2026-08", "bbbbbbbb22");
  assert.deepEqual(existentes, []);
  const dd = evaluarDedupDifuso(CUATRO, existentes, UMBRAL_DUP);
  assert.equal(dd.decision, "sin-comparacion");
  assert.equal(dd.peor, null);
});

test("§B2.4 — el rechazo NO imprime fechas ni montos, sólo conteos y shas", () => {
  const dd = evaluarDedupDifuso(CUATRO, [{ origen_sha256: "aaaaaaaa11", filas: CUATRO }], UMBRAL_DUP);
  const salida = reporteRechazoDedup({ institucion: "amex", periodo: "2026-07", decision: dd.decision, peor: dd.peor, shaNuevo: "bbbbbbbb22" }).join("\n");
  // ninguna fecha de movimiento ni monto en la salida
  for (const leak of ["2026-07-05", "2026-07-20", "12345", "67890", "50000", "25000"]) {
    assert.ok(!salida.includes(leak), `FUGA: ${leak}`);
  }
  // pero SÍ los conteos y los shas truncados
  assert.ok(salida.includes("exactas=4"));
  assert.ok(salida.includes("de 4"));
  assert.ok(salida.includes("bbbbbbbb"));
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// §B2-DESFASE — la llave se desfasa en DÍAS, y el traslape es una BANDA
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§B2-DESFASE.1 — LA REPRODUCCIÓN: la re-descarga con filas corridas DOS DÍAS se ingería igual", () => {
  // Medido sobre esta misma forma contra la llave EXACTA de antes: 2 filas corridas de 16 dan
  // traslape 14/16 = 0.875 < 0.9 ⇒ `variante-detectada` ⇒ el MISMO mes entra por segunda vez,
  // exit 0. Es el modo de fallo peor del sistema, y es lo que este bloque cierra.
  const nuevas = corridas(2);
  assert.equal(ratioExactoViejo(nuevas, MES), 14 / 16, "la llave vieja sólo veía 14 de 16");
  assert.ok(ratioExactoViejo(nuevas, MES) < UMBRAL_DUP, "y eso la dejaba por debajo del umbral");

  const dd = evaluarDedupDifuso(nuevas, [{ origen_sha256: "aaaaaaaa11", filas: MES }], UMBRAL_DUP);
  assert.equal(dd.decision, "duplicado-difuso", "es la MISMA lectura: tiene que frenarse");
  assert.equal(dd.peor.exactos, 14);
  assert.equal(dd.peor.casi, 2);
  assert.equal(dd.peor.indeterminados, 0);
  assert.equal(dd.peor.ratioMin, 1);
});

test("§B2-DESFASE.2 — la fila del hallazgo (1 de 16, desfase de dos días) CUENTA como traslape", () => {
  // La forma exacta que midió el cruce: 15 concuerdan, UNA lleva el desfase. Con la llave
  // vieja el traslape era 15/16 — por encima del umbral, pero contando mal el hecho.
  const t = traslapeDifuso(corridas(1), MES);
  assert.equal(t.exactos, 15);
  assert.equal(t.casi, 1, "el mismo movimiento fechado dos días después no es una fila nueva");
  assert.equal(t.indeterminados, 0);
  assert.equal(t.m, 16);
  assert.equal(t.ratioMin, 1);
  assert.equal(t.ratioMax, 1);
});

test("§B2-DESFASE.3 — LA NEGATIVA: dos contrapartes posibles ⇒ INDETERMINADO, jamás se elige una", () => {
  // Dos filas existentes del MISMO monto, las dos dentro de la ventana de la fila nueva.
  // No hay forma de saber cuál es: se declara indeterminado y no se cuenta como traslape.
  const existentes = [fila("2026-06-10", -55500, "x"), fila("2026-06-13", -55500, "y")];
  const nuevas = [fila("2026-06-11", -55500, "z")];
  const t = traslapeDifuso(nuevas, existentes);
  assert.equal(t.casi, 0, "un candidato con >1 contraparte NO es un match (lección Q3)");
  assert.equal(t.indeterminados, 1);
  assert.equal(t.ratioMin, 0, "en la lectura más favorable al ingreso, no hay traslape");
  assert.equal(t.ratioMax, 1, "en la más desfavorable, lo hay entero");
  // La banda CRUZA el umbral ⇒ no se decide, y no se decide EN VOZ ALTA.
  assert.equal(decidirTraslape(t, UMBRAL_DUP), "traslape-indeterminado");
});

test("§B2-DESFASE.3b — la ambigüedad también es al revés: dos filas nuevas por una contraparte", () => {
  const existentes = [fila("2026-06-12", -55500, "x")];
  const nuevas = [fila("2026-06-11", -55500, "a"), fila("2026-06-13", -55500, "b")];
  const t = traslapeDifuso(nuevas, existentes);
  assert.equal(t.casi, 0, "la unicidad es MUTUA: una contraparte disputada no casa con ninguna");
  assert.equal(t.indeterminados, 2);
});

test("§B2-DESFASE.4 — el EXACTO gana y CONSUME: no le cede su contraparte al carril cercano", () => {
  // La contraparte del 12 la toma la fila exacta del 12; a la fila del 11 no le queda ninguna.
  const existentes = [fila("2026-06-12", -55500, "x")];
  const nuevas = [fila("2026-06-12", -55500, "a"), fila("2026-06-11", -55500, "b")];
  const t = traslapeDifuso(nuevas, existentes);
  assert.equal(t.exactos, 1);
  assert.equal(t.casi, 0, "el cercano NO puede robarle la contraparte al exacto");
  assert.equal(t.indeterminados, 0, "sin contraparte libre no hay nada que decidir");
});

test("§B2-DESFASE.5 — el MONTO no se afloja NUNCA: un centavo de diferencia ni siquiera es candidato", () => {
  const t = traslapeDifuso([fila("2026-06-11", -55501, "a")], [fila("2026-06-12", -55500, "x")]);
  assert.deepEqual({ e: t.exactos, c: t.casi, i: t.indeterminados }, { e: 0, c: 0, i: 0 },
    "el ensanche es de UNA sola dimensión: la fecha");
});

test("§B2-DESFASE.6 — la ventana tiene borde: fuera de TOLERANCIA_DIAS_DUP no es candidato", () => {
  const dentro = traslapeDifuso([fila(DIA(10 + TOLERANCIA_DIAS_DUP), -55500, "a")], [fila(DIA(10), -55500, "x")]);
  assert.equal(dentro.casi, 1, "el borde está DENTRO");
  const fuera = traslapeDifuso([fila(DIA(11 + TOLERANCIA_DIAS_DUP), -55500, "a")], [fila(DIA(10), -55500, "x")]);
  assert.deepEqual({ c: fuera.casi, i: fuera.indeterminados }, { c: 0, i: 0 }, "un día más y no es candidato");
});

test("§B2-DESFASE.7 — CIEGO no es VERDE: fecha no comparable con contraparte de igual monto ⇒ indeterminado", () => {
  const t = traslapeDifuso([fila("2026-06-31", -55500, "a")], [fila("2026-06-12", -55500, "x")]);
  assert.equal(t.casi, 0);
  assert.equal(t.indeterminados, 1, "no poder comparar la fecha no es poder descartarla");
});

test("§B2-DESFASE.8 — EL CANJE, por álgebra: lo que puede PASAR en silencio sólo ENCOGE", () => {
  // La llave se ensanchó en la fecha; a cambio, el traslape dejó de ser un punto y una banda
  // que CRUZA el umbral rechaza. Consecuencia: ningún caso que la regla vieja frenaba pasa
  // ahora, y `variante-detectada` (lo único que procede) implica que la vieja también procedía.
  const casos = [];
  for (let k = 0; k <= 16; k++) casos.push([corridas(k), MES]);
  for (let k = 0; k <= 8; k++) casos.push([corridas(k).slice(0, 8), MES]);
  casos.push([[fila("2026-06-11", -55500, "z")], [fila("2026-06-10", -55500, "x"), fila("2026-06-13", -55500, "y")]]);
  casos.push([CUATRO, CUATRO]);
  casos.push([CUATRO, []]);

  for (const [nuevas, existentes] of casos) {
    const viejo = ratioExactoViejo(nuevas, existentes);
    const t = traslapeDifuso(nuevas, existentes);
    assert.ok(t.ratioMin >= viejo - 1e-12, "el carril exacto se conserva entero: ratioMin nunca baja del traslape viejo");
    const d = decidirTraslape(t, UMBRAL_DUP);
    if (viejo >= UMBRAL_DUP) assert.notEqual(d, "variante-detectada", "lo que la vieja frenaba, la nueva no lo suelta");
    if (d === "variante-detectada") assert.ok(viejo < UMBRAL_DUP, "lo que procede hoy, procedía antes");
  }
});

test("§B2-DESFASE.9 — ensanchar la tolerancia NUNCA convierte un rechazo en un pase", () => {
  // La propiedad que vuelve al parámetro no-afinable hacia el agujero: más ventana ⇒ más
  // candidatos ⇒ ratioMax no baja ⇒ `variante-detectada` (que exige ratioMax < umbral) sólo
  // puede volverse más raro. Por eso errar ANCHO es errar del lado seguro.
  const pares = [[corridas(2), MES], [corridas(5, 3), MES], [corridas(16, 1), MES],
    [[fila("2026-06-11", -55500, "z")], [fila("2026-06-10", -55500, "x"), fila("2026-06-20", -55500, "y")]]];
  for (const [nuevas, existentes] of pares) {
    let prevMax = -1, procediaAntes = true;
    for (const tol of [0, 1, 2, 3, 4, 5, 6, 10]) {
      const t = traslapeDifuso(nuevas, existentes, tol);
      assert.ok(t.ratioMax >= prevMax - 1e-12, "ratioMax es monótono en la tolerancia");
      prevMax = t.ratioMax;
      const procede = decidirTraslape(t, UMBRAL_DUP) === "variante-detectada";
      assert.ok(procediaAntes || !procede, "una tolerancia mayor no puede devolver un rechazo al camino del pase");
      procediaAntes = procede;
    }
  }
});

test("§B2-DESFASE.10 — los DOS rechazos son leak-safe: conteos y shas, jamás fechas ni montos", () => {
  const casos = [
    traslapeDifuso(corridas(2), MES),                                   // duplicado-difuso
    traslapeDifuso([fila("2026-06-11", -55500, "z")], [fila("2026-06-10", -55500, "x"), fila("2026-06-13", -55500, "y")]), // indeterminado
  ];
  for (const t of casos) {
    const decision = decidirTraslape(t, UMBRAL_DUP);
    const salida = reporteRechazoDedup({ institucion: "amex", periodo: "2026-06", decision, peor: { sha: "aaaaaaaa11", ...t }, shaNuevo: "bbbbbbbb22" }).join("\n");
    for (const leak of ["2026-06-10", "2026-06-11", "2026-06-13", "2026-06-25", "55500", "10000", "11655"]) {
      assert.ok(!salida.includes(leak), `FUGA: ${leak} en el rechazo ${decision}`);
    }
    assert.ok(salida.includes(decision), "el rechazo se NOMBRA");
    assert.ok(salida.includes("bbbbbbbb"), "y trae los shas truncados");
  }
});

test("§B2-DESFASE.11 — un mes NUEVO no se frena por el ensanche (el guard sigue acotado al periodo)", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  sembrarEstado(db, "aaaaaaaa11", "2026-06", MES);
  const dd = evaluarDedupDifuso(MES, estadosMismoPeriodo(db, "amex", "2026-07", "bbbbbbbb22"), UMBRAL_DUP);
  assert.equal(dd.decision, "sin-comparacion");
});

test("§B2 — estadosMismoPeriodo excluye el propio sha y sólo trae (fecha, monto)", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  sembrarEstado(db, "aaaaaaaa11", "2026-07", CUATRO);
  // excluyendo su propio sha ⇒ vacío (no se compara contra sí mismo)
  assert.deepEqual(estadosMismoPeriodo(db, "amex", "2026-07", "aaaaaaaa11"), []);
  const otros = estadosMismoPeriodo(db, "amex", "2026-07", "zzz");
  assert.equal(otros.length, 1);
  assert.deepEqual(Object.keys(otros[0].filas[0]).sort(), ["fecha", "monto_centavos"]);
});
