// pdf-estado/pie-comun — piezas comunes de la lectura del pie de totales.

import { formaToken, normalizarTexto, parseImporteACentavos } from "./tokens.mjs";

/** Holgura de ALINEACIÓN de la columna derecha del bloque de totales, en puntos. Medida
 *  sobre los 14 estados: los cuatro renglones caen dentro de ±1 pt; 6 deja margen de OCR
 *  sin llegar a la siguiente columna, que está a ~60 pt. */
export const TOL_COLUMNA_TOTALES = 6;

/**
 * El primer IMPORTE a la DERECHA de una etiqueta (frase de hasta 6 palabras contiguas) dentro
 * de una fila visual. `veto` descarta el match cuando la frase EXTENDIDA (hasta 3 palabras
 * más) matchea otra etiqueta que contiene a ésta como prefijo.
 *
 * `xMarcador` (opcional, SPEC-F2§H1) exige además que el token INMEDIATAMENTE ANTERIOR al
 * importe caiga en esa columna. Es lo que ancla el bloque de HSBC, donde los importes NO
 * comparten borde derecho y el renglón sí comparte su marcador de signo. Sin el parámetro el
 * comportamiento es el de siempre: `santander-débito` no se entera.
 *
 * @returns {{v:number, x:number}|null} el valor en centavos y la `x` DERECHA de su importe
 *   (con la que se comprueba que los renglones del bloque compartan columna).
 */
export function importeTrasEtiqueta(fila, re, veto = null, xMarcador = null, recomponer = false, signoPegado = false) {
  for (const desde of trasLaEtiqueta(fila, re, veto)) {
    // SPEC-F1§A2 — EL IMPORTE PARTIDO VA PRIMERO, y sólo cuando el llamador lo pide. Si el OCR
    // cortó el número en dos, el bucle de abajo lo SALTA (no tiene forma de importe) y se queda
    // con el siguiente importe de la fila fusionada, que es el de la COLUMNA VECINA. Cuando hay
    // un importe legible, `importePartidoEnTokens` se aparta sola y no cambia nada.
    if (recomponer) {
      const rec = importePartidoEnTokens(fila.slice(desde));
      if (rec) return { v: rec.v, x: rec.x, recompuesto: rec.piezas };
    }
    // El PRIMER importe que sigue a la etiqueta. `agruparFilas` ya ordenó la fila por `x`,
    // así que "el siguiente token" es "el de más a la derecha" y no hace falta re-comprobarlo:
    // acá vivía un `if (fila[k].x < fila[j].x2) continue` que MEDIDO sobre los 14 estados se
    // ejecuta 0 veces (poda sum-neutral, misma salida en los 14). Si un día las cajas del OCR
    // se solapan y se cuela el importe de la columna vecina, quien lo caza es la ALINEACIÓN
    // del bloque, que sí está probada.
    for (let k = desde; k < fila.length; k++) {
      if (formaToken(fila[k].texto) !== "IMPORTE") continue;
      if (xMarcador !== null) {
        const prev = fila[k - 1];
        if (!prev || Math.abs(prev.x2 - xMarcador) > TOL_COLUMNA_TOTALES) break;
      }
      const c = parseImporteACentavos(fila[k].texto);
      if (c === null) break;
      // SPEC-F2§B11 (enmienda 2026-10-04) — el SIGNO IMPRESO COMO TOKEN PROPIO. Sólo cuando el
      // llamador lo pide (hoy: el RESUMEN de `santander-crédito`) y sólo si el token INMEDIATO a
      // la izquierda del importe es un guion o un `-$`. Un `$` solo no es un signo, y un importe
      // que ya trae el suyo no se vuelve a voltear. (`k − 1` siempre existe: antes del importe
      // está, por lo menos, la etiqueta.)
      if (signoPegado && c > 0 && RE_SIGNO_PEGADO.test(fila[k - 1].texto)) {
        return { v: -c, x: fila[k].x2 };
      }
      return { v: c, x: fila[k].x2 };
    }
  }
  return null;
}

/**
 * SPEC-F2§B11 (enmienda 2026-10-04) — el MENOS que el OCR separó del importe. MEDIDO sobre los
 * estados reales de `santander-crédito` (canal leak-safe: formas de token y signos): el banco
 * imprime un saldo A FAVOR con un `-` delante del `$`, y el OCR —tesseract Y el refuerzo Vision, las
 * dos lecturas del perfil— lo devuelve como un token propio `-$` pegado a la izquierda del importe. `RE_IMPORTE` no lo admite como parte del número
 * (acepta `$-1.00` y `-1.00`, no `-$1.00`) y `importeTrasEtiqueta` salta lo que no tiene forma de
 * importe, así que el signo se TIRABA y la aserción salía positiva: una DEUDA donde el papel dice
 * saldo a favor. Se aceptan las dos formas que nombra el diagnóstico —`-$` y `-` suelto— y nada
 * más: otros guiones (`−`, `–`, `—`) no están medidos y se declaran fuera.
 */
const RE_SIGNO_PEGADO = /^-\$?$/;

/**
 * Los ARRANQUES (índice del token siguiente) de cada match de `re` en la fila, en el mismo orden
 * en que los recorría `importeTrasEtiqueta`: frases de hasta 6 palabras contiguas, con el `veto`
 * de la frase EXTENDIDA (hasta 3 palabras más) que descarta la etiqueta que contiene a ésta como
 * prefijo. Vive aparte porque hay DOS preguntas sobre el mismo match —«¿cuál es su importe?» y
 * «¿había dígitos que no se pudieron leer?»— y contestarlas con dos copias del matcher es cómo
 * se separan: la que se queda atrás nombra un renglón que la otra no está mirando.
 */
export function trasLaEtiqueta(fila, re, veto = null) {
  const out = [];
  for (let i = 0; i < fila.length; i++) {
    for (let j = i; j < Math.min(i + 6, fila.length); j++) {
      const frase = normalizarTexto(fila.slice(i, j + 1).map((w) => w.texto).join(" ")).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      if (!re.test(frase)) continue;
      if (veto) {
        const ext = normalizarTexto(fila.slice(i, Math.min(j + 4, fila.length)).map((w) => w.texto).join(" ")).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
        if (veto.test(ext)) continue;
      }
      out.push(j + 1);
    }
  }
  return out;
}

/**
 * SPEC-F1§A2 — RECOMPONE un importe que el OCR PARTIÓ en tokens contiguos. PURA.
 *
 * EL DEFECTO QUE CIERRA, y la medición que lo nombra (recibo 0113 §5, los 14 estados reales):
 * la causa de los `bloque-de-totales-no-formado` del débito es **daño de OCR en UN renglón del
 * bloque — «`= SALDO FINAL` PARTIDO en dos tokens que ya no son un importe»**. El número está
 * impreso entero; lo que se partió es la SEGMENTACIÓN DE PALABRAS del OCR, que no es un hecho
 * del documento. Y el lector no se limitaba a perderlo: `importeTrasEtiqueta` salta los tokens
 * sin forma de importe, así que se quedaba con el SIGUIENTE importe de la fila fusionada —el de
 * la COLUMNA VECINA— y de ahí sale el motivo que se emitía: las cuatro etiquetas traen importe y
 * ninguna cuádrupla comparte columna. **El motivo acusaba a la maquetación de un defecto de la
 * LECTURA**, la misma clase de motivo falso que cerraron los recibos 0121, 0130, 0131 y 0146.
 *
 * NO INVENTA UN DÍGITO, y son DOS condiciones las que lo garantizan:
 *
 * (a) **el run arranca en el PRIMER token con dígito después de la etiqueta y NINGUNA de sus
 *     piezas puede ser un importe LEGIBLE** —ni la semilla ni una continuación—. Si hay uno, no
 *     hay nada partido que recomponer y esta función se aparta (`null`), así que el camino de
 *     siempre decide. Sin esa condición, `DEPÓSITOS 3 1,234.56` —un CONTEO y su importe— uniría
 *     `3` + `1,234.56` = `31,234.56`: un importe perfectamente válido, veinte veces más grande y
 *     falso. La condición es lo único que hace innecesaria una holgura en puntos entre las piezas,
 *     que sería la medición de hoy disfrazada de regla. De ella sale también que un run de UNA
 *     pieza nunca vuelve con valor: si esa pieza parseara, sería un importe legible y ya nos
 *     habríamos apartado.
 * (b) **la concatenación la acepta o la rechaza el MISMO juez de importes del repo**
 *     (`parseImporteACentavos` sobre `RE_IMPORTE`), que no se toca ni se afloja. Un dígito leído
 *     como LETRA (`5,50O.00`) no se recompone: se rechaza. Eso es correcto — ahí el documento no
 *     dice qué dígito era, y adivinarlo es justo lo que este repo no hace.
 *
 * Se devuelve el run MÁS CORTO que el juez acepta, así que no hay ambigüedad que desempatar (de
 * un arranque fijo sale un solo run por longitud). Y quien autoriza el resultado no es esta
 * función: es la ECUACIÓN del propio bloque, que el localizador exige EXACTA.
 *
 * @param {Array<{texto:string,x:number,x2:number}>} tokens  los que siguen a la etiqueta
 * @returns {{v:number, x:number, piezas:number}|null}  `x` es el borde DERECHO del número entero
 */
export function importePartidoEnTokens(tokens) {
  let ini = -1;
  for (let i = 0; i < tokens.length; i++) if (/\d/.test(tokens[i].texto)) { ini = i; break; }
  if (ini < 0) return null;                       // nada impreso con dígitos: nada que recomponer
  let s = "";
  for (let k = ini; k < tokens.length; k++) {
    if (formaToken(tokens[k].texto) === "IMPORTE") return null;   // EL GUARD (a), una sola vez
    s += tokens[k].texto;
    const c = parseImporteACentavos(s);
    if (c !== null) return { v: c, x: tokens[k].x2, piezas: k - ini + 1 };
  }
  return null;
}

/**
 * SPEC-F2§H1 — la deriva vertical que una banda tiene que absorber para no dejar en el fondo
 * una copia de lo que la región vino a reemplazar. MEDIDA sobre los 8 estados, comparando la
 * `y` de cada renglón del bloque entre las dos lecturas del MISMO raster: máximo 4.8 pt (cada
 * lectura arma sus líneas por su cuenta y la banda de una palabra sale del tope de SU línea).
 * 6 pt es ese máximo con holgura, y sigue siendo menos que el alto de un renglón del desglose
 * (~9 pt medido), así que la banda no puede tragarse un movimiento vecino.
 */
export const MARGEN_BANDA_BLOQUE = 6;
