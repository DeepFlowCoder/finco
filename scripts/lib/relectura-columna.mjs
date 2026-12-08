// relectura-columna — SPEC-F2§B11-COLUMNA: releer SÓLO la columna de importes del detalle, con el
// MISMO motor y la MISMA resolución que la lectura del refuerzo, recortada por la tabla que el
// documento DIBUJA. PURO: recibe páginas ya leídas (con su capa vectorial) y devuelve rectángulos;
// quien rasteriza y lee los recortes es `extraer-paginas.mjs` (`leerRecortes`).
//
// ── QUÉ CURA, MEDIDO (informe `finanzas-unique-2026-06-diagnostico`, 2026-10-05) ──────────────
// En `santander/Unique Rewards 2026-06` la lectura del refuerzo (Vision 600, página completa) NO
// devuelve NINGÚN importe en dos tramos de la columna de importes de la página 4 —19 renglones—,
// aunque sí lee la fecha y la descripción de esos mismos renglones. No es una fila partida (no hay
// importe en otra banda) ni el píxel (ráster bilevel, misma tinta en los 47 renglones) ni el dpi (la
// escalera 250–800 pierde la columna en todos) ni el idioma ni las rayas: es el detector de Vision
// sobre la página entera. **Los MISMOS píxeles, recortados a la columna, se leen.** Recortes de ≤ 20
// renglones devuelven el importe de todos y el mes CUADRA EXACTO por los dos lados (64 filas); a 30
// renglones o la tabla entera se vuelve a perder una fila, así que el tope corto ES parte de la cura.
// Franjas horizontales a TODO el ancho leen PEOR (30 filas): lo que estorba es el renglón ancho, no
// el alto de la página. Por eso esto es una COLUMNA y no una banda.
//
// ── QUÉ NO ES ──────────────────────────────────────────────────────────────────────────────────
// No es un consenso de lectores (descartado en #111): no mezcla dos motores ni elige un importe entre
// dos lecturas. Es la MISMA lectura —mismo motor, mismo ráster, mismo dpi— con otra ventana, y la
// combinación es una PARTICIÓN del plano (`combinarPorRegion`, ahora con rectángulos): dentro de la
// columna mandan las palabras del recorte, fuera las de la página completa. En ~600 pares de filas de
// 15 documentos la columna releída dio CERO importes distintos de la página completa: sólo cambia QUÉ
// renglones aparecen.
//
// ── TIENE FALLAS PROPIAS, Y POR ESO VA DETRÁS DE LA COMPUERTA ──────────────────────────────────
// Medido: en un mes que hoy entra el recorte parte un importe en dos tokens (pierde una fila); en
// otro deja el importe de renglones de dos líneas a otra altura que su fecha. Por eso esto NO es una
// lectura mejor: es un TERCER intento que `ingesta-pdf` hace SÓLO cuando la producción y el refuerzo
// de página completa ya fallaron, y que se ADOPTA SÓLO si cuadra exacto por los dos lados
// (`reforzarLecturaPorCuadre`, el mismo juez del refuerzo, sin un umbral nuevo). Un mes que hoy entra
// no llega hasta acá.
//
// ── DE DÓNDE SALE EL RECTÁNGULO: DEL DOCUMENTO ─────────────────────────────────────────────────
//   · QUÉ TABLAS: las del DETALLE, y el detalle lo SEÑALAN los movimientos que la lectura base ya
//     capturó: la rejilla que los contiene da la FIRMA de columnas del detalle, y son detalle todas
//     las rejillas del documento con esa firma (la continuación en la página siguiente y la tabla
//     de una tarjeta adicional reimprimen las mismas columnas). NO se usa la «primera rejilla con
//     tres filas fechadas» de §B11-GEO: MEDIDO sobre unique 2026-06, ésa es una tabla de la PORTADA
//     (página 2), y releer su columna no toca el detalle. Ni la portada ni el resumen ni el pie ni la
//     sección a meses —que el banco dibuja con OTRA firma de columnas— se releen: el saldo de la
//     aserción y los totales del pie siguen saliendo de la lectura de página completa.
//   · QUÉ COLUMNA: las `celdas` finales de la rejilla, que el PERFIL declara (en este emisor dos: la
//     del signo y la del importe — medido en las 25 rejillas de detalle de las tres tarjetas, las
//     mismas seis verticales). El recorte arranca en la raya que ABRE la celda del signo y no en la
//     del importe: así ningún glifo del monto queda partido por el borde del recorte ni se lee la raya
//     pegada a él.
//   · QUÉ TRAMOS: de ≤ `renglones` renglones, cortados en las rayas HORIZONTALES que atraviesan la
//     tabla (el mismo criterio con que `rejillasDePagina` cuenta sus renglones). Ni una coordenada
//     escrita: el corte cae donde el banco dibujó el borde de un renglón.
// Sin rayas no hay rectángulo y no se relee nada: ciego no es verde.

import { horizontales, TOL_ALINEACION } from "./pdf-rayas.mjs";
import { fusionarColineales, FRACCION_DE_SOLAPE, rejillasDePagina, mismaFirmaDeColumnas } from "./rejilla.mjs";
import { combinarPorRegion } from "./ocr-regiones.mjs";

/** Los motivos con que la relectura de la columna NO se arma, cerrados. */
export const NEGATIVAS_DE_COLUMNA = Object.freeze({
  "sin-filas-de-referencia": "la lectura base no capturó ningún movimiento: no hay nada que señale cuál de las tablas dibujadas es el detalle",
  "sin-tabla-dibujada": "ningún movimiento capturado cae dentro de una tabla dibujada (sin capa vectorial, o el detalle no está dibujado): no hay columna que recortar",
  "detalle-ambiguo": "los movimientos capturados caen en tablas de firmas de columnas DISTINTAS en igual número: no se elige cuál es el detalle",
  "rejilla-sin-columna-de-importes": "la tabla del detalle no tiene las celdas que el perfil declara para el importe",
  "configuracion-invalida": "el perfil declara la relectura con un tamaño de tramo o un número de celdas que no son enteros positivos",
});

/** Las rayas horizontales que ATRAVIESAN la rejilla: sus bordes de renglón, por su centro.
 *  Exportada porque la relectura de la franja de fechas y descripción (`relectura-franja.mjs`) corta
 *  sus tramos y sus renglones en los MISMOS bordes: dos definiciones del borde de un renglón dejarían
 *  a las dos relecturas cortando la misma tabla en lugares distintos. */
export function bordesDeRenglon(rayas, rej) {
  const ancho = rej.x2 - rej.x;
  const ys = horizontales(fusionarColineales(rayas))
    .filter((h) => Math.min(h.x2, rej.x2) - Math.max(h.x, rej.x) >= FRACCION_DE_SOLAPE * ancho)
    .map((h) => (h.y + h.y2) / 2)
    .filter((y) => y > rej.y + TOL_ALINEACION && y < rej.y2 - TOL_ALINEACION)
    .sort((a, b) => a - b);
  const bordes = [rej.y];
  for (const y of ys) if (y - bordes[bordes.length - 1] > TOL_ALINEACION) bordes.push(y);
  bordes.push(rej.y2);
  return bordes;
}

/**
 * LAS TABLAS DEL DETALLE, señaladas por los movimientos ya capturados. PURA.
 *
 * Cada fila capturada trae su página y su banda (`pagina`, `y0`): cae en la rejilla de su página
 * que la encierra. La firma de columnas con MÁS filas es la del detalle; un empate entre firmas
 * distintas NO se desempata (`detalle-ambiguo`). Devuelve, en orden de documento, todas las rejillas
 * con esa firma.
 */
export function tablasDelDetalle(paginas, filas) {
  if (!Array.isArray(filas) || !filas.length) return { ok: false, motivo: "sin-filas-de-referencia" };
  const todas = [];
  for (const pg of paginas || []) {
    if (!Array.isArray(pg.rayas)) continue;
    for (const rej of rejillasDePagina(pg.rayas)) todas.push({ pagina: pg.numero, rejilla: rej, filas: 0 });
  }
  for (const f of filas) {
    if (!Number.isFinite(f?.y0)) continue;
    const t = todas.find((x) => x.pagina === f.pagina
      && f.y0 >= x.rejilla.y - TOL_ALINEACION && f.y0 <= x.rejilla.y2 + TOL_ALINEACION);
    if (t) t.filas++;
  }
  // Las firmas, con cuántas filas capturadas encierra cada una.
  const firmas = [];
  for (const t of todas.filter((x) => x.filas > 0)) {
    const g = firmas.find((x) => mismaFirmaDeColumnas(x.rejilla, t.rejilla));
    if (g) g.filas += t.filas; else firmas.push({ rejilla: t.rejilla, filas: t.filas });
  }
  if (!firmas.length) return { ok: false, motivo: "sin-tabla-dibujada" };
  firmas.sort((a, b) => b.filas - a.filas);
  if (firmas.length > 1 && firmas[1].filas === firmas[0].filas) return { ok: false, motivo: "detalle-ambiguo" };
  const firma = firmas[0].rejilla;
  return { ok: true, tablas: todas.filter((t) => mismaFirmaDeColumnas(firma, t.rejilla)) };
}

/**
 * LA COLUMNA DE IMPORTES DEL DETALLE, como la dibuja el documento: un rectángulo por tabla (la
 * región que manda en la combinación) y los TRAMOS en que se lee. PURA. Mira sólo cajas y rayas,
 * más la página y la banda de los movimientos ya capturados (para saber cuál tabla es el detalle).
 *
 * @param {Array<{numero, palabras, rayas?}>} paginas la lectura BASE (la del refuerzo), con sus rayas
 * @param {{renglones:number, celdas:number, filas:Array<{pagina,y0}>}} cfg lo que el perfil declara
 *   (`relecturaColumnaOcr`) más las filas que la extracción de la BASE capturó
 * @returns {{ok:false, motivo:string} | {ok:true, tablas:number, regiones:Array<{numero,x0,x1,y0,y1}>,
 *   tramos:Array<{numero,x0,x1,y0,y1,region:number,cierra:boolean}>}}
 *   `cierra` marca el último tramo de cada región (su borde de abajo es CERRADO, ver `regionesLeidas`).
 */
export function columnaDeImportes(paginas, { renglones, celdas, filas } = {}) {
  if (!Number.isInteger(renglones) || renglones < 1 || !Number.isInteger(celdas) || celdas < 1) {
    return { ok: false, motivo: "configuracion-invalida" };
  }
  const det = tablasDelDetalle(paginas, filas);
  if (!det.ok) return det;
  const regiones = [];
  const tramos = [];
  for (const { pagina, rejilla: rej } of det.tablas) {
    // Hacen falta las celdas declaradas y AL MENOS una más a su izquierda: un recorte que fuera la
    // tabla entera sería la página completa con otro nombre (la lectura que ya falló).
    if (rej.columnas.length < celdas + 2) return { ok: false, motivo: "rejilla-sin-columna-de-importes" };
    const x0 = rej.columnas[rej.columnas.length - 1 - celdas];
    const x1 = rej.x2;
    const pg = (paginas || []).find((p) => p.numero === pagina);
    const bordes = bordesDeRenglon(pg?.rayas || [], rej);
    const region = regiones.length;
    regiones.push({ numero: pagina, x0, x1, y0: rej.y, y1: rej.y2 });
    for (const t of trozosDeTabla(bordes, renglones)) tramos.push({ numero: pagina, x0, x1, ...t, region });
  }
  return { ok: true, tablas: regiones.length, regiones, tramos };
}

/**
 * LOS TRAMOS de una tabla: de ≤ `renglones` renglones, cortados en sus bordes dibujados. PURA. Cada
 * uno lleva `cierra` en el último (su borde de abajo es CERRADO, ver `regionesLeidas`). Una sola
 * definición para las dos relecturas por la rejilla (la columna y la franja): el tope corto ES parte
 * de la cura en las dos, y dos copias del corte se separan.
 */
export function trozosDeTabla(bordes, renglones) {
  const filas = bordes.length - 1;
  const out = [];
  for (let k = 0; k < filas; k += renglones) {
    const fin = Math.min(k + renglones, filas);
    out.push({ y0: bordes[k], y1: bordes[fin], cierra: fin === filas });
  }
  return out;
}

/**
 * Las palabras de cada REGIÓN, juntando lo que leyeron sus tramos. PURA.
 *
 * Cada tramo aporta SÓLO lo que cae dentro de SU rectángulo: el tope en `[y0, y1)` —semiabierto, para
 * que un borde compartido por dos tramos no meta la misma palabra dos veces— salvo el último tramo de
 * la tabla, cerrado como la región. En `x`, el centro de la palabra dentro de la columna. Es la regla
 * de la partición aplicada también entre tramos: un recorte que arrastrara palabras del vecino
 * reintroduciría el duplicado por la puerta de atrás.
 *
 * @param {object} columna la salida `ok` de `columnaDeImportes`
 * @param {Array<{palabras:Array}>} lecturas una por tramo, en el MISMO orden, ya en puntos de PÁGINA
 * @returns {Array<{numero,x0,x1,y0,y1,palabras}>} las regiones, listas para `combinarPorRegion`
 */
export function regionesLeidas(columna, lecturas) {
  if (!Array.isArray(lecturas) || lecturas.length !== columna.tramos.length) {
    const e = new Error("relectura-columna: una lectura por tramo, en el mismo orden");
    e.codigo = "lecturas-desalineadas";
    throw e;
  }
  const regiones = columna.regiones.map((r) => ({ ...r, palabras: [] }));
  for (const [i, t] of columna.tramos.entries()) {
    for (const w of lecturas[i]?.palabras || []) {
      const cx = (w.x + w.x2) / 2;
      const enY = w.y >= t.y0 && (t.cierra ? w.y <= t.y1 : w.y < t.y1);
      if (enY && cx >= t.x0 && cx <= t.x1) regiones[t.region].palabras.push(w);
    }
  }
  return regiones;
}

/**
 * La lectura con la columna releída: la BASE fuera de la columna, los recortes dentro. PURA. La
 * partición la hace `combinarPorRegion` —la misma regla de §H1, con rectángulos— y sus negativas
 * (`regiones-solapadas`, `region-invertida`, `region-sin-pagina`) suben tal cual.
 */
export function releerColumna(base, columna, lecturas) {
  return combinarPorRegion(base, regionesLeidas(columna, lecturas));
}
