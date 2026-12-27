// relectura-franja — SPEC-F2§B11-FRANJA: releer la franja FECHAS + DESCRIPCIÓN del detalle con el
// MISMO motor y la MISMA resolución que la lectura del refuerzo, recortada por la tabla que el
// documento DIBUJA, y RELLENAR CON ELLA SÓLO LAS CELDAS QUE LA BASE DEJÓ VACÍAS. PURO: recibe páginas
// ya leídas (con su capa vectorial) y devuelve rectángulos y páginas; quien rasteriza y lee los
// recortes es `extraer-paginas.mjs` (`leerRecortes`), y se le inyecta a `extenderConFranja`.
//
// ── QUÉ CURA, MEDIDO (informe `finanzas-likeu-2026-08-diagnostico`, 2026-10-05, §3 y §4c) ───────
// En `santander/likeu 2026-08` la lectura del refuerzo (Vision 600, página completa) NO devuelve
// NADA en las dos celdas de FECHA de 15 renglones contiguos de la página 4 (y en dos de ellos
// tampoco en la descripción), aunque sí lee su importe. Sin fecha al frente la fila no es candidata:
// se pierde en silencio. No es una fila partida, ni el dpi (300/450 leen las fechas y pierden otra
// cosa; 800 vacía más), ni las rayas: es el detector de Vision sobre la página entera, la MISMA
// clase que la columna de importes (§B11-COLUMNA) en otra columna. **Los mismos píxeles, recortados
// a la franja fechas + descripción, se leen.** Releída así y rellenando sólo lo vacío, la lectura
// llega a 51 de 51 renglones con los 51 importes del refuerzo intactos, y es neutra en los otros 10
// meses medidos.
//
// ── POR QUÉ RELLENAR Y NO PARTICIONAR (la diferencia con la columna) ─────────────────────────────
// Medido sobre el mismo documento: la franja como PARTICIÓN (dentro manda el recorte) llega a 50 y
// reemplaza una fecha BUENA del refuerzo por una ilegible (`fecha-no-legible`); la columna de fechas
// sola, angosta, lee peor (45 en partición, 48 rellenando). Lo que lleva a 51 es la franja ANCHA
// (fechas y descripción juntas) y la regla de la CELDA: una celda donde la base trae algo se queda
// con lo que trae la base, entera; sólo una celda donde la base no trae NADA toma lo del recorte.
//
// ── SÓLO SOBRE LO QUE YA SE PERDÍA ────────────────────────────────────────────────────────────
// Un renglón dibujado que encierra un movimiento que la base YA capturó no se toca (ni sus celdas
// vacías): así ninguna fila que hoy se lee puede cambiar, ni su descripción. La relectura sólo puede
// convertir un renglón que no era candidato en uno que lo es (la misma garantía de §B11-PARTIDA).
//
// ── ANCLADO AL RENGLÓN DIBUJADO, CELDA POR CELDA ──────────────────────────────────────────────
// Un recorte arma sus líneas por su cuenta, y medido: con algunos tamaños de tramo la fecha del
// recorte queda a más de la tolerancia de `agruparFilas` (3 pt) de su importe y la fila se parte en
// dos bandas. Por eso lo agregado a cada CELDA se TRASLADA, rígido, para que su tope más alto quede a
// la altura de la palabra más alta que la base ya tenía en ESE renglón (en el refuerzo, casi siempre
// el importe). Por CELDA y no por renglón, MEDIDO con Vision de verdad (`falsar-relectura-franja.sh`):
// en el recorte, las dos fechas de UN renglón pueden salir con cajas de línea a casi 4 pt una de otra;
// trasladadas juntas conservan ese desnivel, la de CARGO encabeza la banda y la fila entra con la
// fecha equivocada —algo que el cuadre no ve—. Rígido dentro de la celda conserva su orden (y, x):
// una descripción de dos líneas sigue siendo de dos líneas. Si la traslación sacara alguna palabra de
// su renglón dibujado, esa celda NO se traslada: nada sale nunca del renglón donde el documento lo
// dibujó. Sin palabras de la base en el renglón no hay a qué anclar y lo agregado se queda a la altura
// que leyó el recorte.
//
// ── QUÉ NO ES ──────────────────────────────────────────────────────────────────────────────────
// No es el consenso descartado (#111): no mezcla dos motores ni elige un valor entre dos lecturas;
// es la MISMA lectura —mismo motor, mismo ráster, mismo dpi— con otra ventana, y donde las dos
// trajeran algo gana la base sin preguntar. Tampoco es una lectura mejor: va DETRÁS de la compuerta
// del refuerzo (cuadre exacto, los dos lados) en el carril automático, y en el carril manual es sólo
// la BASE que el capitán corrige —el juez de salida no cambia—.
//
// ── DE DÓNDE SALE EL RECTÁNGULO: DEL DOCUMENTO ─────────────────────────────────────────────────
// Las tablas del detalle son las MISMAS de la columna (`tablasDelDetalle`: la firma de columnas que
// encierra los movimientos ya capturados); la franja son las `celdas` INICIALES que el perfil declara
// (en este emisor tres: fecha de operación, fecha de cargo, descripción — las 25 rejillas de detalle
// de las tres tarjetas dibujan las mismas seis verticales); los tramos y los renglones, las rayas
// horizontales (`bordesDeRenglon`, `trozosDeTabla`, las de la columna). Sin rayas no hay franja.

import { TOL_ALINEACION } from "./pdf-rayas.mjs";
import { TOL_BANDA } from "./pdf-estado.mjs";
import { tablasDelDetalle, bordesDeRenglon, trozosDeTabla, NEGATIVAS_DE_COLUMNA } from "./relectura-columna.mjs";

/** Los motivos con que la relectura de la franja NO se arma, cerrados. Los que comparte con la
 *  columna (las mismas tablas, la misma configuración) se glosan UNA vez, allá. */
export const NEGATIVAS_DE_FRANJA = Object.freeze({
  "sin-filas-de-referencia": NEGATIVAS_DE_COLUMNA["sin-filas-de-referencia"],
  "sin-tabla-dibujada": NEGATIVAS_DE_COLUMNA["sin-tabla-dibujada"],
  "detalle-ambiguo": NEGATIVAS_DE_COLUMNA["detalle-ambiguo"],
  "rejilla-sin-franja": "la tabla del detalle no tiene las celdas iniciales que el perfil declara para las fechas y la descripción, más al menos una a su derecha",
  "configuracion-invalida": NEGATIVAS_DE_COLUMNA["configuracion-invalida"],
});

const centro = (w) => (w.x + w.x2) / 2;

/**
 * LA FRANJA FECHAS + DESCRIPCIÓN DEL DETALLE, como la dibuja el documento: un rectángulo por tabla,
 * sus celdas (las verticales de la franja), sus renglones (los bordes dibujados) y los TRAMOS en que
 * se lee. PURA.
 *
 * @param {Array<{numero, palabras, rayas?}>} paginas la lectura BASE (la del refuerzo), con sus rayas
 * @param {{renglones:number, celdas:number, filas:Array<{pagina,y0}>}} cfg lo que el perfil declara
 *   (`relecturaFranjaOcr`: `celdas` son las INICIALES) más las filas que la extracción de la BASE capturó
 * @returns {{ok:false, motivo:string} | {ok:true, tablas:number,
 *   regiones:Array<{numero,x0,x1,y0,y1,tabla:{x,x2},columnas:number[],bordes:number[]}>,
 *   tramos:Array<{numero,x0,x1,y0,y1,region:number,cierra:boolean}>}}
 */
export function franjaDeFechasYDescripcion(paginas, { renglones, celdas, filas } = {}) {
  if (!Number.isInteger(renglones) || renglones < 1 || !Number.isInteger(celdas) || celdas < 1) {
    return { ok: false, motivo: "configuracion-invalida" };
  }
  const det = tablasDelDetalle(paginas, filas);
  if (!det.ok) return det;
  const regiones = [];
  const tramos = [];
  for (const { pagina, rejilla: rej } of det.tablas) {
    // Hacen falta las celdas declaradas y AL MENOS una más a su derecha (la del monto): un recorte que
    // fuera la tabla entera sería la página completa con otro nombre (la lectura que ya falló).
    if (rej.columnas.length < celdas + 2) return { ok: false, motivo: "rejilla-sin-franja" };
    const x0 = rej.x;
    const x1 = rej.columnas[celdas];
    const pg = (paginas || []).find((p) => p.numero === pagina);
    const bordes = bordesDeRenglon(pg?.rayas || [], rej);
    const region = regiones.length;
    regiones.push({
      numero: pagina, x0, x1, y0: rej.y, y1: rej.y2,
      tabla: { x: rej.x, x2: rej.x2 }, columnas: rej.columnas.slice(0, celdas + 1), bordes,
    });
    for (const t of trozosDeTabla(bordes, renglones)) tramos.push({ numero: pagina, x0, x1, ...t, region });
  }
  return { ok: true, tablas: regiones.length, regiones, tramos };
}

/**
 * ¿En qué renglón dibujado cae un tope? El índice `i` tal que `tope + TOL_BANDA` cae en
 * `[bordes[i], bordes[i+1])` (el último, cerrado), o `-1`. MEDIDO sobre likeu 2026-08 (Vision 600):
 * el tope de una palabra cae de 2 pt ARRIBA a 3.5 pt ABAJO del borde de su renglón (renglones de 9
 * pt), porque el motor da el tope de la CAJA de la línea y esa caja asoma sobre la raya. Con el tope
 * crudo, una palabra que asoma se iría al renglón de arriba: su celda parecería vacía donde no lo
 * está, y llena la de arriba. Un tope a menos de la tolerancia de banda de un borde está, para este
 * repo, a la altura de ese borde (`agruparFilas`): pertenece al renglón que abre ahí.
 */
export function renglonDelTope(bordes, y) {
  if (!Number.isFinite(y) || !Array.isArray(bordes) || bordes.length < 2) return -1;
  const v = y + TOL_BANDA;
  const n = bordes.length - 1;
  for (let i = 0; i < n; i++) {
    if (v >= bordes[i] && (i === n - 1 ? v <= bordes[i + 1] : v < bordes[i + 1])) return i;
  }
  return -1;
}

/**
 * Las páginas de la BASE con las celdas vacías de la franja RELLENADAS por los recortes. PURA.
 *
 * Por cada renglón dibujado de cada tabla de la franja que NO encierra un movimiento capturado por la
 * base, y por cada celda de la franja donde la base no trae NINGUNA palabra (centro en la celda, tope
 * en el renglón, `renglonDelTope`), se agregan las palabras que el recorte de ese renglón trae en esa
 * celda. Lo agregado a cada celda se traslada rígido a la altura de la palabra más alta de la base en
 * ese renglón, salvo que la traslación sacara alguna del renglón (ver la cabecera). Las palabras de la
 * base no se mueven ni se quitan, nunca.
 *
 * @param {Array} base las páginas de la lectura base
 * @param {object} franja la salida `ok` de `franjaDeFechasYDescripcion`
 * @param {Array<{palabras:Array}>} lecturas una por tramo, en el MISMO orden, ya en puntos de PÁGINA
 * @param {{filas?:Array<{pagina,y0,y1?}>}} [opts] los movimientos que la base YA capturó
 * @returns {{paginas:Array, celdas:number, palabras:number, renglones:number, anclados:number}}
 *   `celdas`/`palabras` cuentan lo agregado, `renglones` los renglones que recibieron algo y
 *   `anclados` cuántas de esas celdas se trasladaron. Conteos: leak-safe.
 */
export function rellenarCeldasVacias(base, franja, lecturas, { filas = [] } = {}) {
  if (!Array.isArray(lecturas) || lecturas.length !== franja.tramos.length) {
    const e = new Error("relectura-franja: una lectura por tramo, en el mismo orden");
    e.codigo = "lecturas-desalineadas";
    throw e;
  }
  // Lo de cada recorte, por renglón, y SÓLO de los renglones de SU tramo: un recorte que aportara a un
  // renglón de otro tramo metería la misma palabra dos veces. (En `x` no hace falta preguntar acá: sólo
  // se agrega lo que cae en una CELDA de la franja, y las celdas están dentro del recorte.)
  const delRecorte = franja.regiones.map(() => new Map());
  for (const [i, t] of franja.tramos.entries()) {
    const { bordes } = franja.regiones[t.region];
    for (const w of lecturas[i]?.palabras || []) {
      const k = renglonDelTope(bordes, w.y);
      if (k < 0 || bordes[k] < t.y0 || bordes[k + 1] > t.y1) continue;
      const m = delRecorte[t.region];
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(w);
    }
  }
  const agregadas = new Map();
  let celdas = 0, palabras = 0, renglones = 0, anclados = 0;
  for (const [r, reg] of franja.regiones.entries()) {
    const pg = (base || []).find((p) => p.numero === reg.numero);
    const enLaTabla = (w) => centro(w) >= reg.tabla.x - TOL_ALINEACION && centro(w) <= reg.tabla.x2 + TOL_ALINEACION;
    const deLaBase = new Map();
    for (const w of (pg?.palabras || []).filter(enLaTabla)) {
      const k = renglonDelTope(reg.bordes, w.y);
      if (k < 0) continue;
      if (!deLaBase.has(k)) deLaBase.set(k, []);
      deLaBase.get(k).push(w);
    }
    // Un renglón con un movimiento ya capturado no se toca: ninguna fila que hoy se lee cambia.
    const ocupados = new Set();
    for (const f of filas || []) {
      if (f?.pagina !== reg.numero) continue;
      for (const y of [f.y0, f.y1]) { const k = renglonDelTope(reg.bordes, y); if (k >= 0) ocupados.add(k); }
    }
    for (const [k, delCorte] of delRecorte[r]) {
      if (ocupados.has(k)) continue;
      const enBase = deLaBase.get(k) || [];
      const altura = enBase.length ? Math.min(...enBase.map((w) => w.y)) : null;
      const nuevas = [];
      for (let j = 0; j < reg.columnas.length - 1; j++) {
        const enCelda = (w) => centro(w) >= reg.columnas[j] && centro(w) < reg.columnas[j + 1];
        if (enBase.some(enCelda)) continue; // la celda NO está vacía: manda la base, entera
        const aca = delCorte.filter(enCelda);
        if (!aca.length) continue;
        celdas++;
        let dy = 0;
        if (altura !== null) {
          const d = altura - Math.min(...aca.map((w) => w.y));
          if (aca.every((w) => renglonDelTope(reg.bordes, w.y + d) === k)) dy = d;
        }
        if (dy !== 0) anclados++;
        for (const w of aca) nuevas.push({ ...w, y: w.y + dy });
      }
      if (!nuevas.length) continue;
      renglones++;
      palabras += nuevas.length;
      const lista = agregadas.get(reg.numero) || [];
      lista.push(...nuevas);
      agregadas.set(reg.numero, lista);
    }
  }
  const paginas = (base || []).map((pg) => {
    const extra = agregadas.get(pg.numero);
    if (!extra?.length) return { ...pg };
    // Orden estable (y, x), el de `combinarPorRegion`: una salida determinista hace comparables dos corridas.
    const todas = [...(pg.palabras || []), ...extra].sort((a, b) => a.y - b.y || a.x - b.x);
    return { ...pg, palabras: todas };
  });
  return { paginas, celdas, palabras, renglones, anclados };
}

/**
 * LA LECTURA EXTENDIDA: la base con la franja releída y sus celdas vacías rellenadas. PURA salvo por
 * `leer`, que se INYECTA (en el CLI, `leerRecortes` con el motor y el dpi del refuerzo): así la
 * ingesta y el instrumento de fill rate componen lo mismo con una sola definición.
 *
 * @param {Array} base las páginas de la lectura base (la del refuerzo)
 * @param {{renglones:number, celdas:number, filas:Array}} cfg lo que el perfil declara más las filas
 *   que la extracción de la BASE capturó
 * @param {(tramos:Array)=>Array<{palabras:Array}>} leer lee los tramos (puede lanzar)
 * @returns {{ok:false, motivo:string} | {ok:true, franja:{tablas:number, regiones:Array, tramos:Array},
 *   paginas:Array, celdas:number, palabras:number, renglones:number, anclados:number}}
 */
export function extenderConFranja(base, { renglones, celdas, filas } = {}, leer) {
  const franja = franjaDeFechasYDescripcion(base, { renglones, celdas, filas });
  if (!franja.ok) return franja;
  const relleno = rellenarCeldasVacias(base, franja, leer(franja.tramos), { filas });
  return { ok: true, franja, ...relleno };
}
