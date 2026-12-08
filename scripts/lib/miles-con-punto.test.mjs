// miles-con-punto.test — SPEC-F2§B11-CF3: el lector de `santander-crédito` acepta un importe con la
// coma de MILES leída como PUNTO (`4.000.00`) reponiendo la coma, y NADA MÁS.
//
// Material 100% SINTÉTICO: `estado-santander-credito-miles-con-punto.xhtml` es la copia exacta del
// sintético bueno con el importe del PAGO escrito `4.000.00`. Ni un documento ni un monto real.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, PERFILES, formaToken, parseImporteACentavos, importeConMilesConPunto, extraerMovimientos,
} from "./pdf-estado.mjs";
import { ladosDelSubChequeo } from "./movimientos-composicion.mjs";
import { estadoDeLectura, reforzarLecturaPorCuadre } from "./reforzar-lectura.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const leer = (n) => readFileSync(join(FIX, n), "utf8");
const pags = (n) => parsePaginas(leer(n));
const perfil = PERFILES["santander-crédito"];
const MILES = "estado-santander-credito-miles-con-punto.xhtml";
const BUENO = "estado-santander-credito-sintetico.xhtml";

test("CF3 · la forma: repone la coma SÓLO con grupos de tres y cola de dos decimales", () => {
  assert.equal(importeConMilesConPunto("1.234.56"), "1,234.56");
  assert.equal(importeConMilesConPunto("$12.345.67"), "$12,345.67");
  assert.equal(importeConMilesConPunto("1.000.000.00"), "1,000,000.00");
  // lo que NO es miles con punto, y por qué
  for (const t of [
    "123.45", //      ya es un importe legal: sin grupo de miles no hay nada que reponer
    "1,234.56", //    ya tiene su coma
    "1.23.45", //     un grupo de dos no es un separador de miles
    "1.2345.67", //   uno de cuatro tampoco
    "1.234.5", //     sin cola de DOS decimales el último punto no es decimal
    "1.234.567", //   sin cola de dos: ambiguo (¿miles o decimal?) ⇒ no se adivina
    "1.234,56", //    convención europea: otra forma, no la medida
    "4.OOO.00", //    una letra donde va un dígito: NO es un mapa letra→dígito
    "1234.567.89", // el primer grupo pasa de tres
    "", null, undefined,
  ]) assert.equal(importeConMilesConPunto(t), null, String(t));
});

test("CF3 · RE_IMPORTE NO se afloja: para el resto del repo `4.000.00` sigue sin ser importe", () => {
  assert.equal(formaToken("4.000.00"), "TXT");
  assert.equal(parseImporteACentavos("4.000.00"), null);
  // y otro perfil con la misma fila no la captura (la cura es del lector de ESTE perfil)
  const r = extraerMovimientos(pags(MILES), { periodo: "2026-01", perfil: PERFILES.bbva });
  assert.ok(!(r.filas || []).some((f) => /transferencia/i.test(f.descripcion)), "bbva no gana la fila");
});

test("CF3 · el pago con miles con PUNTO entra: el mes CUADRA EXACTO y cierran los DOS lados", () => {
  const e = estadoDeLectura(pags(MILES), perfil, "2026-01");
  assert.equal(e.extraccion.ok, true);
  assert.equal(e.verificacion.ok, true, "cuadra exacto");
  assert.equal(e.verificacion.direccion, "cuadra");
  const lados = ladosDelSubChequeo(e.composicion);
  assert.equal(lados.ok, true, "cargos Y pagos cierran");
  assert.deepEqual([lados.cargos, lados.pagos], ["cuadra", "cuadra"]);
  const pago = e.extraccion.filas.find((f) => /transferencia/i.test(f.descripcion));
  assert.ok(pago, "la fila del pago es candidata");
  assert.equal(pago.monto_centavos, 400000, "la coma repuesta: 4,000.00, abono");
  assert.equal(pago.descripcion, "PAGO POR TRANSFERENCIA", "el importe no se cuela en la descripción");
});

test("CF3 · y es la MISMA lectura que el documento bueno, fila por fila", () => {
  const a = estadoDeLectura(pags(MILES), perfil, "2026-01").extraccion.filas;
  const b = estadoDeLectura(pags(BUENO), perfil, "2026-01").extraccion.filas;
  const proy = (fs) => fs.map((f) => [f.fecha, f.monto_centavos, f.descripcion]);
  assert.deepEqual(proy(a), proy(b));
});

test("CF3 · una letra donde va un dígito sigue PERDIENDO la fila (no se inventa)", () => {
  const conLetra = parsePaginas(leer(MILES).replace(">4.000.00<", ">4.OOO.00<"));
  const e = estadoDeLectura(conLetra, perfil, "2026-01");
  assert.equal(e.verificacion.ok, false, "sin la fila del pago el mes no cuadra");
  assert.ok(!e.extraccion.filas.some((f) => /transferencia/i.test(f.descripcion)));
});

test("CF3 · sólo el ÚLTIMO token se reinterpreta: un `1.234.56` en el MEDIO de una fila que hoy entra no la toca", () => {
  // Una fila que HOY se captura (cierra con importe legal) y trae la forma en la descripción: su
  // descripción y su monto no cambian. Es la garantía de no-regresión sobre lo ya ingerido.
  const xhtml = leer(BUENO).replace(">UNO<", ">1.234.56<");
  const f = estadoDeLectura(parsePaginas(xhtml), perfil, "2026-01").extraccion.filas[0];
  assert.equal(f.descripcion, "TIENDA SINTETICA 1.234.56");
  assert.equal(f.monto_centavos, -100000);
});

test("CF3 · por el REFUERZO: una primera lectura que descuadra ADOPTA la que trae el pago con punto", () => {
  // La forma real: la primera lectura descuadra; el refuerzo (Vision 600) lee el pago con miles
  // con PUNTO. Sin CF3 el refuerzo también descuadraba (`refuerzo-descuadra`); con CF3 cuadra
  // exacto y cierran los dos lados ⇒ se adopta ENTERO. El juez no cambió.
  const sel = reforzarLecturaPorCuadre({
    paginas: pags("estado-santander-credito-mal-leido.xhtml"), refuerzo: pags(MILES), perfil, periodo: "2026-01",
  });
  assert.equal(sel.aplicado, true, sel.motivo);
  assert.equal(sel.estado.extraccion.filas.length, 4);
});
