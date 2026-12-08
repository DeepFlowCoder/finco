// Tests de boda-inspeccion — node:test, sin deps, fixtures SINTÉTICAS SIEMPRE.
// Correr: node --test scripts/lib/boda-inspeccion.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "./csv-parse.mjs";
import { clasificarCelda, encabezadoEsSeguro, perfilarRegistros } from "./boda-inspeccion.mjs";

// ---------- clasificarCelda: la base de todo el perfil ----------

test("clasificarCelda: fechas en los tres formatos comunes de Sheets", () => {
  assert.equal(clasificarCelda("2026-08-15"), "fecha");
  assert.equal(clasificarCelda("15/08/2026"), "fecha");
  assert.equal(clasificarCelda("15-08-26"), "fecha");
  assert.equal(clasificarCelda("2026-08"), "fecha"); // mes suelto
});

test("clasificarCelda: montos con $, miles, decimales, negativos y paréntesis", () => {
  assert.equal(clasificarCelda("$1,234.50"), "numero");
  assert.equal(clasificarCelda("1234"), "numero");
  assert.equal(clasificarCelda("-500.00"), "numero");
  assert.equal(clasificarCelda("(1,000.00)"), "numero");
});

test("clasificarCelda: texto y vacío", () => {
  assert.equal(clasificarCelda("Salón"), "texto");
  assert.equal(clasificarCelda(""), "vacio");
  assert.equal(clasificarCelda("   "), "vacio");
  assert.equal(clasificarCelda(undefined), "vacio");
});

// ---------- encabezadoEsSeguro: EL GUARD. Sin él, --inspeccionar puede filtrar datos ----------

test("GUARD encabezado: una etiqueta real pasa", () => {
  assert.equal(encabezadoEsSeguro("Concepto"), true);
  assert.equal(encabezadoEsSeguro("Fecha de pago"), true);
  assert.equal(encabezadoEsSeguro("Valor actualizado"), true);
});

test("GUARD encabezado: un MONTO donde debía ir el header se ENMASCARA", () => {
  // Caso real posible: el CSV baja sin fila de encabezados y la primera fila de
  // datos queda como "header". Imprimirla sería filtrar un monto al chat.
  assert.equal(encabezadoEsSeguro("$12,345.00"), false);
  assert.equal(encabezadoEsSeguro("2026-08-15"), false);
  assert.equal(encabezadoEsSeguro(""), false);
  assert.equal(encabezadoEsSeguro("x".repeat(61)), false, "largo>60 = descripción, no etiqueta");
});

test("GUARD en el perfil: el encabezado inseguro sale con etiqueta=null, nunca el valor", () => {
  const recs = parseCsv("Concepto,$999.99\nFlores,100\n");
  const p = perfilarRegistros(recs);
  assert.equal(p.encabezados[0].seguro, true);
  assert.equal(p.encabezados[0].etiqueta, "Concepto");
  assert.equal(p.encabezados[1].seguro, false);
  assert.equal(p.encabezados[1].etiqueta, null, "el valor NO viaja en el perfil");
  // El objeto entero no contiene el monto por ningún lado:
  assert.ok(!JSON.stringify(p).includes("999"), "ni serializado aparece el monto");
});

// ---------- perfilarRegistros: formas y conteos ----------

test("perfil: cuenta filas de datos (sin header), columnas y clases por columna", () => {
  const recs = parseCsv(
    "Concepto,Fecha de pago,Monto\n" +
    "Salón,2026-08-01,5000\n" +
    "Flores,15/08/2026,$1,200.00\n".replace("$1,200.00", '"$1,200.00"') +
    "Fotógrafo,,800\n"
  );
  const p = perfilarRegistros(recs);
  assert.equal(p.filas, 3);
  assert.equal(p.columnas, 3);
  assert.deepEqual(p.columnasPerfil[0], { fecha: 0, numero: 0, texto: 3, vacio: 0 });
  assert.deepEqual(p.columnasPerfil[1], { fecha: 2, numero: 0, texto: 0, vacio: 1 });
  assert.deepEqual(p.columnasPerfil[2], { fecha: 0, numero: 3, texto: 0, vacio: 0 });
});

test("perfil: filas desparejas se CUENTAN, no se esconden", () => {
  const recs = parseCsv("a,b,c\n1,2,3\n1,2\n1,2,3,4\n");
  const p = perfilarRegistros(recs);
  assert.equal(p.desparejas, 2);
  assert.equal(p.columnas, 4, "columnas = el máximo observado, no el del header");
});

test("perfil: entrada vacía o inválida NO devuelve un perfil que parezca sano", () => {
  // Lección vieja: un helper que devuelve [] ante una lectura fallida hace pasar
  // tests en verde sin probar nada. Acá el caso vacío es explícito: 0 filas, 0 columnas.
  const p = perfilarRegistros([]);
  assert.deepEqual(p, { filas: 0, columnas: 0, desparejas: 0, encabezados: [], columnasPerfil: [] });
  const q = perfilarRegistros(null);
  assert.equal(q.filas, 0);
});
