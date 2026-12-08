// rejilla — DE LAS RAYAS A LA TABLA, y las dos preguntas que una raya puede contestar. PURO.
//
// `pdf-rayas.mjs` dice DÓNDE hay tinta que no es texto. Este módulo decide qué parte de esa tinta
// es una TABLA, y contesta las dos mitades de la línea de investigación de §B11-GEO:
//
//   (a) ¿la raya ESTORBA? — ¿le pasa por encima a las palabras, o se les pega tanto que el OCR se
//       la come? Ése fue el mal de hsbc (recibo 0142) y su cura fue QUITARLA antes de rasterizar.
//   (b) ¿la raya INFORMA? — ¿declara dónde empiezan y acaban las celdas?
//
// LAS DOS SE MIDEN Y NINGUNA SE HEREDA. Que el mecanismo se parezca al de hsbc no dice cuál de
// las dos necesita santander: hsbc dibujaba ~1 600 líneas y santander de 6 900 a 10 800, y ésa es
// justamente la razón para no suponer que es el mismo fenómeno. Quien contesta es el bloque (f) de
// `ops/dev/sondeo.sh` corrido sobre los documentos reales.
//
// ── LO QUE ESTE MÓDULO NO SABE, A PROPÓSITO ─────────────────────────────────────────────────
// No sabe qué dice una palabra. Recibe CAJAS (`{x,y,x2,y2}`) y devuelve conteos y coordenadas: no
// hay un `texto` en ninguna firma de acá, así que no puede filtrarse un importe ni una descripción
// ni con una bandera. Tampoco sabe qué es una FECHA ni qué es un movimiento — eso es vocabulario
// del lector y vive en `pdf-estado.mjs`, que es quien importa esto y no al revés. Una dependencia
// en el otro sentido habría cerrado un ciclo entre el lector y su instrumento.

import { TOL_ALINEACION, horizontales, verticales } from "./pdf-rayas.mjs";

/**
 * Hueco máximo, en puntos, entre dos rayas COLINEALES para que se fundan en una.
 *
 * POR QUÉ LA FUSIÓN ES EL PRIMER PASO Y NO UNA OPTIMIZACIÓN: una tabla con bordes por CELDA dibuja
 * el costado de cada renglón como un segmento propio, así que la raya que un humano ve como «la
 * línea vertical de la columna» llega como treinta segmentos cortos apilados. Sin fundirlos, ni
 * uno solo alcanza el largo de la tabla y la rejilla no existe. DOS puntos es sub-tipográfico: por
 * debajo de eso el documento está dibujando una línea continua en pedazos, no dos líneas.
 */
export const MAX_HUECO_DE_UNION = 2;

/**
 * Cuánto de una raya tiene que caer DENTRO de la tabla para contarla como suya. La mitad: una raya
 * que asoma más de la mitad hacia afuera pertenece a otra cosa. Es una FRACCIÓN, no una posición.
 */
export const FRACCION_DE_SOLAPE = 0.5;

/**
 * Cuántas rayas VERTICALES hacen una rejilla. TRES, y el canje se declara: con DOS se acepta
 * cualquier CAJA —un recuadro de aviso, el marco de un logo, el borde de la página—, y una caja no
 * es una tabla. Tres significa que el documento dibujó al menos UNA DIVISIÓN INTERNA, que es lo
 * que distingue «acá hay celdas» de «acá hay un rectángulo». El costo de equivocarse hacia arriba
 * es no hallar nada (o sea, lo de hoy); hacia abajo es cortar el detalle donde no hay tabla.
 */
export const MIN_COLUMNAS_DE_REJILLA = 3;

/**
 * Cuántas rayas HORIZONTALES tienen que cruzar la caja para corroborarla como tabla. TRES, el
 * mismo conteo que `MIN_RENGLONES_DE_COLUMNA` usa del lado del texto y por el mismo motivo: tres
 * es lo mínimo que distingue una serie de una coincidencia.
 */
export const MIN_RENGLONES_DE_REJILLA = 3;

/**
 * A qué distancia una raya está PEGADA a una palabra sin cruzarla, en puntos. UNO: es la distancia
 * a la que el rasterizador ya no deja blanco entre las dos y el OCR devuelve el filete como parte
 * del token — el daño que el recibo 0129 midió en hsbc (`[$1,234.00`, y un DÍGITO pegado antes del
 * `$` cuatro veces). Se cuenta aparte de `cruzadas` porque son dos daños distintos con la misma
 * cura, y un instrumento que los sumara no diría cuál está pasando.
 */
export const PEGADA_PT = 1;

/** El solape de dos intervalos, o 0. */
function solape(a0, a1, b0, b1) {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

/**
 * FUNDE LAS RAYAS COLINEALES que se tocan. Una horizontal se funde con otra que comparte su `y`
 * (dentro de `TOL_ALINEACION`) y cuyo tramo en `x` se solapa o queda a menos de `MAX_HUECO_DE_UNION`.
 *
 * El resultado conserva el GROSOR como la unión de las cajas de tinta: dos segmentos colineales de
 * distinto grosor dan una raya tan gruesa como el más grueso, que es lo que el papel muestra.
 */
export function fusionarColineales(rayas) {
  const out = [];
  for (const orient of ["horizontal", "vertical"]) {
    const eje = orient === "horizontal" ? "y" : "x";
    const largo = orient === "horizontal" ? "x" : "y";
    const lista = (rayas || []).filter((r) => r.orientacion === orient)
      .map((r) => ({ ...r }))
      .sort((a, b) => (a[eje] + a[`${eje}2`]) / 2 - (b[eje] + b[`${eje}2`]) / 2
        || a[largo] - b[largo]);
    const bandas = [];
    for (const r of lista) {
      const c = (r[eje] + r[`${eje}2`]) / 2;
      const b = bandas.find((x) => Math.abs(x.centro - c) <= TOL_ALINEACION);
      if (b) b.rayas.push(r); else bandas.push({ centro: c, rayas: [r] });
    }
    for (const b of bandas) {
      const orden = b.rayas.sort((p, q) => p[largo] - q[largo]);
      let acc = null;
      for (const r of orden) {
        if (acc && r[largo] - acc[`${largo}2`] <= MAX_HUECO_DE_UNION) {
          acc[`${largo}2`] = Math.max(acc[`${largo}2`], r[`${largo}2`]);
          acc[eje] = Math.min(acc[eje], r[eje]);
          acc[`${eje}2`] = Math.max(acc[`${eje}2`], r[`${eje}2`]);
          acc.piezas += 1;
          continue;
        }
        if (acc) out.push(acc);
        acc = { ...r, piezas: 1 };
      }
      if (acc) out.push(acc);
    }
  }
  return out;
}

/**
 * LAS REJILLAS DE UNA PÁGINA: las tablas que el documento DIBUJA. PURA.
 *
 * ── DE DÓNDE SALE LA EXTENSIÓN DE UNA TABLA, que es la decisión central ─────────────────────
 * **La declara su raya vertical MÁS LARGA** — su costado. Una tabla impresa se cierra a los lados,
 * y ese costado va exactamente de donde empieza a donde acaba. Cualquier otra forma de decidir
 * dónde termina («hasta que haya un hueco de N puntos», «hasta el final de las horizontales»)
 * habría necesitado una constante en puntos, o sea la medición de hoy disfrazada de regla; el
 * costado es un hecho del documento, medido en cada corrida.
 *
 * Después se CORROBORA, igual que `encabezadoDeLaBanda` corrobora su encabezado contra los datos:
 * la caja sólo es una rejilla si otras `MIN_COLUMNAS_DE_REJILLA − 1` verticales caen adentro
 * (columnas) y `MIN_RENGLONES_DE_REJILLA` horizontales la cruzan (renglones). Una raya vertical
 * larga y sola es el margen de la página, no una tabla.
 *
 * Se repite sobre las verticales que sobraron, así que una página con detalle Y sección a meses
 * devuelve DOS rejillas, en orden de aparición.
 *
 * @param {Array} rayas  las de UNA página, en el marco de las palabras
 * @returns {Array<{x,y,x2,y2, columnas:Array<number>, renglones:number}>}  de arriba abajo
 */
export function rejillasDePagina(rayas, opts = {}) {
  const minCols = opts.minColumnas ?? MIN_COLUMNAS_DE_REJILLA;
  const minRen = opts.minRenglones ?? MIN_RENGLONES_DE_REJILLA;
  const fundidas = fusionarColineales(rayas);
  const hs = horizontales(fundidas);
  const libres = verticales(fundidas).slice().sort((a, b) => (b.y2 - b.y) - (a.y2 - a.y));
  const usadas = new Set();
  const out = [];

  for (const costado of libres) {
    if (usadas.has(costado)) continue;
    const y0 = costado.y, y1 = costado.y2;
    const alto = y1 - y0;
    if (alto <= 0) continue;
    // Las verticales que CORREN a lo largo de este costado: sus columnas.
    const cols = libres.filter((v) => !usadas.has(v) && solape(y0, y1, v.y, v.y2) >= FRACCION_DE_SOLAPE * (v.y2 - v.y));
    if (cols.length < minCols) continue;
    const x0 = Math.min(...cols.map((v) => v.x));
    const x1 = Math.max(...cols.map((v) => v.x2));
    // Las horizontales que la CRUZAN: sus renglones. Y la fracción se mide contra el ANCHO DE LA
    // CAJA, no contra el largo de la raya — la diferencia decide. Contra su propio largo, un
    // subrayado de 16 pt metido en una celda «corrobora» una tabla de 540 pt de ancho, y entonces
    // tres adornos dentro de un recuadro pasan por tabla. Lo que corrobora una tabla es una raya
    // que la ATRAVIESA. (Para las verticales la pregunta es la otra —cuánto de la raya corre a lo
    // largo del costado—, y por eso ahí sí se mide contra su propio largo.)
    const ren = hs.filter((h) => h.y2 >= y0 - TOL_ALINEACION && h.y <= y1 + TOL_ALINEACION
      && solape(x0, x1, h.x, h.x2) >= FRACCION_DE_SOLAPE * (x1 - x0));
    if (ren.length < minRen) continue;
    for (const v of cols) usadas.add(v);
    out.push({
      x: x0,
      y: Math.min(y0, ...ren.map((h) => h.y)),
      x2: x1,
      y2: Math.max(y1, ...ren.map((h) => h.y2)),
      columnas: cols.map((v) => (v.x + v.x2) / 2).sort((a, b) => a - b),
      renglones: ren.length,
    });
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * ¿DOS REJILLAS SON LA MISMA TABLA CONTINUADA? Lo dice su firma de COLUMNAS.
 *
 * Una tabla que sigue en la página siguiente reimprime sus columnas en las MISMAS `x` — es el
 * mismo bloque de maquetación. Una sección distinta (la de a meses) las pone en otras. Y esta
 * comparación es EXACTA en el sentido que importa: las `x` salen de la capa vectorial, no del OCR,
 * así que no hay jitter de lectura que perdonar — la holgura es la tipográfica y nada más.
 */
export function mismaFirmaDeColumnas(a, b, tol = TOL_ALINEACION) {
  if (!a || !b || a.columnas.length !== b.columnas.length) return false;
  return a.columnas.every((x, i) => Math.abs(x - b.columnas[i]) <= tol);
}

/**
 * ── UNA PALABRA DE ESTE REPO NO TIENE ALTO, Y ESO DECIDE CÓMO SE MIDE (a) ───────────────────
 *
 * En todo el repo una palabra es `{x, y, x2, texto}`: `y` es el TOPE de su tinta y NO hay `y2`.
 * Lo dan así los dos caminos (`parsePaginas` de `pdftotext -bbox` y `parseTsv`, que colapsa la
 * banda de tesseract a su tope), y a `agruparFilas` le alcanza con eso.
 *
 * La primera versión de este módulo lo ignoró y leyó un `w.y2` inexistente: devolvía **cero
 * palabras tocadas sobre un documento con 21 rayas**, en silencio y con cara de medición. El
 * instrumento mintiendo en la dirección que tranquiliza. Lo cazó correr el sondeo de verdad, no
 * los tests. La segunda versión estimó el alto con el paso de renglón, y ahí el defecto era el
 * contrario: la cota se comía el interlineado, así que TODA tabla con separadores daba 40% de
 * palabras «tocadas» y el número dejaba de distinguir nada.
 *
 * LA CURA NO ES UNA ESTIMACIÓN MEJOR: ES PARTIR LA PREGUNTA POR ORIENTACIÓN, porque una de las
 * dos mitades no necesita el alto y es la que importa.
 *
 *   · CONTRA UNA VERTICAL la respuesta es EXACTA: basta la `x` de la raya y el tramo `[x,x2]` de
 *     la palabra. **Y ésa es justo la mitad del daño de hsbc**: lo que 0129 midió pegado al
 *     importe (`[`, `(`, `+`, `|`, `/`, y cuatro veces un DÍGITO antes del `$`) es el borde
 *     IZQUIERDO de la celda, o sea una vertical. Se cuenta `cruzadas` (la raya pasa por dentro del
 *     tramo de la palabra) y `pegadas` (pasa a menos de `PEGADA_PT` de uno de sus bordes).
 *   · CONTRA UNA HORIZONTAL no se emite veredicto: se emite la DISTANCIA, en cubetas, desde el
 *     tope de la tinta hasta la raya más cercana que comparta `x` con la palabra. Son números
 *     exactos y quien los lee sabe qué cuerpo tiene el documento. Inventar el umbral acá sería
 *     inventar el alto con otro nombre.
 *
 * Así no queda ni una cantidad estimada en (a).
 */

/** Las cubetas de distancia a la horizontal más cercana, en puntos. Son DISTANCIAS, no veredictos. */
export const CUBETAS_HORIZONTAL = Object.freeze([2, 6]);

/** ¿Está esta palabra dentro de la rejilla? En `x` es EXACTO; en `y` se compara su TOPE. */
export function dentroDeLaRejilla(rej, w) {
  return !!rej && w.x >= rej.x - TOL_ALINEACION && w.x2 <= rej.x2 + TOL_ALINEACION
    && w.y >= rej.y - TOL_ALINEACION && w.y <= rej.y2 + TOL_ALINEACION;
}

/**
 * (a) ¿LA RAYA ESTORBA? PURA, y sin mirar ni un texto. Ver el bloque de arriba: la mitad vertical
 * es exacta y la horizontal se rinde como distancias.
 *
 * Se cuentan PALABRAS, no encuentros: una palabra cruzada por tres rayas es UNA palabra dañada, y
 * contar encuentros inflaría el número justo en los documentos con más rejilla, que son los que
 * este censo tiene que poder comparar entre sí.
 */
export function encuentrosConLaTinta(rayas, palabras, { pegada = PEGADA_PT } = {}) {
  const hs = (rayas || []).filter((r) => r.orientacion === "horizontal");
  const vs = (rayas || []).filter((r) => r.orientacion === "vertical");
  const horizontal = { "0-2": 0, "2-6": 0, "6+": 0, sin_horizontal: 0 };
  let cruzadas = 0, pegadas = 0, limpias = 0;
  for (const w of palabras || []) {
    let cruza = false, pega = false;
    for (const r of vs) {
      // La palabra y la vertical tienen que coincidir en `y`: el TOPE de la tinta dentro del tramo
      // que la raya recorre. Una vertical de otra banda no le pasa por encima a nadie acá.
      if (w.y < r.y - TOL_ALINEACION || w.y > r.y2 + TOL_ALINEACION) continue;
      const cx = (r.x + r.x2) / 2;
      if (cx > w.x && cx < w.x2) { cruza = true; break; }
      const dx = Math.max(0, Math.max(w.x - r.x2, r.x - w.x2));
      if (dx <= pegada) pega = true;
    }
    if (cruza) cruzadas++;
    else if (pega) pegadas++;
    else limpias++;

    let mejor = null;
    for (const r of hs) {
      if (solape(w.x, w.x2, r.x, r.x2) <= 0) continue;
      const d = Math.max(0, Math.max(w.y - r.y2, r.y - w.y));
      if (mejor === null || d < mejor) mejor = d;
    }
    if (mejor === null) horizontal.sin_horizontal++;
    else if (mejor <= CUBETAS_HORIZONTAL[0]) horizontal["0-2"]++;
    else if (mejor <= CUBETAS_HORIZONTAL[1]) horizontal["2-6"]++;
    else horizontal["6+"]++;
  }
  return { palabras: (palabras || []).length, cruzadas, pegadas, limpias, horizontal };
}

/**
 * (b) ¿LA RAYA INFORMA? — ¿las palabras caben DENTRO de las celdas que la rejilla declara?
 *
 * Una palabra que queda enteramente entre dos verticales consecutivas está EN una celda: la
 * rejilla la delimita. Una que atraviesa una vertical no está en ninguna — o la rejilla no es la
 * de esta tabla, o esa raya no es un borde de columna. Ésa es la diferencia entre una rejilla que
 * informa y un adorno.
 *
 * ESTA MITAD SÍ ES EXACTA: la pertenencia a una celda se decide en `x`, y las `x` de las dos
 * partes —el borde de la palabra y el de la raya— están medidas, ninguna estimada.
 */
export function palabrasEnCeldas(rejilla, palabras) {
  if (!rejilla) return { dentro: 0, en_celda: 0, cruzan_columna: 0 };
  let dentro = 0, enCelda = 0, cruzan = 0;
  for (const w of palabras || []) {
    if (!dentroDeLaRejilla(rejilla, w)) continue;
    dentro++;
    const parte = rejilla.columnas.some((x) => w.x < x - TOL_ALINEACION && w.x2 > x + TOL_ALINEACION);
    if (parte) cruzan++; else enCelda++;
  }
  return { dentro, en_celda: enCelda, cruzan_columna: cruzan };
}

/** Cubetas de distancia de un eje a la vertical que lo cierra, en puntos. Distancias, no veredictos. */
export const CUBETAS_VERTICAL = Object.freeze([2, 8]);

/**
 * La otra mitad de (b): ¿la columna que el TEXTO infiere y la que el BANCO dibujó son la misma?
 *
 * Se rinde como DISTANCIA en cubetas y no como un sí/no, por la misma razón que las horizontales
 * y por un defecto medido: un eje de alineación DERECHA es el borde de la TINTA, y el borde de la
 * CELDA está unos puntos más a la derecha — cuántos, lo decide el relleno que use ese banco, que
 * es justo lo que no sabemos. La primera versión escribió ese relleno como una constante de seis
 * puntos y contestó «ninguna columna del texto tiene raya que la cierre» sobre una tabla
 * enteramente dibujada, porque por el camino de `pdftotext` el borde de la tinta cae en otra `x`
 * que en el fixture. Un umbral inventado convierte una medición en una opinión.
 *
 * Se mira sólo HACIA LA DERECHA: la raya que cierra una columna alineada a la derecha es la que
 * está después de su tinta, no la de la columna anterior.
 */
export function distanciaDeEjeAVertical(ejes, rayas) {
  const vs = verticales(fusionarColineales(rayas)).map((v) => (v.x + v.x2) / 2);
  const out = { "0-2": 0, "2-8": 0, "8+": 0, ninguna: 0 };
  for (const x of ejes || []) {
    const derechas = vs.filter((v) => v - x >= -TOL_ALINEACION).map((v) => v - x);
    if (!derechas.length) { out.ninguna++; continue; }
    const d = Math.min(...derechas);
    if (d <= CUBETAS_VERTICAL[0]) out["0-2"]++;
    else if (d <= CUBETAS_VERTICAL[1]) out["2-8"]++;
    else out["8+"]++;
  }
  return out;
}
