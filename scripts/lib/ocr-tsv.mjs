// ocr-tsv — traduce el TSV de tesseract a la MISMA forma que ya produce
// `pdf-estado.parsePaginas` desde `pdftotext -bbox-layout`.
//
//   pdftotext →  { numero, palabras: [{ x, y, x2, texto }] }
//   tesseract →  left, top, width, height, conf, text
//
// Es la misma cosa con otros nombres. Por eso acá no hay un lector nuevo: hay un
// adaptador. Todo lo que ya está construido —agruparFilas, candidatos, derivarRegla,
// resolverRegla, extraerMovimientos, extraerTotales, verificarContraTotales, señalar,
// perfiles— consume la forma de arriba y sigue funcionando sin tocarse. Lo que a los
// PDFs de Santander les faltaba nunca fue el lector: era la capa de texto que el banco
// no manda. Tesseract la fabrica, con coordenadas.
//
// PURO: no toca disco, no invoca binarios. Se testea con TSV sintético.
//
// EL SEGUNDO DETALLE QUE SOSTIENE TODO — DE DÓNDE SALE LA `y` DE UNA PALABRA.
// Tesseract reporta el `top` de la TINTA, no la línea base. Dentro de una misma fila
// impresa, la tinta de un guion vive en el MEDIO del renglón y la de una mayúscula
// arranca arriba: medido sobre un estado sintético a 300 dpi, el `-` de la columna de signo quedó
// 13 px (=3.1 pt) por debajo del resto — justo encima del `tol = 3.0` de `agruparFilas`.
// La fila se partía en dos y el signo se perdía: un ABONO entraba como CARGO. Nada fallaba;
// sólo dejaba de cuadrar, que es la única razón por la que se vio.
// La estructura de columnas la sigue reconstruyendo `agruparFilas` con las coordenadas —
// eso no cambia. Lo que cambia es que la BANDA vertical de cada palabra se toma de la LÍNEA
// que tesseract ya identificó (`block_num`/`par_num`/`line_num`), no de la forma de su
// glifo: todas las palabras de una línea comparten el `top` más alto de la línea. Si el TSV
// no trae esas columnas, se cae al `top` de la palabra (comportamiento anterior).
//
// EL DETALLE QUE SOSTIENE TODO — LAS UNIDADES.
// `pdftotext -bbox-layout` da coordenadas en PUNTOS (72 por pulgada). Tesseract las da
// en PÍXELES del render, que a 300 dpi son 4.17x más grandes. Y `agruparFilas` agrupa
// filas con `tol = 3.0`, en puntos. Si las coordenadas llegaran en píxeles, esa
// tolerancia sería 4x más chica de lo que corresponde y CADA FILA SE PARTIRÍA EN VARIAS
// —silenciosamente, sin error, produciendo filas a medias que parecen datos. Por eso acá
// se dividen por dpi/72 y las páginas OCR quedan métricamente idénticas a las de texto.
// Es un test, no un comentario: ver "misma agrupación a 72 y a 300 dpi".

const NUM = (s) => { const n = Number(s); return Number.isFinite(n) ? n : null; };

/**
 * @param {string} tsv  salida de `tesseract … tsv` (con encabezado)
 * @param {object} [opts]
 * @param {number} [opts.numero=1]  número de página cuando el TSV trae una sola
 * @param {number} [opts.dpi=300]   dpi con el que se rasterizó (para volver a puntos)
 * @returns {Array<{numero:number, palabras:Array<{x,y,x2,texto,conf}>}>}
 */
export function parseTsv(tsv, { numero = 1, dpi = 300 } = {}) {
  const lineas = String(tsv ?? "").split(/\r?\n/).filter((l) => l !== "");
  if (!lineas.length) return [{ numero, palabras: [] }];

  const cols = lineas[0].split("\t");
  const idx = Object.fromEntries(cols.map((c, i) => [c.trim(), i]));
  const necesarias = ["left", "top", "width", "conf", "text"];
  if (necesarias.some((c) => idx[c] == null)) {
    throw new Error("ocr-tsv: el TSV no trae las columnas de tesseract (left/top/width/conf/text)");
  }
  const escala = dpi / 72;
  const paginas = new Map();
  // ¿el TSV trae la segmentación en líneas de tesseract? Con ella, la banda vertical de una
  // palabra es la de SU LÍNEA; sin ella, la de su propia tinta (ver cabecera).
  const porLinea = ["block_num", "par_num", "line_num"].every((c) => idx[c] != null);
  const topeDeLinea = new Map();
  if (porLinea) {
    for (const l of lineas.slice(1)) {
      const c = l.split("\t");
      if ((c[idx.text] ?? "").trim() === "" || NUM(c[idx.conf]) === -1) continue;
      const y = NUM(c[idx.top]);
      if (y == null) continue;
      const k = `${c[idx.page_num] ?? ""}|${c[idx.block_num]}|${c[idx.par_num]}|${c[idx.line_num]}`;
      const previo = topeDeLinea.get(k);
      if (previo == null || y < previo) topeDeLinea.set(k, y);
    }
  }

  for (const l of lineas.slice(1)) {
    // Sin split con límite: el texto puede traer cualquier cosa MENOS un tab, y tesseract
    // ya garantiza eso. Lo que sí puede traer son comillas — por eso nada de CSV quoting.
    const c = l.split("\t");
    const texto = (c[idx.text] ?? "").trim();
    if (texto === "") continue;                    // filas de estructura (page/block/par/line)
    const conf = NUM(c[idx.conf]);
    if (conf === -1) continue;                     // idem: tesseract marca -1 en los niveles
    const x = NUM(c[idx.left]), y = NUM(c[idx.top]), w = NUM(c[idx.width]);
    if (x == null || y == null || w == null) continue;

    const pag = idx.page_num != null ? (NUM(c[idx.page_num]) ?? numero) : numero;
    const banda = porLinea
      ? (topeDeLinea.get(`${c[idx.page_num] ?? ""}|${c[idx.block_num]}|${c[idx.par_num]}|${c[idx.line_num]}`) ?? y)
      : y;
    if (!paginas.has(pag)) paginas.set(pag, []);
    paginas.get(pag).push({
      x: x / escala,
      y: banda / escala,
      x2: (x + w) / escala,
      texto,
      // `conf` viaja de más respecto de la forma de pdftotext, y es a propósito: es el
      // único dato que distingue "el banco dice 45.5" de "el OCR CREE que dice 45.5".
      // Sin él, un valor mal leído entra al modelo indistinguible de uno verificado —
      // que es exactamente el bug del placeholder que entró como tasa, otra vez.
      conf: conf ?? null,
    });
  }

  if (!paginas.size) return [{ numero, palabras: [] }];
  return [...paginas.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([n, palabras]) => ({ numero: n, palabras }));
}

/**
 * DEBAJO DE ESTO, TESSERACT ESTÁ ADIVINANDO. Vivía escrito dos veces —acá como default de
 * `sospechosas` y otra vez en `scripts/señalar.mjs`— y ahora hay una tercera superficie que
 * lo necesita (la página local marca ⚠ los candidatos dudosos). Tres copias de un umbral son
 * tres umbrales: el que se quede atrás ofrece como confiable lo que otro marca como dudoso.
 */
export const UMBRAL_DUDA = 60;

/**
 * Palabras cuya lectura no es confiable. NO se descartan en el parseo: descartarlas ahí
 * borraría una columna entera sin decir nada y las filas quedarían torcidas sin causa
 * visible. Se marcan, y quien vaya a convertir una palabra en un VALOR del modelo tiene
 * que preguntar primero. La ausencia sigue siendo el default inseguro, a propósito.
 */
export function sospechosas(palabras, umbral = UMBRAL_DUDA) {
  return (palabras || []).filter((p) => p.conf != null && p.conf < umbral);
}

/**
 * Resumen LEAK-SAFE de la confianza de una lectura por OCR: conteos y un mínimo, jamás una
 * palabra. Es lo que un CLI puede imprimir sin filtrar el documento, y responde la única
 * pregunta que importa antes de creerle a una lectura: ¿cuánto de esta página lo leyó la
 * máquina dudando? `paginas` vacías o sin `conf` (camino de capa de texto) ⇒ `medible:false`,
 * que NO es lo mismo que "todo bien".
 */
export function resumenConfianza(paginas, umbral = 60) {
  const palabras = (paginas || []).flatMap((p) => p.palabras || []);
  const conConf = palabras.filter((w) => w.conf != null);
  return {
    medible: conConf.length > 0,
    palabras: palabras.length,
    dudosas: sospechosas(palabras, umbral).length,
    minima: confianzaMinima(palabras),
    umbral,
  };
}

/** Confianza mínima de un conjunto de palabras — null si ninguna trae confianza. */
export function confianzaMinima(palabras) {
  const cs = (palabras || []).map((p) => p.conf).filter((c) => c != null);
  return cs.length ? Math.min(...cs) : null;
}

/**
 * ¿Este PDF trae capa de texto utilizable? Se mide sobre las páginas ya parseadas, no
 * sobre el archivo: un PDF de imagen produce páginas con cero palabras, y el error tiene
 * que decir eso y no "falló la extracción".
 */
export function capaDeTextoVacia(paginas, minPalabras = 20) {
  const total = (paginas || []).reduce((s, p) => s + (p.palabras?.length || 0), 0);
  return total < minPalabras;
}
