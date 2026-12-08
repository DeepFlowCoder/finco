// Tests de memoria-categoria — la MEMORIA de lo que el capitán ya confirmó (D1). Filas y
// descripciones INVENTADAS, nunca las reales; la taxonomía es la trackeada (no lleva valores).
//
// Correr: node --test scripts/lib/memoria-categoria.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  entrenarMemoria, medirMemoriaPrequential, palabrasDeTexto, ngramasDePalabra,
  UMBRAL_DEFAULT, BANDAS_DE_SIMILITUD, notaDeAceptacion, NOTAS_DE_SUGERENCIA,
} from "./memoria-categoria.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));

let siguiente = 1;
// Una fila ETIQUETADA sintética: la forma de la que sale de `acciones/comun.componer`.
const E = (descripcion, categoria, { lado = "cargo", origen = "manual", fecha = "2026-03-05", monto_centavos = -10000, institucion = "banco-sintetico/tarjeta" } = {}) => ({
  id: siguiente++, descripcion, categoria, lado, origen, fecha, monto_centavos, institucion,
});

test("§MEM-1 · los rasgos son SÓLO texto: palabras que nombran (≥3 letras, sin dígitos, sin formato ni ruido) y n-gramas con borde", () => {
  assert.deepEqual(palabrasDeTexto("de marzo ZORVEX MONTERREY 4471"), ["zorvex", "monterrey"], "el prefijo de fecha y los dígitos no cuentan");
  assert.deepEqual(palabrasDeTexto("PAGO TRANSFERENCIA SPEl HORA 10:11:12"), [], "la cáscara de una transferencia no nombra a nadie");
  assert.deepEqual(palabrasDeTexto("SA DE CV ZORVEX"), ["zorvex"], "el ruido legal no es un rasgo");
  assert.deepEqual(ngramasDePalabra("zorvex"), ["^zo", "zor", "orv", "rve", "vex", "ex$", "^zor", "zorv", "orve", "rvex", "vex$"], "n-gramas de 3 y 4 con marcas de borde");
});

test("§MEM-2 · el MISMO texto sugiere su categoría con similitud 1 y su evidencia (cuántos del capitán)", () => {
  const a = E("ZORVEX NORTE", "gasto.compras", { origen: "manual" });
  const b = E("ZORVEX NORTE", "gasto.compras", { origen: "taxonomia", monto_centavos: -99999, institucion: "otra/tarjeta" });
  const mem = entrenarMemoria([a, b], tax);
  const s = mem.sugerir({ descripcion: "ZORVEX NORTE", lado: "cargo" });
  assert.equal(s.ok, true);
  assert.equal(s.categoria, "gasto.compras");
  assert.equal(s.similitud, 1);
  assert.equal(s.vecinos, 2);
  assert.equal(s.delCapitan, 1, "una es palabra del capitán (manual), la otra de la taxonomía");
  assert.deepEqual(s.evidencia, [a.id, b.id]);
});

test("§MEM-3 · las abstenciones van NOMBRADAS: sin-texto · nuevo · desacuerdo · lado", () => {
  const mem = entrenarMemoria([
    E("ZORVEX NORTE", "gasto.compras"),
    E("ZORVEX NORTE", "gasto.despensa"),   // mismo texto, otra categoría → desacuerdo
  ], tax);
  assert.equal(mem.sugerir({ descripcion: "PAGO TRANSFERENCIA SPEI HORA 10:11:12", lado: "cargo" }).motivo, "sin-texto");
  assert.equal(mem.sugerir({ descripcion: "ZORVEX NORTE", lado: "cargo" }).motivo, "desacuerdo");
  assert.equal(mem.sugerir({ descripcion: "ZZZQWERTY NUNCA VISTO", lado: "cargo" }).motivo, "nuevo");
  // Un gasto no admite un abono: la memoria ENCONTRÓ al comercio y el lado la frena (no es «nuevo»).
  const solo = entrenarMemoria([E("ZORVEX NORTE", "gasto.compras")], tax);
  assert.equal(solo.sugerir({ descripcion: "ZORVEX NORTE", lado: "abono" }).motivo, "lado");
});

test("§MEM-4 · el umbral default es 0.75: un parecido DÉBIL se abstiene y a umbral bajo sugiere", () => {
  const mem = entrenarMemoria([E("ZORVEX NORTE", "gasto.compras")], tax);
  // «ZORVEX» es un parecido débil de «ZORVEX NORTE» (similitud ≈ 0.73 < 0.75): no se preselecciona.
  const s = mem.sugerir({ descripcion: "ZORVEX", lado: "cargo" });
  assert.equal(s.ok, false);
  assert.equal(s.motivo, "nuevo");
  const flojo = entrenarMemoria([E("ZORVEX NORTE", "gasto.compras")], tax, { umbral: 0.5 });
  const s2 = flojo.sugerir({ descripcion: "ZORVEX", lado: "cargo" });
  assert.equal(s2.ok, true);
  assert.equal(s2.categoria, "gasto.compras");
  assert.ok(s2.similitud < UMBRAL_DEFAULT, "la similitud del parecido débil queda POR DEBAJO del default");
});

test("§MEM-5 · los rasgos no ven el importe, la institución ni la fecha: mismo texto ⇒ similitud exacta 1", () => {
  const mem = entrenarMemoria([E("ZORVEX NORTE", "gasto.compras", { monto_centavos: -100, institucion: "banco-sintetico/tarjeta", fecha: "2026-01-01" })], tax);
  const a = mem.sugerir({ descripcion: "ZORVEX NORTE", lado: "cargo", monto_centavos: -99999999, institucion: "otra/cuenta", fecha: "2020-12-31" });
  assert.equal(a.ok, true);
  assert.equal(a.similitud, 1, "un rasgo no textual rompería la similitud exacta de dos textos idénticos");
});

test("§MEM-6 · sugerirGrupo: sugiere sólo si las filas que sugieren COINCIDEN; la evidencia es la unión", () => {
  const mem = entrenarMemoria([
    E("ZORVEX NORTE", "gasto.compras", { origen: "manual" }),
    E("ZORVEX NORTE", "gasto.compras", { origen: "taxonomia" }),
  ], tax);
  const g = mem.sugerirGrupo([{ descripcion: "ZORVEX NORTE", lado: "cargo" }, { descripcion: "ZORVEX NORTE", lado: "cargo" }]);
  assert.equal(g.ok, true);
  assert.equal(g.categoria, "gasto.compras");
  assert.equal(g.evidencia.length, 2, "la evidencia es la UNIÓN de los vecinos, sin repetir");
  assert.equal(new Set(g.evidencia).size, 2);
  assert.equal(g.vecinos, 2);
  assert.equal(g.delCapitan, 1);
  assert.equal(mem.sugerirGrupo([]).motivo, "nuevo");
  assert.equal(mem.sugerirGrupo([{ descripcion: "SPEI HORA 10:11:12", lado: "cargo" }]).motivo, "sin-texto");
  // Una fila del grupo sugiere compras y otra (mismo texto) despensa → no hay una sola voz.
  const mixto = entrenarMemoria([
    E("ZORVEX NORTE", "gasto.compras"),
    E("ZORVEX NORTE", "gasto.despensa"),
  ], tax);
  assert.equal(mixto.sugerirGrupo([{ descripcion: "ZORVEX NORTE", lado: "cargo" }]).motivo, "desacuerdo");
});

test("§MEM-7 · sólo entrenan las etiquetas de taxonomia/local/manual con categoría real", () => {
  const mem = entrenarMemoria([
    E("ZORVEX NORTE", "gasto.compras", { origen: "manual" }),
    E("ZORVEX NORTE", "gasto.despensa", { origen: "par" }),   // la estructura no es palabra del capitán
    E("ZORVEX NORTE", "sin-categoria", { origen: "manual" }),  // sin categoría no entrena
  ], tax);
  // Sólo la fila manual con categoría cuenta: no hay desacuerdo por las otras dos.
  assert.equal(mem.sugerir({ descripcion: "ZORVEX NORTE", lado: "cargo" }).categoria, "gasto.compras");
  assert.throws(() => entrenarMemoria([E("ZORVEX", "gasto.compras")], tax, { umbral: 1.5 }), /umbral-invalido/);
});

test("§MEM-8 · medirMemoriaPrequential: mes a mes, precisión de lo sugerido y bandas; LEAK-SAFE", () => {
  const filas = [
    E("ZORVEX NORTE", "gasto.compras", { fecha: "2026-01-05", monto_centavos: -1111111 }),
    E("QUIMBA CENTRO", "gasto.despensa", { fecha: "2026-01-10" }),
    E("ZORVEX NORTE", "gasto.compras", { fecha: "2026-02-05" }),  // sugerida BIEN (ya vista en enero)
    E("ZZZQWERTY RARO", "gasto.salud", { fecha: "2026-02-11" }),   // nueva: sin sugerencia
    E("ZORVEX NORTE", "gasto.compras", { fecha: "2026-03-05" }),   // sugerida BIEN
  ];
  const m = medirMemoriaPrequential(filas, tax);
  assert.equal(m.total, 5);
  assert.equal(m.sugerencias, 2);
  assert.equal(m.correctas, 2);
  assert.equal(m.precision, 1);
  assert.equal(m.cobertura, 0.4);
  const bandaAlta = m.porBanda.find((b) => b.banda === "[0.95, 1.00]");
  assert.equal(bandaAlta.n, 2, "los dos parecidos exactos caen en la banda más alta");
  assert.equal(bandaAlta.precision, 1);
  // LEAK-SAFE: ni una descripción ni un centinela de importe salen del agregado.
  const plano = JSON.stringify(m);
  assert.ok(!plano.includes("ZORVEX") && !plano.includes("QUIMBA") && !plano.includes("1111111"), "la medición no devuelve un valor de una fila");
  // La cantidad de bandas es la de §3.4.
  assert.deepEqual(BANDAS_DE_SIMILITUD.map((b) => b.etiqueta), [
    "[0.50, 0.60)", "[0.60, 0.75)", "[0.75, 0.85)", "[0.85, 0.95)", "[0.95, 1.00]",
  ]);
});

test("§MEM-9 · la nota de aceptación es un vocabulario CERRADO: aceptada, cambiada o nada", () => {
  assert.deepEqual(NOTAS_DE_SUGERENCIA, ["sugerida-aceptada", "sugerida-cambiada"]);
  const sug = { categoria: "gasto.compras", similitud: 1 };
  assert.equal(notaDeAceptacion(sug, "gasto.compras"), "sugerida-aceptada");
  assert.equal(notaDeAceptacion(sug, "gasto.despensa"), "sugerida-cambiada");
  assert.equal(notaDeAceptacion(null, "gasto.compras"), null);
  assert.equal(notaDeAceptacion({ ok: false, motivo: "nuevo" }, "gasto.compras"), null);
  // También acepta la salida de `sugerir`/`sugerirGrupo` (con `ok:true`).
  assert.equal(notaDeAceptacion({ ok: true, categoria: "gasto.compras" }, "gasto.compras"), "sugerida-aceptada");
});

test("§MEM-10 · `excluir` deja fuera a la fila misma: no es su propia evidencia", () => {
  const a = E("ZORVEX NORTE", "gasto.compras", { origen: "manual" });
  const mem = entrenarMemoria([a], tax);
  // Sin excluir, la fila se sugiere a sí misma (similitud 1).
  assert.equal(mem.sugerir({ id: a.id, descripcion: "ZORVEX NORTE", lado: "cargo" }).categoria, "gasto.compras");
  // Excluyéndola, no queda ningún vecino: es «nuevo».
  const sinSi = mem.sugerir({ id: a.id, descripcion: "ZORVEX NORTE", lado: "cargo" }, { excluir: new Set([a.id]) });
  assert.equal(sinSi.ok, false);
  assert.equal(sinSi.motivo, "nuevo");
});
