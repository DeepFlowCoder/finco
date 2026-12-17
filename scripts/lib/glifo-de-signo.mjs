// glifo-de-signo — ¿QUÉ FORMA TIENE LA TINTA DE UN SELLO? `+`, `-` o ninguna. PURO: entran bits,
// sale una forma. Ni `fs`, ni procesos, ni ledger, y ni una palabra del documento (SPEC-F2§B11-SIGNO).
//
// ── QUÉ PROBLEMA CIERRA ─────────────────────────────────────────────────────────────────────
//
// Cada renglón del detalle de `santander-crédito` trae un glifo en su CELDA DE SIGNO —la columna
// dibujada entre las rayas de la rejilla, junto al importe—: `+` en los cargos, `-` en los abonos.
// Ningún motor de OCR lo entrega (recibo 0225: tesseract lee los BORDES de esa celda como `||` o
// `AA`, Vision no devuelve nada ahí), así que la clase la decidía SÓLO el ancla de la descripción y
// un abono sin vocabulario de crédito salía CARGO. Es el defecto que SPEC-F2§MANUAL llama «el más
// frecuente del historial» y que el capitán curaba a mano con `direccion-mal-leida`.
//
// EL GLIFO NO SE LEE DEL RÁSTER: SE LEE DEL ARCHIVO. MEDIDO (diagnóstico de `Fiesta Rewards
// 2026-02`, 25 estados de las tres tarjetas): el productor del PDF coloca cada glifo como una
// IMAGEN INLINE de 1 bit (`BI /IM true /BPC 1 … ID … EI`, un SELLO o *stencil*) en la columna del
// signo, con dos tamaños de `-` y uno de `+`, varianza cero. Leerlo de la estructura es exacto,
// independiente del dpi y del motor —la misma doctrina de §B11-GEO: «las rayas se leen EXACTAS del
// archivo»—, y el recorrido que lo encuentra es el MISMO que ya lee las rayas (`pdf-rayas.mjs`).
//
// ── POR QUÉ SE CLASIFICA POR LA FORMA DE LA TINTA Y NO POR EL TAMAÑO DEL SELLO ──────────────
//
// El tamaño en píxeles es un hecho del PRODUCTOR, no del glifo: el mismo `-` sale en dos tamaños de
// sello en el mismo documento (el del renglón y el del pie), y el sello trae margen en blanco
// alrededor de la tinta. Una tabla «19×20 ⇒ `+`» sería la medición de hoy disfrazada de regla. Lo
// que no cambia es la FORMA: un `+` es un trazo vertical y uno horizontal que se cruzan al centro y
// NADA más; un `-` es UNA barra sólida más ancha que alta. Las constantes de abajo son FRACCIONES
// de la propia tinta —geometría del glifo—, no posiciones ni tamaños. Lo que no tiene ninguna de las
// dos formas es `null` con su motivo, y quien pregunta cae al comportamiento de siempre: un glifo
// que no se reconoce no decide nada.

/** Las dos formas que este módulo sabe reconocer. CERRADO: una tercera entra con su medición. */
export const FORMAS_DE_SIGNO = Object.freeze({ MAS: "+", MENOS: "-" });

/** Por qué un sello no tiene forma de signo. CIEGO nunca se confunde con «no es un signo». */
export const SIN_FORMA_DE_SIGNO = Object.freeze({
  SIN_TINTA: "sello-sin-tinta",
  NO_RECONOCIDA: "forma-no-reconocida",
  DATOS_CORTOS: "sello-con-datos-cortos",
  FILTRO: "sello-con-filtro-no-entendido",
  NO_ES_SELLO: "imagen-que-no-es-sello",
  EXCEDE_TOPE: "sello-inflado-excede-tope",
});

/**
 * Qué fracción de su largo tiene que estar entintada una fila (o columna) de la caja de tinta para
 * contar como TRAZO. NUEVE DÉCIMOS: un trazo impreso es continuo; el margen sólo absorbe que el borde
 * de un sello de 1 bit puede comerse un píxel en una punta.
 */
export const LLENO_DE_TRAZO = 0.9;

/**
 * Cuánto puede medir un trazo de grueso, como fracción de la caja de tinta. DOS QUINTOS: un `+` cuyo
 * trazo ocupara la mitad de su caja ya es una mancha, no una cruz. Es la frontera entre «dos trazos
 * que se cruzan» y «un bloque».
 */
export const GROSOR_MAXIMO_DE_TRAZO = 0.4;

/**
 * La barra de un `-` es más ancha que alta. Su alto, como fracción de su ancho, NO pasa de esto. Tres
 * QUINTOS separa la barra (medida: ~0.45) de un cuadrado sólido (1) sin acercarse a ninguno.
 */
export const RAZON_MAXIMA_DE_BARRA = 0.6;

/**
 * Una cruz es tan ancha como alta. La razón entre sus dos lados (el mayor sobre el menor) NO pasa de
 * esto. UNO Y MEDIO deja afuera un `T` aplastado o un `|` con un travesaño corto.
 */
export const RAZON_MAXIMA_DE_CRUZ = 1.5;

/**
 * Los bits de un SELLO (máscara de 1 bit, `/ImageMask true`) → una función `pinta(c, r)`.
 *
 * Con el `/Decode` por default (`[0 1]`) un bit en CERO pinta y un uno deja ver lo de abajo: es lo
 * contrario de lo que uno escribiría sin leer la especificación, y equivocarlo convierte la tinta en
 * su negativo —un `+` se lee como un marco con un hueco en cruz, y nada tiene forma—. `[1 0]` invierte.
 *
 * @param {{ancho:number, alto:number, datos:Buffer|Uint8Array, invertida?:boolean}} m
 * @returns {{ok:true, pinta:(c:number, r:number)=>boolean} | {ok:false, motivo:string}}
 */
export function decodificarSello({ ancho, alto, datos, invertida = false }) {
  if (!Number.isInteger(ancho) || !Number.isInteger(alto) || ancho < 1 || alto < 1) {
    return { ok: false, motivo: SIN_FORMA_DE_SIGNO.NO_ES_SELLO };
  }
  const porFila = Math.ceil(ancho / 8);
  if (!datos || datos.length < porFila * alto) return { ok: false, motivo: SIN_FORMA_DE_SIGNO.DATOS_CORTOS };
  const pinta = (c, r) => {
    const bit = (datos[r * porFila + (c >> 3)] >> (7 - (c & 7))) & 1;
    return invertida ? bit === 1 : bit === 0;
  };
  return { ok: true, pinta };
}

/** El tramo [desde, hasta] de índices CONTIGUOS que cumplen `p`, o `null` si no hay o no son contiguos. */
function tramoContiguo(n, p) {
  let desde = -1, hasta = -1;
  for (let k = 0; k < n; k++) {
    if (!p(k)) continue;
    if (desde === -1) desde = k;
    else if (k !== hasta + 1) return null; // dos tramos: no es UN trazo
    hasta = k;
  }
  return desde === -1 ? null : [desde, hasta];
}

/** ¿El centro del tramo cae en el tercio CENTRAL de `n`? Un `T` tiene su travesaño en una punta. */
function alCentro([a, b], n) {
  const c = (a + b + 1) / 2;
  return c > n / 3 && c < (2 * n) / 3;
}

/**
 * LA FORMA DE LA TINTA DE UN SELLO. PURA.
 *
 * Primero la CAJA DE TINTA (el sello trae margen en blanco, que no es parte del glifo). Después:
 *   · `-` — TODAS las filas de la caja son trazo (una barra SÓLIDA) y su alto, en puntos, no pasa de
 *     `RAZON_MAXIMA_DE_BARRA` de su ancho.
 *   · `+` — hay UN tramo contiguo de columnas que son trazo vertical y UN tramo contiguo de filas que
 *     son trazo horizontal, los dos delgados (`GROSOR_MAXIMO_DE_TRAZO`) y al CENTRO de la caja, la caja
 *     es más o menos cuadrada (`RAZON_MAXIMA_DE_CRUZ`) y NO HAY TINTA fuera de los dos trazos.
 *   · cualquier otra cosa — `null`, `forma-no-reconocida`. Un sello de texto (una palabra entera, que
 *     es como este productor imprime TODO) cae acá, y eso es lo que tiene que pasar.
 *
 * La razón de aspecto se mide en PUNTOS (`escalaX`, `escalaY`: cuánto mide un píxel del sello en el
 * papel), no en píxeles: un sello puede estar estirado distinto en cada eje.
 *
 * @param {{ancho:number, alto:number, pinta:(c,r)=>boolean, escalaX?:number, escalaY?:number}} s
 * @returns {{forma:"+"|"-"|null, motivo:string|null, tinta:{c0,r0,c1,r1}|null}}
 */
export function formaDeSello({ ancho, alto, pinta, escalaX = 1, escalaY = 1 }) {
  let c0 = Infinity, r0 = Infinity, c1 = -1, r1 = -1;
  for (let r = 0; r < alto; r++) {
    for (let c = 0; c < ancho; c++) {
      if (!pinta(c, r)) continue;
      if (c < c0) c0 = c;
      if (c > c1) c1 = c;
      if (r < r0) r0 = r;
      if (r > r1) r1 = r;
    }
  }
  if (c1 < 0) return { forma: null, motivo: SIN_FORMA_DE_SIGNO.SIN_TINTA, tinta: null };
  const tinta = { c0, r0, c1, r1 };
  const w = c1 - c0 + 1, h = r1 - r0 + 1;
  const wPt = w * Math.abs(escalaX), hPt = h * Math.abs(escalaY);
  const enFila = (r) => { let n = 0; for (let c = c0; c <= c1; c++) if (pinta(c, r)) n++; return n; };
  const enColumna = (c) => { let n = 0; for (let r = r0; r <= r1; r++) if (pinta(c, r)) n++; return n; };

  // ── `-`: una barra SÓLIDA, más ancha que alta ──
  let todasLlenas = true;
  for (let r = r0; r <= r1 && todasLlenas; r++) if (enFila(r) < LLENO_DE_TRAZO * w) todasLlenas = false;
  if (todasLlenas) {
    return hPt <= RAZON_MAXIMA_DE_BARRA * wPt
      ? { forma: FORMAS_DE_SIGNO.MENOS, motivo: null, tinta }
      : { forma: null, motivo: SIN_FORMA_DE_SIGNO.NO_RECONOCIDA, tinta };
  }

  // ── `+`: dos trazos delgados que se cruzan al centro, y nada más ──
  const mayor = Math.max(wPt, hPt), menor = Math.min(wPt, hPt);
  if (!(menor > 0) || mayor / menor > RAZON_MAXIMA_DE_CRUZ) return { forma: null, motivo: SIN_FORMA_DE_SIGNO.NO_RECONOCIDA, tinta };
  const vert = tramoContiguo(w, (k) => enColumna(c0 + k) >= LLENO_DE_TRAZO * h);
  const horiz = tramoContiguo(h, (k) => enFila(r0 + k) >= LLENO_DE_TRAZO * w);
  const delgado = (t, n) => t && (t[1] - t[0] + 1) <= GROSOR_MAXIMO_DE_TRAZO * n;
  if (!delgado(vert, w) || !delgado(horiz, h) || !alCentro(vert, w) || !alCentro(horiz, h)) {
    return { forma: null, motivo: SIN_FORMA_DE_SIGNO.NO_RECONOCIDA, tinta };
  }
  // Fuera de los dos trazos, ni un píxel: un `+` con una mancha en una esquina ya no es un `+`.
  for (let r = r0; r <= r1; r++) {
    const enHoriz = r - r0 >= horiz[0] && r - r0 <= horiz[1];
    if (enHoriz) continue;
    for (let c = c0; c <= c1; c++) {
      const enVert = c - c0 >= vert[0] && c - c0 <= vert[1];
      if (!enVert && pinta(c, r)) return { forma: null, motivo: SIN_FORMA_DE_SIGNO.NO_RECONOCIDA, tinta };
    }
  }
  return { forma: FORMAS_DE_SIGNO.MAS, motivo: null, tinta };
}
