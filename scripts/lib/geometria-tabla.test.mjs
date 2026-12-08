// SPEC-F2§B11-GEO — DÓNDE ESTÁ LA TABLA, LEÍDO DE LAS RAYAS QUE EL DOCUMENTO DIBUJA.
//
// Fixtures 100% SINTÉTICAS: ni un comercio, ni un monto, ni un folio real toca este archivo.
//
// EL CAMINO QUE SE PRUEBA ES EL DE VERDAD, sin adaptadores: el fixture se convierte a PDF con
// `fixture-a-pdf` (que dibuja sus `<rule>` como trazos `m → l → S` de la capa vectorial) y esos
// BYTES se le dan a `rayasDelPdf`. Todo en memoria, sin tocar el disco. Un convertidor de
// `<rule>` a rayas escrito acá sería una segunda definición del formato, y la que se quedara
// atrás probaría una geometría que el lector no ve.
//
// LO QUE ESTE ARCHIVO TIENE QUE PODER PONER ROJO:
//   · que la geometría CAMBIE una lectura que hoy funciona (el control NEGATIVO: sin él, una
//     tercera fuente que siempre dice algo pasaría todo lo demás);
//   · que el ORDEN de las tres fuentes se invierta y la geometría le gane al literal o a la
//     estructura del texto;
//   · que se corte en una rejilla que NO es el detalle (la portada, que también dibuja recuadros);
//   · que se corte al final de una página sin nada impreso debajo, borrando las que faltan;
//   · que la sección A MESES se lea como continuación del detalle por compartir página;
//   · y que un documento SIN rayas deje de comportarse exactamente como antes de este carril.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, PERFILES, extraerMovimientos, extraerTotalesSantanderCredito,
  verificarContraTotales, limiteDetalleSantanderCredito, estructuraDelDocumento,
  limiteGeometricoSantanderCredito, detalleGeometricoSantanderCredito,
  rejillasDelDocumento, MIN_FECHADAS_EN_REJILLA,
} from "./pdf-estado.mjs";
import { rayasDelPdf } from "./pdf-rayas.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const xhtml = (n) => readFileSync(join(FIX, `estado-santander-credito-${n}.xhtml`), "utf8");
const P = () => PERFILES["santander-crédito"];

/**
 * Las páginas del fixture CON su capa vectorial, por el camino real: fixture → PDF → `rayasDelPdf`.
 * Es lo mismo que hace `extraerPaginas({rayas:true})`, sin el disco de por medio.
 */
function conRayas(nombre) {
  const fuente = xhtml(nombre);
  const paginas = parsePaginas(fuente);
  const inf = rayasDelPdf(pdfDeTexto(parseFixture(fuente)));
  for (const pg of paginas) {
    const g = inf.paginas.find((p) => p.numero === pg.numero);
    if (g && g.ok) pg.rayas = g.rayas;
  }
  return paginas;
}

// ─── el control NEGATIVO: sin rayas, nada cambia ─────────────────────────────

test("un documento SIN capa vectorial se comporta EXACTAMENTE como antes de este carril", () => {
  // Es la condición de que una tercera fuente se pueda soltar: donde no hay geometría, el
  // alcance es el de siempre. Sin este control, una inferencia que siempre dice algo pasaría
  // todos los demás tests de este archivo.
  const sinRayas = parsePaginas(xhtml("sintetico"));
  assert.equal(limiteGeometricoSantanderCredito(sinRayas), null);
  assert.deepEqual(P().limiteDeDetalle(sinRayas), limiteDetalleSantanderCredito(sinRayas));
});

test("una página sin rayas NO es una página sin rejilla: se distingue «no dibuja» de «no se miró»", () => {
  const sinRayas = parsePaginas(xhtml("sintetico"));
  assert.equal(rejillasDelDocumento(sinRayas).miradas, 0, "ninguna página se miró");
  const con = conRayas("rejilla");
  assert.ok(rejillasDelDocumento(con).miradas > 0);
});

// ─── el ORDEN de las tres fuentes ────────────────────────────────────────────

test("la REDACCIÓN del banco GANA: donde el literal habla, la geometría no se consulta", () => {
  // El fixture limpio imprime `TOTAL DE CARGOS` al principio del renglón Y dibuja una rejilla que
  // ACABA ANTES. Que las dos digan cosas DISTINTAS es la condición de que este test pruebe algo:
  // con una geometría que coincidiera, invertir el orden no se notaría y el test sería vacuo.
  // (Ya pasó: la primera versión de este archivo no lo exigía y el falsador dejó pasar la
  // inversión del orden en VERDE.)
  const pgs = conRayas("sintetico");
  const literal = limiteDetalleSantanderCredito(pgs);
  assert.ok(literal, "este fixture SÍ imprime su pie");
  const geo = limiteGeometricoSantanderCredito(pgs);
  assert.ok(geo, "y también dibuja una rejilla");
  assert.notDeepEqual(geo, literal, "…que dice OTRA cosa, que es lo que hace falsable el orden");
  assert.deepEqual(P().limiteDeDetalle(pgs), literal, "y manda la palabra del banco");
});

test("la ESTRUCTURA DEL TEXTO va antes que la geometría", () => {
  // En `pie-no-literal` el literal calla y la estructura de 0148 sí habla. La tercera fuente no
  // le puede ganar a la segunda: cada una ocupa el hueco que la de arriba deja VACÍO. La
  // estructura está MEDIDA como no-inventora (cero discrepancias contra el literal donde las dos
  // hablan); la geometría todavía no tiene medición sobre los documentos reales.
  const pgs = conRayas("pie-no-literal");
  assert.equal(limiteDetalleSantanderCredito(pgs), null);
  const porTexto = estructuraDelDocumento(pgs).pie;
  assert.ok(porTexto, "la estructura del texto lo halla en este fixture");
  const geo = limiteGeometricoSantanderCredito(pgs);
  assert.ok(geo);
  assert.notDeepEqual(geo, porTexto, "y la rejilla dice OTRA cosa: el orden es observable");
  assert.deepEqual(P().limiteDeDetalle(pgs), porTexto);
});

// ─── la cadena que este carril existe para cerrar ────────────────────────────

test("con el literal Y la estructura CIEGOS, el alcance queda abierto y el mes DESCUADRA", () => {
  // El ANTES, medido acá mismo. Sin este test el «después» no prueba nada.
  const pgs = parsePaginas(xhtml("rejilla")); // a propósito SIN rayas: es el estado anterior
  assert.equal(limiteDetalleSantanderCredito(pgs), null, "el literal no ve su pie");
  assert.equal(estructuraDelDocumento(pgs).pie, null, "la estructura del texto tampoco");
  assert.equal(P().limiteDeDetalle(pgs), null, "⇒ alcance ABIERTO");
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: P() });
  assert.equal(r.filas.length, 6, "las 2 filas de A MESES entran al cuadre");
  const v = verificarContraTotales(r.filas, extraerTotalesSantanderCredito(pgs), 0);
  assert.equal(v.ok, false);
  assert.equal(v.direccion, "falta");
});

test("con la REJILLA, el mismo mes CUADRA EXACTO y las filas de más salen NOMBRADAS", () => {
  const pgs = conRayas("rejilla");
  assert.equal(limiteDetalleSantanderCredito(pgs), null);
  assert.equal(estructuraDelDocumento(pgs).pie, null);
  assert.deepEqual(P().limiteDeDetalle(pgs), { pagina: 2, fila: 8 }, "lo da SÓLO la geometría");
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: P() });
  assert.equal(r.filas.length, 4);
  assert.deepEqual([...new Set(r.omitidas.map((o) => o.motivo))], ["fuera-del-detalle-cuadrable"],
    "no se pierden en silencio: salen con su motivo");
  const v = verificarContraTotales(r.filas, extraerTotalesSantanderCredito(pgs), 0);
  assert.equal(v.ok, true);
  assert.equal(v.delta_centavos, 0, "EXACTO: ninguna tolerancia se movió");
});

// ─── qué rejilla es el detalle ───────────────────────────────────────────────

test("el detalle es la primera rejilla con al menos `MIN_FECHADAS_EN_REJILLA` filas fechadas", () => {
  // El guard que 0148 le puso al pie inferido, acá otra vez: la PORTADA imprime renglones
  // fechados dentro de recuadros, y una caja con UNA fila fechada adentro pasaría por tabla del
  // detalle — el alcance cortaría en la página 1 y el estado entero saldría sin movimientos.
  const { rejillas } = rejillasDelDocumento(conRayas("rejilla"));
  assert.equal(rejillas.length, 3, "el recuadro de la PORTADA, el detalle y la sección A MESES");
  assert.equal(rejillas[0].pagina, 1);
  assert.equal(rejillas[0].fechadas, 1, "la portada encierra UNA fila fechada y se SALTA");
  assert.ok(rejillas[1].fechadas >= MIN_FECHADAS_EN_REJILLA, "la del detalle");
  assert.ok(rejillas[2].fechadas < MIN_FECHADAS_EN_REJILLA, "la de A MESES, con 2");
  // Y el alcance sale de la SEGUNDA, no de la primera: si saliera de la portada, el corte caería
  // en la página 1 y el estado entero saldría `sin-movimientos-reconocidos`.
  assert.deepEqual(limiteGeometricoSantanderCredito(conRayas("rejilla")), { pagina: 2, fila: 8 });
});

test("A MESES no se lee como CONTINUACIÓN del detalle: su firma de columnas es otra", () => {
  const { rejillas } = rejillasDelDocumento(conRayas("rejilla"));
  assert.notEqual(rejillas[1].rejilla.columnas.length, rejillas[2].rejilla.columnas.length,
    "la de a meses trae una columna más (FOLIO)");
  // Si se leyeran como una sola tabla, el corte caería DESPUÉS de a meses y no quitaría nada.
  assert.deepEqual(limiteGeometricoSantanderCredito(conRayas("rejilla")), { pagina: 2, fila: 8 });
});

test("SIN NADA IMPRESO DEBAJO de la última rejilla se devuelve `null`, no un corte al final", () => {
  // Desde esa página sola, «la tabla se acabó» y «la tabla sigue en la página siguiente» son
  // indistinguibles. Cortar ahí borraría las páginas que faltan — y eso no falla ruidoso: falla
  // como un mes con menos movimientos de los que tiene.
  const fuente = xhtml("rejilla");
  const paginas = parsePaginas(fuente);
  const inf = rayasDelPdf(pdfDeTexto(parseFixture(fuente)));
  // Se deja SÓLO la rejilla del detalle y se borran las palabras impresas debajo de ella.
  const pg = paginas[1];
  pg.rayas = inf.paginas[1].rayas.filter((r) => r.y < 200);
  pg.palabras = pg.palabras.filter((w) => w.y <= 154);
  assert.equal(limiteGeometricoSantanderCredito(paginas), null);
});

// ─── el límite declarado, dicho en voz alta ──────────────────────────────────

test("un límite geométrico sólo puede QUITAR filas de una Σ abierta, jamás agregarlas", () => {
  // Es la propiedad que hace que agregar una tercera fuente no pueda romper nada. Se afirma
  // comparando el conteo con y sin alcance sobre el MISMO documento.
  const sin = extraerMovimientos(parsePaginas(xhtml("rejilla")), { periodo: "2026-01", perfil: P() });
  const con = extraerMovimientos(conRayas("rejilla"), { periodo: "2026-01", perfil: P() });
  assert.ok(con.filas.length <= sin.filas.length);
});

test("la banda de `detalleGeometrico` COMPONE el límite: una sola definición del corte", () => {
  // El límite ya no se calcula inline: lo compone la función que entrega la banda entera (el
  // sondeo cuenta dentro de ella). Si los dos criterios se separaran, el sondeo mediría fechas
  // en una tabla que el lector no lee — el defecto de siempre, una definición en dos sitios.
  const pgs = conRayas("rejilla");
  const d = detalleGeometricoSantanderCredito(pgs);
  assert.deepEqual(d.limite, limiteGeometricoSantanderCredito(pgs));
  assert.deepEqual(d.limite, { pagina: 2, fila: 8 }, "…y es el renglón MEDIDO de la fixture");
  assert.equal(d.rejillas.length, 1, "la banda es sólo la rejilla del detalle…");
  assert.equal(d.rejillas[0].pagina, 2, "…ni la portada ni la de A MESES");
  // Las dos negativas del límite se conservan en la composición.
  assert.equal(detalleGeometricoSantanderCredito(parsePaginas(xhtml("rejilla"))).limite, null,
    "sin rayas no hay banda ni límite");
});
