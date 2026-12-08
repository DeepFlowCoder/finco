// Tests del adaptador por banco — node:test, valores SINTÉTICOS (fixture en tests/fixtures/ingesta).
// Correr: node --test scripts/lib/ingesta-adaptador.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { adaptar, normalizarClave, fechaTextualAISO, adaptadoresDisponibles } from "./ingesta-adaptador.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const FIX = join(ROOT, "tests", "fixtures", "ingesta", "tarjeta-actividad-sintetico.csv");
const fixture = readFileSync(FIX, "utf8");

test("normalizarClave: acento + caso → clave canónica", () => {
  assert.equal(normalizarClave("Descripción"), "descripcion");
  assert.equal(normalizarClave("  Fecha  "), "fecha");
  assert.equal(normalizarClave("Titular de la Tarjeta"), "titular de la tarjeta");
});

test("fechaTextualAISO: DD mmm YYYY (mes español) → ISO", () => {
  assert.equal(fechaTextualAISO("19 Jul 2026"), "2026-07-19");
  assert.equal(fechaTextualAISO("1 ene 2026"), "2026-01-01");
  assert.equal(fechaTextualAISO("31 Dic 2025"), "2025-12-31");
  assert.equal(fechaTextualAISO("2026-07-19"), "2026-07-19"); // ISO directo
  assert.equal(fechaTextualAISO("19/07/2026"), null); // numérico no soportado por este adaptador
  assert.equal(fechaTextualAISO("32 jul 2026"), null); // día inválido
  assert.equal(fechaTextualAISO("19 xxx 2026"), null); // mes inexistente
});

test("fechaTextualAISO: meses en INGLÉS (export es de locale en) → ISO", () => {
  // La corrida real reveló locale inglés: jan/apr fallaban con solo abrevs español.
  assert.equal(fechaTextualAISO("15 Jan 2026"), "2026-01-15");
  assert.equal(fechaTextualAISO("10 Apr 2026"), "2026-04-10");
  assert.equal(fechaTextualAISO("03 Aug 2026"), "2026-08-03");
  assert.equal(fechaTextualAISO("25 Dec 2025"), "2025-12-25");
});

test("VERDE adaptar: fixture sintético (4 registros, header acentuado) → 4 filas canónicas", () => {
  const r = adaptar(fixture, "tarjeta-actividad");
  assert.ok(r.ok, `errores: ${JSON.stringify(r.errores)}`);
  assert.equal(r.filas.length, 4);
  assert.equal(r.errores.length, 0);
  assert.equal(r.omitidas.length, 0);
  assert.equal(r.meta.registros, 4);
  assert.equal(r.meta.columnas, 15);
  assert.ok(r.meta.reconciliado);
});

test("header acentuado 'Descripción' mapea (acento-insensible)", () => {
  const r = adaptar(fixture, "tarjeta-actividad");
  // todas las filas traen descripcion no vacía
  assert.ok(r.filas.every((f) => f.descripcion && f.descripcion.length > 0));
});

test("comas y newlines embebidos NO corrompen el conteo (RFC-4180)", () => {
  const r = adaptar(fixture, "tarjeta-actividad");
  // el fixture tiene coma embebida (fila 3), newline embebido (fila 3 Dirección) y "" (fila 5)
  assert.equal(r.filas.length, 4); // 4 registros pese a los embebidos
});

test("convención de signo: Importe (+) → monto (−) cargo; (−) → (+) abono", () => {
  const r = adaptar(fixture, "tarjeta-actividad");
  // fila con Importe positivo (compra) → monto negativo
  assert.ok(r.filas[0].monto_centavos < 0, "compra → cargo negativo");
  // fila 'PAGO RECIBIDO' con Importe -500.00 → monto positivo (abono)
  const pago = r.filas.find((f) => f.descripcion.includes("PAGO RECIBIDO"));
  assert.ok(pago && pago.monto_centavos > 0, "pago → abono positivo");
});

test("sin saldo: todas las filas tienen saldo_centavos null (es actividad, no estado con saldo)", () => {
  const r = adaptar(fixture, "tarjeta-actividad");
  assert.ok(r.filas.every((f) => f.saldo_centavos === null));
});

test("ROJO invariante 1: un registro con nº de columnas != header → OMITIDO con motivo", () => {
  // agrega un registro corrupto (menos columnas) — el parser lo produce, el adaptador lo OMITE.
  const corrupto = fixture + "19 Jul 2026,solo,tres,campos\n";
  const r = adaptar(corrupto, "tarjeta-actividad");
  assert.equal(r.omitidas.length, 1);
  assert.equal(r.omitidas[0].motivo, "columnas-inconsistentes");
  // invariante 2: sigue reconciliando (4 filas + 0 err + 1 omit === 5 registros)
  assert.ok(r.meta.reconciliado);
  assert.equal(r.meta.registros, 5);
});

test("ROJO fail-closed: una fecha inválida → error → ok:false (rechazo del estado)", () => {
  const conFechaMala = fixture + "99 zzz 2026,99 zzz 2026,DESC,NOMBRE,-00001,10.00,,,,,,,,,\n";
  const r = adaptar(conFechaMala, "tarjeta-actividad");
  assert.ok(!r.ok, "un error de campo rechaza el estado entero");
  assert.ok(r.errores.some((e) => e.motivo === "fecha-invalida"));
});

test("ROJO columnas requeridas ausentes: header sin 'importe' → rechazo fila 0", () => {
  const sinImporte = "Fecha,Descripción\n19 Jul 2026,X\n";
  const r = adaptar(sinImporte, "tarjeta-actividad");
  assert.ok(!r.ok);
  assert.equal(r.errores[0].motivo, "columnas-requeridas-ausentes");
});

test("adaptador desconocido → ok:false [adaptador-desconocido]", () => {
  const r = adaptar(fixture, "banco-inexistente");
  assert.ok(!r.ok);
  assert.equal(r.errores[0].motivo, "adaptador-desconocido");
  assert.ok(adaptadoresDisponibles().includes("tarjeta-actividad"));
});

test("LEAK-SAFE: errores/omitidas solo {fila, motivo}, meta solo conteos", () => {
  const conFechaMala = fixture + "99 zzz 2026,x,DESC,N,-00001,10.00,,,,,,,,,\n";
  const r = adaptar(conFechaMala, "tarjeta-actividad");
  for (const e of [...r.errores, ...r.omitidas]) assert.deepEqual(Object.keys(e).sort(), ["fila", "motivo"]);
  assert.deepEqual(Object.keys(r.meta).sort(), ["adaptador", "columnas", "reconciliado", "registros"]);
});
