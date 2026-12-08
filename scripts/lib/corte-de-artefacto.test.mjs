// Tests de corte-de-artefacto — el día de corte sale del DOCUMENTO, no de un flag.
// Fixtures SINTÉTICAS (nunca un PDF real): palabras con {texto,x,y} que agruparFilas agrupa.
// Molde 0087: un lector, una comparación; la comparación emite un BIT, nunca el día.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { leerCorteDelDocumento, compararCorte } from "./corte-de-artefacto.mjs";

// Constructores de fixtures: una fila = palabras a la misma `y`; filas separadas por `y`.
const fila = (y, ...textos) => textos.map((texto, i) => ({ texto, x: i * 10, y }));
const pagina = (...filas) => [{ numero: 1, palabras: filas.flat() }];

test("§T1: con 'Fecha de Corte' Y 'Siguiente Fecha de Corte' devuelve el PRIMERO, no el siguiente", () => {
  const paginas = pagina(
    fila(0, "Fecha", "de", "Corte", "19-Ago-2026"),
    fila(20, "Siguiente", "Fecha", "de", "Corte", "11-Sep-2026"),
  );
  const r = leerCorteDelDocumento(paginas);
  assert.equal(r.encontrado, true);
  assert.equal(r.dia, 19);           // el corte VIGENTE, no el próximo (11)
});

test("§T2: sin etiqueta reconocible ⇒ encontrado:false, NO inventa un día", () => {
  const paginas = pagina(
    fila(0, "Estado", "de", "Cuenta"),
    fila(20, "Saldo", "anterior"),
  );
  const r = leerCorteDelDocumento(paginas);
  assert.equal(r.encontrado, false);
  assert.equal(r.dia, undefined);    // jamás fabrica un dato que no está
  assert.equal(r.motivo, "sin-etiqueta-de-corte");
});

test("§T3: compararCorte con documento≠declarado ⇒ coincide:false (el caso Amex2: doc 11, perfil 19)", () => {
  assert.equal(compararCorte({ documento: 11, declarado: 19 }).coincide, false);
  assert.equal(compararCorte({ documento: 19, declarado: 19 }).coincide, true);
});

test("§T4: compararCorte NUNCA devuelve el valor leído — sólo el booleano y el motivo", () => {
  const r = compararCorte({ documento: 11, declarado: 19 });
  assert.deepEqual(Object.keys(r).sort(), ["coincide", "motivo"]);
  assert.equal(typeof r.coincide, "boolean");
  assert.equal(typeof r.motivo, "string");
  assert.ok(!/\d/.test(JSON.stringify(r)), "ni un dígito puede salir por el resultado");
});

test("§T6: dos artefactos hermanos con cortes distintos resuelven CADA UNO el suyo (cura del flag global)", () => {
  const amex = pagina(fila(0, "Fecha", "de", "Corte", "19-Ago-2026"));
  const amex2 = pagina(fila(0, "Fecha", "de", "Corte", "11-Ago-2026"));
  assert.equal(leerCorteDelDocumento(amex).dia, 19);
  assert.equal(leerCorteDelDocumento(amex2).dia, 11);   // no hereda el 19 del hermano
});

test("§T8: etiqueta presente pero SIN fecha en su fila ⇒ encontrado:false [etiqueta-sin-fecha-en-fila] (el caso amex, medido)", () => {
  // "Fecha de Corte" en prosa (varios TXT) sin un token de FECHA completo: NO se fabrica un día.
  const paginas = pagina(fila(0, "tu", "Fecha", "de", "Corte", "es", "el", "dia", "indicado", "arriba"));
  const r = leerCorteDelDocumento(paginas);
  assert.equal(r.encontrado, false);
  assert.equal(r.motivo, "etiqueta-sin-fecha-en-fila");   // vio la etiqueta, no había fecha legible pegada
});

test("§T7: leerCorteDelDocumento se DEFINE en un solo archivo (sin segunda copia de la lógica)", () => {
  const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");   // scripts/
  const defs = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith(".mjs") || e.name.endsWith(".test.mjs")) continue;
      if (/export function leerCorteDelDocumento\b/.test(readFileSync(p, "utf8"))) defs.push(p);
    }
  };
  walk(raiz);
  assert.equal(defs.length, 1, `la lógica del corte debe vivir en UN solo archivo; está en: ${defs.join(", ")}`);
});
