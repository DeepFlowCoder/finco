// Tests del modo TABLA-RESUMEN de extraerTotales — SPEC-F2§B3a. Fixtures sintéticas (paginas
// construidas a mano, cero PDFs, cero data/). El mapeo columna→campo lo derivan las ETIQUETAS
// del encabezado alineadas por x, NO el orden. Correr: node --test scripts/lib/pdf-estado-tabla.test.mjs
//
// SABOTAJE (verificado en disco): subir tablaResumen.tol de amex a un valor enorme (toda etiqueta
// matchea todo importe) ⇒ el fixture de columnas cruzadas (§B3a.2) deja de dar descuadre (pasa a
// NO-VERIFICABLE por alineación ambigua) ⇒ ROJO.

import { test } from "node:test";
import assert from "node:assert/strict";
import { extraerTotales, extraerTotalesTabla, verificarContraTotales, PERFILES } from "./pdf-estado.mjs";

// Construye una página con filas de tokens. `filas` = [{ y, tokens:[[x,texto],...] }].
function pagina(filas) {
  const palabras = [];
  for (const { y, tokens } of filas) for (const [x, texto] of tokens) palabras.push({ x, y, x2: x + 18, texto });
  return [{ numero: 1, palabras }];
}
// Encabezado amex (una fila; "nuevos" se omite para que 'saldo anterior creditos cargos' quede
// contiguo y matchee el header regex). Columnas en x = 40·120·200·290·380.
const HEADER = { y: 100, tokens: [[34, "saldo"], [52, "anterior"], [120, "creditos"], [200, "cargos"], [290, "generar"], [380, "minimo"]] };
// valores coherentes: SA=1000 P=500 C=800 cierre=SA-P+C=1300 min=100 (identidad interna cuadra)
const VALORES_OK = { y: 120, tokens: [[40, "1000.00"], [120, "500.00"], [200, "800.00"], [290, "1300.00"], [380, "100.00"]] };
// movimientos que cuadran: suma = -cargos + pagos = -80000 + 50000 = -30000
const MOV_OK = [{ monto_centavos: -80000 }, { monto_centavos: 50000 }];

test("§B3a.1 — tabla-resumen: mapea por etiqueta alineada y verificarContraTotales da OK", () => {
  const t = extraerTotales(pagina([HEADER, VALORES_OK]), PERFILES.amex);
  assert.equal(t.verificable, true);
  assert.equal(t.saldo_anterior, 100000);
  assert.equal(t.pagos, 50000);
  assert.equal(t.cargos, 80000);
  assert.equal(t.saldo_cierre, 130000);
  // las 5 columnas: mapeadas o descartadas CON NOMBRE
  assert.deepEqual(t.columnas.map((c) => c.campo), ["saldo_anterior", "pagos", "cargos", "saldo_cierre", null]);
  assert.equal(t.columnas[4].estado, "descartada");
  // identidad interna (sin movimientos): SA - pagos + cargos == saldo_cierre
  assert.equal(t.saldo_anterior - t.pagos + t.cargos, t.saldo_cierre);
  // la ecuación de F1 cuadra con movimientos coherentes
  const ver = verificarContraTotales(MOV_OK, t);
  assert.equal(ver.verificable, true);
  assert.equal(ver.ok, true);
});

test("§B3a.2 — dos columnas con valores CRUZADOS (mismas etiquetas) ⇒ descuadre, no OK", () => {
  // pagos y cargos intercambian VALOR de lugar; las etiquetas del encabezado no se mueven
  const cruzado = { y: 120, tokens: [[40, "1000.00"], [120, "800.00"], [200, "500.00"], [290, "1300.00"], [380, "100.00"]] };
  const t = extraerTotales(pagina([HEADER, cruzado]), PERFILES.amex);
  assert.equal(t.verificable, true);
  // el mapeo SIGUE a la etiqueta: pagos←columna 'creditos' (ahora 800), cargos←columna 'cargos' (ahora 500)
  assert.equal(t.pagos, 80000);
  assert.equal(t.cargos, 50000);
  const ver = verificarContraTotales(MOV_OK, t);
  assert.equal(ver.verificable, true);
  assert.equal(ver.ok, false); // descuadre — el mapeo NO se dejó arrastrar por el orden
  assert.equal(ver.direccion, "falta");
});

test("§B3a.3 — sin fila de encabezados ⇒ NO-VERIFICABLE honesto (no adivina)", () => {
  const t = extraerTotales(pagina([VALORES_OK]), PERFILES.amex); // sólo valores, sin header
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "tabla-sin-encabezados");
});

test("§B3a — alineación AMBIGUA (tol enorme) ⇒ NO-VERIFICABLE (es el sabotaje del umbral)", () => {
  // perfil clonado con tol enorme: cada columna hereda el encabezado COMPLETO ⇒ matchea >1 campo
  const amexTolEnorme = { ...PERFILES.amex, tablaResumen: { ...PERFILES.amex.tablaResumen, tol: 9999 } };
  const t = extraerTotalesTabla(pagina([HEADER, VALORES_OK]), amexTolEnorme);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "alineacion-ambigua");
});

test("§B3a.4 — el camino same-row del generico NO se toca: sigue dando NO-VERIFICABLE sin etiquetas", () => {
  const t = extraerTotales(pagina([HEADER, VALORES_OK]), PERFILES.generico);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "perfil-sin-etiquetas-de-totales");
});
