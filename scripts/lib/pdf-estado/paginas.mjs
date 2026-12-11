// pdf-estado/paginas — lectura del XHTML a páginas y bandas de palabras.


const RE_WORD =
  /<word\s+xMin="([\d.eE+-]+)"\s+yMin="([\d.eE+-]+)"\s+xMax="([\d.eE+-]+)"\s+yMax="([\d.eE+-]+)"\s*>([\s\S]*?)<\/word>/gi;

const ENTIDADES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&#39;": "'" };

/** Desescapa las entidades XML que emite pdftotext. */
export function desescapar(s) {
  return String(s).replace(/&(amp|lt|gt|quot|apos|#39);/g, (m) => ENTIDADES[m] ?? m);
}

/**
 * XHTML de `pdftotext -bbox-layout` → páginas con palabras posicionadas.
 * `yMin` se REINICIA en cada página: agrupar globalmente mezcla filas de páginas
 * distintas (error medido: 39 filas → 0). Por eso el corte por página es estructural.
 * @returns {Array<{numero:number, palabras:Array<{x:number,y:number,x2:number,texto:string}>}>}
 */
export function parsePaginas(xhtml) {
  const partes = String(xhtml).split(/<page\b/i).slice(1);
  return partes.map((p, i) => {
    const palabras = [];
    RE_WORD.lastIndex = 0;
    let m;
    while ((m = RE_WORD.exec(p)) !== null) {
      const texto = desescapar(m[5]).trim();
      if (texto === "") continue;
      palabras.push({ x: parseFloat(m[1]), y: parseFloat(m[2]), x2: parseFloat(m[3]), texto });
    }
    return { numero: i + 1, palabras };
  });
}

/** La tolerancia vertical con que `agruparFilas` decide que dos topes están «a la misma altura».
 *  Exportada para que quien necesite esa misma pregunta (la franja de §B11-FRANJA, que asigna topes
 *  a renglones dibujados) no escriba un segundo 3. */
export const TOL_BANDA = 3.0;

/**
 * Agrupa palabras en filas visuales por cercanía vertical, con TOLERANCIA REAL.
 * NO usar bucketing por módulo (`round(y/2)`): parte en dos buckets una fecha en y=100.4
 * y un importe en y=101.6 de la MISMA fila (error medido: 39 filas → 0).
 * @returns {Array<Array<{x,y,x2,texto}>>} filas ordenadas por y, palabras ordenadas por x.
 */
export function agruparFilas(palabras, tol = TOL_BANDA) {
  const orden = [...palabras].sort((a, b) => a.y - b.y || a.x - b.x);
  const filas = [];
  let actual = [];
  let ref = null;
  for (const w of orden) {
    if (ref === null || Math.abs(w.y - ref) <= tol) {
      if (ref === null) ref = w.y;
      actual.push(w);
    } else {
      filas.push(actual);
      actual = [w];
      ref = w.y;
    }
  }
  if (actual.length) filas.push(actual);
  return filas.map((f) => f.sort((a, b) => a.x - b.x));
}
