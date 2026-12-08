// Los jueces PUROS del CFO y su bitácora encadenada. Intención: FIC-91, pregunta 2 = lista: sólo dos
// actos, cargar lo que cuadra EXACTO y volver regla lo confirmado CINCO veces sin corregirlo.
// Correr: node --test scripts/lib/cfo-actos.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACTOS_DEL_CFO, ACTO_DESHACER, NUNCA_DEL_CFO, UMBRAL_CONFIRMACIONES, actosConEstado, entradaEncadenada, huellaDeRegla, juzgarCarga,
  loDeshecho, reglasQueElCfoAcepta, verificarCadena,
} from "./cfo-actos.mjs";
import { verificacionDeSimulacion } from "./acuse-ingesta.mjs";
import { propuestasDeCorrecciones } from "./propuestas.mjs";
import { entrenarMemoria } from "./memoria-categoria.mjs";

const tax = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "taxonomy.json"), "utf8"));
const COMERCIOS = ["MONTERREY", "NORTE", "SUR", "CENTRO", "ORIENTE", "PONIENTE"];
const fila = (i, categoria, origen = "manual") => ({ id: i + 1, linea_hash: `${String(i).padStart(2, "0")}`.repeat(8), descripcion: `de marzo ZORVEX ${COMERCIOS[i]}`, lado: "cargo", institucion: "tarjeta", monto_centavos: -10000, fecha: "2026-03-05", categoria, origen });

function juzgar(categorias, store = { overrides: [] }) {
  const filas = categorias.map((c, i) => fila(i, c));
  const filasPorId = new Map(filas.map((f) => [f.id, f]));
  const propuestas = propuestasDeCorrecciones({ filas, filasPorId, reglasLocales: [], tax, hoy: "2026-12-05" });
  return reglasQueElCfoAcepta({ propuestas, filas, filasPorId, store, memoria: entrenarMemoria(filas, tax) });
}

test("la lista de actos es CERRADA: cargar y volver regla; lo que nunca hace no está en ella", () => {
  assert.deepEqual(ACTOS_DEL_CFO, ["cargar", "regla"]);
  assert.equal(NUNCA_DEL_CFO.length, 7);
  for (const nunca of ["pagar", "mover-dinero", "borrar-filas", "instalar-versiones"]) assert.ok(NUNCA_DEL_CFO.includes(nunca) && !ACTOS_DEL_CFO.includes(nunca));
  assert.throws(() => entradaEncadenada(null, { acto: "pagar", ref: {}, inicio: "2026-12-05T10:00:00.000Z" }), /acto-fuera-de-la-lista/);
});

test("carga: sólo «cuadra» pasa; casi cuadra, sin verificar, rechazo, OCR y lo ya deshecho esperan", () => {
  const sim = (verificacion, salio = true) => ({ salio, verificacion });
  assert.deepEqual(juzgarCarga({ via: "pegar", simulacion: sim("cuadra") }), { hace: true, motivo: null });
  assert.deepEqual(juzgarCarga({ via: "pegar", simulacion: sim("descuadre") }), { hace: false, motivo: "casi-cuadra" });
  assert.deepEqual(juzgarCarga({ via: "pegar", simulacion: sim("sin-verificar") }), { hace: false, motivo: "sin-verificar" });
  assert.deepEqual(juzgarCarga({ via: "pegar", simulacion: sim(null) }), { hace: false, motivo: "sin-verificar" });
  assert.deepEqual(juzgarCarga({ via: "pegar", simulacion: sim("cuadra", false) }), { hace: false, motivo: "rechazada" });
  assert.deepEqual(juzgarCarga({ via: "ocr", simulacion: sim("cuadra") }), { hace: false, motivo: "por-ocr" });
  assert.deepEqual(juzgarCarga({ via: "pegar", simulacion: sim("cuadra"), yaDeshecha: true }), { hace: false, motivo: "ya-deshecha" });
});

test("el dry-run de la ingesta se lee de los renglones que de verdad imprime", () => {
  assert.equal(verificacionDeSimulacion("  verificarContraTotales: OK — CUADRA (3 movimientos)"), "cuadra");
  assert.equal(verificacionDeSimulacion("  verificarContraTotales: DESCUADRE (dirección=sobra) — se reporta EXPLICABLE, no se fuerza:"), "descuadre");
  assert.equal(verificacionDeSimulacion("  verificarContraTotales: NO-VERIFICABLE [sin-etiquetas]"), "sin-verificar");
  assert.equal(verificacionDeSimulacion("ingesta-pdf: DRY-RUN — extraería 3 movimiento(s)"), null);
});

test(`regla: ${UMBRAL_CONFIRMACIONES} confirmaciones sin corregir pasan; menos, no`, () => {
  assert.equal(UMBRAL_CONFIRMACIONES, 5);
  const cuatro = juzgar(Array(4).fill("gasto.despensa"));
  assert.deepEqual([cuatro.aceptables.length, cuatro.esperan], [0, [{ id: "c|gasto.despensa|zorvex", motivo: "pocas-confirmaciones" }]]);
  const cinco = juzgar(Array(5).fill("gasto.despensa"));
  assert.deepEqual(cinco.aceptables.map((p) => [p.id, p.regla.texto, p.filas.length]), [["c|gasto.despensa|zorvex", "zorvex", 5]]);
});

test("regla: una corrección a otra categoría, o una elegida contra la sugerencia, la detiene", () => {
  assert.deepEqual(juzgar([...Array(5).fill("gasto.despensa"), "gasto.restaurantes"]).esperan, [{ id: "c|gasto.despensa|zorvex", motivo: "corregida" }]);
  const store = { overrides: [{ linea_hash: fila(2, "x").linea_hash, categoria: "gasto.despensa", nota: "sugerida-cambiada" }] };
  assert.deepEqual(juzgar(Array(5).fill("gasto.despensa"), store).esperan, [{ id: "c|gasto.despensa|zorvex", motivo: "corregida" }]);
});

test("regla: la que el capitán ya deshizo no vuelve", () => {
  const filas = Array(5).fill("gasto.despensa").map((c, i) => fila(i, c));
  const filasPorId = new Map(filas.map((f) => [f.id, f]));
  const propuestas = propuestasDeCorrecciones({ filas, filasPorId, reglasLocales: [], tax, hoy: "2026-12-05" });
  const r = reglasQueElCfoAcepta({ propuestas, filas, filasPorId, store: null, memoria: entrenarMemoria(filas, tax), deshechas: new Set([huellaDeRegla(propuestas[0].regla)]) });
  assert.deepEqual([r.aceptables.length, r.esperan[0].motivo], [0, "ya-deshecha"]);
});

const T = (m) => `2026-12-05T10:0${m}:00.000Z`;
function cadena() {
  const a = entradaEncadenada(null, { acto: "cargar", ref: { institucion: "bbva", periodo: "2026-01", estado: "0123456789abcdef", archivo: "fedcba9876543210" }, inicio: T(1) });
  const b = entradaEncadenada(a, { acto: "regla", ref: { huella: "0123456789abcdef", categoria: "gasto.despensa" }, inicio: T(2) });
  const c = entradaEncadenada(b, { acto: ACTO_DESHACER, por: "capitan", ref: { de: 1 }, inicio: T(3) });
  return [a, b, c];
}
test("bitácora: cada entrada firma a la anterior y cualquier cambio rompe la cadena", () => {
  const e = cadena();
  assert.deepEqual(verificarCadena(e), { ok: true, n: 3 });
  const roto = (i, cambio) => verificarCadena(e.map((x, j) => (j === i ? cambio(x) : x)));
  assert.deepEqual(roto(0, (x) => ({ ...x, ref: { ...x.ref, periodo: "2026-02" } })), { ok: false, n: 1, motivo: "cadena-rota" });
  assert.deepEqual(roto(1, (x) => ({ ...x, por: "capitan" })), { ok: false, n: 2, motivo: "cadena-rota" });
  assert.deepEqual(verificarCadena([e[0], e[2]]), { ok: false, n: 3, motivo: "cadena-rota" });
  assert.equal(verificarCadena([{ ...e[0], acto: "pagar" }]).motivo, "acto-fuera-de-la-lista");
});

test("bitácora: «deshacer» cierra su acto y deja la huella de lo que no se repite", () => {
  const e = cadena();
  assert.deepEqual(actosConEstado(e).map((x) => [x.n, x.estado]), [[1, "deshecho"], [2, "hecho"]]);
  const d = loDeshecho(e);
  assert.deepEqual([[...d.archivos], [...d.reglas]], [["fedcba9876543210"], []]);
});

test("bitácora: lo que el lector rechazaría no se firma (cuenta con espacio, fecha sin Z)", () => {
  const ok = { acto: "cargar", ref: { institucion: "bbva", periodo: "2026-01", estado: "a".repeat(16), archivo: "a".repeat(16) }, inicio: "2026-03-05T10:00:00.000Z" };
  assert.equal(verificarCadena([entradaEncadenada(null, ok)]).ok, true);
  assert.throws(() => entradaEncadenada(null, { ...ok, ref: { ...ok.ref, institucion: "mi banco" } }), /forma-invalida/);
  assert.throws(() => entradaEncadenada(null, { ...ok, inicio: "2026-03-05 10:00" }), /forma-invalida/);
  assert.throws(() => entradaEncadenada(null, { ...ok, ref: { ...ok.ref, estado: "xyz" } }), /forma-invalida/);
});
