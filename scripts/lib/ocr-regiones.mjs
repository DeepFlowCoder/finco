// ocr-regiones — combinar VARIAS lecturas de OCR del MISMO documento, cada una mandando en
// su REGIÓN de la página.
//
// POR QUÉ EXISTE. Una página de estado de cuenta no es una región tipográfica: son varias, y
// piden lecturas distintas. Medido sobre los 8 estados de HSBC (recibo 0119): el modo de
// segmentación que arma el BLOQUE DE TOTALES (`--psm 6`, un bloque uniforme de texto) es el
// mismo que rompe el DESGLOSE —que vive en celdas con bordes—, y el que lee el desglose
// (`--psm 11`, texto disperso) DESTRUYE el bloque en los 8. No hay un psm que gane los dos: el
// repo hacía UNA lectura y por eso siempre perdía una región.
//
// LA REGLA, Y ES UNA PARTICIÓN. Hay una lectura de FONDO y cero o más REGIONES. Cada región es
// una BANDA VERTICAL de una página, con SU propia lectura, y manda dentro de su banda: las
// palabras del fondo que caen ahí se DESCARTAN, y las de la región que caen FUERA también. El
// resultado es una partición del eje `y`, no una mezcla.
//
// POR QUÉ UNA PARTICIÓN Y NO UNA UNIÓN — el defecto que este módulo existe para hacer
// imposible. Si las dos lecturas aportaran a la misma banda, la MISMA fila impresa entraría
// DOS VECES (una por lectura), su importe se sumaría dos veces, y el cuadre saldría `sobra`.
// Y `sobra` es indistinguible de una sobre-captura de silueta: se diagnosticaría el predicado
// durante días mientras el defecto está acá. Por eso las bandas que se solapan no se
// desempatan: se RECHAZAN.
//
// UNA REGIÓN PUEDE SER UN RECTÁNGULO (SPEC-F2§B11-COLUMNA). Hasta acá una región era una BANDA a
// todo el ancho, porque la cura que la pidió (§H1) era de segmentación y una segmentación lee el
// renglón entero. La relectura de la COLUMNA DE IMPORTES de `santander-crédito` necesita la misma
// regla sobre un rectángulo: la página completa leída por Vision 600 no devuelve los importes de
// dos tramos de la tabla, y esos mismos píxeles, recortados a la columna, sí se leen. Una región
// con `x0`/`x1` manda sólo dentro de su rectángulo; sin ellos es la banda de siempre (x de −∞ a
// +∞), así que los llamadores de §H1 no cambian ni un byte. En `x` se mira el CENTRO de la palabra
// —una palabra no se parte— y en `y` su tope, como siempre. Dos rectángulos se solapan sólo si se
// pisan en LOS DOS ejes: dos columnas de la misma altura no son el mismo pedazo de papel.
//
// PURO: no toca disco, no invoca binarios, no sabe qué es un psm. Recibe páginas ya leídas y
// devuelve páginas de la MISMA forma que `parsePaginas`/`parseTsv`, así que todo lo de río
// abajo —`agruparFilas`, `extraerMovimientos`, `extraerTotales`— no se entera de que hubo dos
// lecturas. Esa es la condición para que esto no sea un segundo camino de extracción.

function err(codigo, mensaje) {
  const e = new Error(mensaje);
  e.codigo = codigo;
  return e;
}

/**
 * La BANDA que ocupan unas filas, con margen.
 *
 * El margen NO es decoración: la misma fila impresa NO cae en la misma `y` en dos lecturas
 * distintas (medido sobre los 8 estados de HSBC, psm 6 vs psm 11: hasta 5 pt de deriva, porque
 * cada lectura arma sus líneas por su cuenta y la banda de una palabra se toma del tope de SU
 * línea — ver la cabecera de `ocr-tsv`). Una banda ajustada al pixel dejaría FUERA, en el
 * fondo, justo los renglones que la región vino a reemplazar: se leerían dos veces.
 *
 * @param {Array<Array<{y:number}>>} filas  filas (de `agruparFilas`) de la lectura que MANDA
 * @param {number} margen  puntos a expandir arriba y abajo
 * @returns {{y0:number, y1:number}|null}  null si no hay filas
 */
export function bandaDeFilas(filas, margen = 0) {
  const ys = (filas || []).flat().map((w) => w.y).filter((y) => Number.isFinite(y));
  if (!ys.length) return null;
  return { y0: Math.min(...ys) - margen, y1: Math.max(...ys) + margen };
}

/** Los límites en `x` de una región: una BANDA (sin `x0`/`x1`) cubre la página entera. */
function xs(r) {
  return { x0: r.x0 ?? -Infinity, x1: r.x1 ?? Infinity };
}

/** ¿La palabra cae dentro de la región? Cerrado en los dos extremos, a propósito: una palabra en
 *  el borde tiene que caer de UN lado, y "del lado de la región" es el lado que se declaró. En `y`
 *  manda su tope; en `x`, su CENTRO (en una banda, siempre adentro). */
function dentro(w, r) {
  if (!(w.y >= r.y0 && w.y <= r.y1)) return false;
  if (r.x0 == null && r.x1 == null) return true; // una banda: la `x` no se pregunta
  const { x0, x1 } = xs(r);
  const cx = (w.x + w.x2) / 2;
  return cx >= x0 && cx <= x1;
}

/**
 * Combina una lectura de FONDO con lecturas por REGIÓN.
 *
 * @param {Array<{numero:number, palabras:Array<{x,y,x2,texto,conf?}>}>} fondo
 * @param {Array<{numero:number, y0:number, y1:number, x0?:number, x1?:number, palabras:Array}>} regiones
 *   sin `x0`/`x1` la región es una BANDA a todo el ancho; con ellos, un RECTÁNGULO.
 * @returns {Array<{numero:number, palabras:Array}>} las MISMAS páginas del fondo, con cada
 *   región reemplazada por las palabras que su lectura trae dentro de ella.
 *
 * FAIL-CLOSED, con motivo NOMBRADO en `.codigo`:
 *   · `region-invertida`   — `y0 > y1` (o `x0 > x1`): una región vacía no descarta nada y la
 *                            región entera se perdería en silencio.
 *   · `regiones-solapadas` — dos regiones se pisan en la misma página: no hay forma de decir
 *                            cuál manda sin elegir una, y elegir en silencio es el defecto.
 *   · `region-sin-pagina`  — la región apunta a una página que el fondo no tiene: la lectura
 *                            de la región y la del fondo no son del mismo documento.
 */
export function combinarPorRegion(fondo, regiones = []) {
  const paginas = fondo || [];
  const porPagina = new Map();
  for (const r of regiones) {
    if (!(r.y0 <= r.y1)) throw err("region-invertida", `banda invertida en la página ${r.numero}`);
    const { x0, x1 } = xs(r);
    if (!(x0 <= x1)) throw err("region-invertida", `rectángulo invertido en la página ${r.numero}`);
    if (!paginas.some((p) => p.numero === r.numero)) {
      throw err("region-sin-pagina", `la región apunta a la página ${r.numero}, que el fondo no trae`);
    }
    const previas = porPagina.get(r.numero) || [];
    for (const p of previas) {
      const a = xs(r), b = xs(p);
      if (r.y0 <= p.y1 && p.y0 <= r.y1 && a.x0 <= b.x1 && b.x0 <= a.x1) {
        throw err("regiones-solapadas", `dos regiones se solapan en la página ${r.numero}`);
      }
    }
    previas.push(r);
    porPagina.set(r.numero, previas);
  }

  return paginas.map((pg) => {
    const rs = porPagina.get(pg.numero) || [];
    if (!rs.length) return { ...pg };
    const palabras = [
      // del fondo, lo que NO cae en ninguna región
      ...(pg.palabras || []).filter((w) => !rs.some((r) => dentro(w, r))),
      // de cada región, SÓLO lo que cae en SU región. Una región que arrastrara palabras de
      // fuera reintroduciría el duplicado por la puerta de atrás.
      ...rs.flatMap((r) => (r.palabras || []).filter((w) => dentro(w, r))),
    ];
    // Orden estable (y, x): `agruparFilas` reordena igual, pero una salida determinista es lo
    // que hace comparables dos corridas — y este módulo existe para que se puedan comparar.
    palabras.sort((a, b) => a.y - b.y || a.x - b.x);
    return { ...pg, palabras };
  });
}
