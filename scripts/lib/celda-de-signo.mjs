// celda-de-signo — ¿QUÉ SIGNO IMPRIMIÓ EL BANCO EN LA CELDA DE ESTE RENGLÓN? PURO (SPEC-F2§B11-SIGNO).
//
// `glifo-de-signo.mjs` decide la FORMA de un sello y `pdf-rayas.mjs` dice DÓNDE está cada sello y
// cada raya. Este módulo junta las dos con un renglón del detalle: encuentra la celda de signo que
// la tabla DIBUJA para ese renglón y pregunta qué sello hay adentro. No sabe qué es un importe ni
// una fecha —recibe cajas, y del renglón sólo mira la caja de la palabra que lo ABRE—, así que no
// puede filtrarse contenido por acá.
//
// ── DE DÓNDE SALE LA CELDA: DEL DOCUMENTO, NI UNA COORDENADA ────────────────────────────────
//   · QUÉ TABLA: la rejilla dibujada que contiene la palabra que ABRE el renglón (su fecha, la
//     misma que el perfil usa para decir qué abre un movimiento).
//   · QUÉ COLUMNA: la celda que el PERFIL declara contando desde la derecha (`celda`; en este emisor
//     la 2ª: signo + importe, las dos celdas finales que §B11-COLUMNA ya midió en las 25 rejillas de
//     detalle de las tres tarjetas). Sus bordes son las verticales dibujadas.
//   · QUÉ RENGLÓN: entre las rayas horizontales que ATRAVIESAN la tabla (el criterio con que
//     `rejillasDePagina` cuenta sus renglones), la celda cuyo borde de ARRIBA está más cerca del tope
//     de esa palabra (ver la nota en `signoDeFila`: el tope del OCR puede asomar sobre la raya).
//
// ── FAIL-CLOSED HACIA EL COMPORTAMIENTO DE SIEMPRE ──────────────────────────────────────────
// Cada camino que no termina en UN sello con forma de signo devuelve `signo: null` con su motivo, y
// quien pregunta (la composición) decide la clase como hoy: por el ancla, o por el default. Leer el
// signo nunca puede inventar una dirección: sólo la toma de la celda que el banco dibujó para ese
// renglón. Y un renglón cuyas palabras no caben en UN renglón impreso (media celda, la vara de
// §B11-PARTIDA) no recibe signo: no se sabe de cuál de los dos es.

import { horizontales, TOL_ALINEACION } from "./pdf-rayas.mjs";
import { rejillasDePagina, fusionarColineales, dentroDeLaRejilla, FRACCION_DE_SOLAPE } from "./rejilla.mjs";

/** Por qué un renglón NO recibe signo. CERRADO; cada uno deja la clase como la decide hoy el perfil. */
export const SIN_SIGNO = Object.freeze({
  "sin-lectura-de-sellos": "la página no trae la lectura de sus sellos (el perfil no lee la capa estructural, o el PDF no se pudo leer)",
  "sin-rejilla": "la página no dibuja rayas: no hay celda de signo que mirar",
  "fila-fuera-de-la-tabla": "la palabra que abre el renglón no cae dentro de ninguna tabla dibujada",
  "tabla-sin-celda-de-signo": "la tabla del renglón no tiene la celda de signo que el perfil declara",
  "sin-celda": "no hay dos rayas horizontales que encierren el renglón",
  "fila-en-dos-renglones": "las palabras del renglón no caben en un renglón impreso (media celda): no se sabe de cuál es el signo",
  "celda-sin-sello": "la celda de signo de ese renglón no tiene ningún sello",
  "celda-con-varios-sellos": "la celda de signo de ese renglón tiene más de un sello: no se elige",
  "sello-sin-forma-de-signo": "el sello de la celda no tiene forma de `+` ni de `-`",
});

/** Las rejillas y las horizontales de una página, una vez (las rayas son de la página). */
const memo = new WeakMap();
function geometria(rayas) {
  if (!memo.has(rayas)) {
    memo.set(rayas, { rejillas: rejillasDePagina(rayas), horizontales: horizontales(fusionarColineales(rayas)) });
  }
  return memo.get(rayas);
}

/**
 * EL SIGNO IMPRESO EN LA CELDA DE UN RENGLÓN. PURA.
 *
 * @param {Array<{x,y,x2}>} fila   las palabras del renglón; la PRIMERA es la que lo abre (su fecha)
 * @param {{rayas?:Array, glifos?:Array<{x,y,x2,y2,forma}>}} pagina  la página, con su capa estructural
 * @param {{celda:number}} cfg  la celda de signo, contando desde la DERECHA (1 = la última)
 * @returns {{signo:"+"|"-"|null, motivo:string|null}}
 */
export function signoDeFila(fila, pagina, { celda } = {}) {
  const no = (motivo) => ({ signo: null, motivo });
  if (!Array.isArray(pagina?.glifos)) return no("sin-lectura-de-sellos");
  if (!Array.isArray(pagina.rayas) || pagina.rayas.length === 0) return no("sin-rejilla");
  const abre = Array.isArray(fila) ? fila[0] : null;
  if (!abre || ![abre.x, abre.x2, abre.y].every(Number.isFinite)) return no("fila-fuera-de-la-tabla");
  const { rejillas, horizontales: hs } = geometria(pagina.rayas);
  const rej = rejillas.find((r) => dentroDeLaRejilla(r, abre));
  if (!rej) return no("fila-fuera-de-la-tabla");
  const n = rej.columnas.length;
  // Las celdas declaradas y AL MENOS una más a su izquierda (la vara de §B11-COLUMNA): una tabla con
  // menos columnas no es la del detalle, y su «penúltima celda» sería otra cosa.
  if (!Number.isInteger(celda) || celda < 1 || n < celda + 2) return no("tabla-sin-celda-de-signo");
  const xa = rej.columnas[n - 1 - celda], xb = rej.columnas[n - celda];
  const ancho = rej.x2 - rej.x;
  const ys = [];
  for (const y of hs.filter((h) => Math.min(h.x2, rej.x2) - Math.max(h.x, rej.x) >= FRACCION_DE_SOLAPE * ancho)
    .map((h) => (h.y + h.y2) / 2).sort((a, b) => a - b)) {
    if (!ys.length || y - ys[ys.length - 1] > TOL_ALINEACION) ys.push(y);
  }
  // LA CELDA DEL RENGLÓN ES LA DE LA RAYA MÁS CERCANA AL TOPE DE SU PRIMERA PALABRA, y no «la que
  // contiene ese tope». MEDIDO (tesseract 450 sobre un estado real de Fiesta): el tope de una línea
  // de OCR puede quedar unas décimas de punto ARRIBA de la raya que abre su celda, y con la regla de
  // «contiene» el renglón se llevaba el signo del renglón de ARRIBA —un abono con ancla leído contra
  // el `+` de su vecino—. El tope de un texto está cerca del BORDE DE ARRIBA de su celda (pegado,
  // o unas décimas de cualquier lado): nunca cerca del de abajo. Si la raya más cercana no está a
  // menos de MEDIA celda (la vara de §B11-PARTIDA), el renglón queda entre dos y no recibe signo.
  let k = -1;
  for (let i = 0; i < ys.length; i++) if (k < 0 || Math.abs(ys[i] - abre.y) < Math.abs(ys[k] - abre.y)) k = i;
  if (k < 0 || k === ys.length - 1) return no("sin-celda");
  const arriba = ys[k], abajo = ys[k + 1];
  if (2 * Math.abs(abre.y - arriba) >= abajo - arriba) return no("fila-en-dos-renglones");
  const topes = fila.map((w) => w.y).filter(Number.isFinite);
  if (2 * (Math.max(...topes) - Math.min(...topes)) >= abajo - arriba) return no("fila-en-dos-renglones");
  const enCelda = pagina.glifos.filter((g) => {
    const cx = (g.x + g.x2) / 2, cy = (g.y + g.y2) / 2;
    return cx > xa && cx < xb && cy > arriba && cy < abajo;
  });
  if (enCelda.length === 0) return no("celda-sin-sello");
  if (enCelda.length > 1) return no("celda-con-varios-sellos");
  if (enCelda[0].forma !== "+" && enCelda[0].forma !== "-") return no("sello-sin-forma-de-signo");
  return { signo: enCelda[0].forma, motivo: null };
}
