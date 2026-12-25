// pdf-rayas — LAS RAYAS QUE EL DOCUMENTO DIBUJA, leídas de su capa vectorial (SPEC-F2§B11-GEO).
// PURO: entran bytes, salen rectángulos de tinta. Ni `fs`, ni procesos, ni ledger.
//
// ── QUÉ PROBLEMA CIERRA, Y POR QUÉ NO ES OTRA VUELTA DE LO MISMO ────────────────────────────
//
// El recibo 0148 hizo que `santander-crédito` INFIERA dónde está su tabla en vez de buscar un
// literal, y midió que donde la inferencia habla acierta (cero discrepancias contra el literal).
// Pero midió también que casi no habla: **el pie hallado sólo por estructura fue 0 de 9, y la
// estructura halló una tabla en 1 de 9**. No fue un fallo del arreglo: fue la respuesta correcta
// a la pregunta equivocada. Esa inferencia se apoya en la ALINEACIÓN DE LOS IMPORTES, o sea en
// tokens que salieron del OCR — y en este perfil los importes son justamente lo que no se lee
// bien. Se le pidió a la parte dañada del documento que explicara su propia estructura.
//
// LA ASIMETRÍA QUE HACE QUE ESTO SEA OTRA CLASE DE EVIDENCIA: las rayas de la tabla **no pasan
// por el OCR**. Viven en la capa vectorial y se leen EXACTAS del archivo, con la precisión con la
// que el banco las imprimió. Medido por firstmate el 2026-09-16 sobre seis estados de las tres
// tarjetas: entre 19 600 y 29 500 operadores de trazo, y de 6 900 a 10 800 líneas por documento —
// de cinco a siete veces la geometría de hsbc, consistente en los seis. Un documento así no
// dibuja unos bordes sueltos: dibuja una REJILLA, y una rejilla dice dónde están las celdas sin
// que nadie tenga que leer una palabra.
//
// ── LO QUE ESTE MÓDULO NO ES ────────────────────────────────────────────────────────────────
//
// NO ES UN JUEZ. No lee un total, no arma una aserción, no toca `verificarContraTotales` ni una
// tolerancia. Contesta ¿DÓNDE hay tinta que no es texto? y nada más. El juez de si un estado
// entra sigue siendo el CUADRE contra los totales que el propio documento imprime.
//
// NO ES `pdf-trazos.mjs`, y la diferencia es el punto entero. Aquel módulo QUITA los trazos antes
// de rasterizar, porque en hsbc la raya era TINTA QUE ESTORBA pegada al importe. Éste los LEE,
// porque una raya también puede ser un BORDE DE COLUMNA QUE INFORMA. Son los dos usos de la misma
// señal, y **cuál de los dos necesita santander no se hereda de hsbc: se mide** (bloque (f) de
// `ops/dev/sondeo.sh`). Santander NO está en `sinTrazosOcr` y no entra ahí sin su medición.
//
// ── EL MARCO DE COORDENADAS, que es donde esto se rompe en silencio si uno no lo declara ────
//
// Las rayas salen en el MISMO marco que las palabras: PUNTOS, origen ARRIBA A LA IZQUIERDA, sobre
// la caja que el renderizador dibuja. El PDF mide al revés (origen abajo) y en espacio de usuario,
// así que la conversión la hace este módulo UNA vez. Sin eso, comparar una raya con una palabra
// sería comparar dos sistemas distintos y el resultado se vería plausible.
//
// TRES DECISIONES DEL MARCO, las tres fail-closed y nombradas:
//   · ESTE LECTOR pone las rayas en `/CropBox` cuando existe, y en `/MediaBox` si no. Poppler
//     26.08.0 NO hace eso por default: `-cropbox` es OPT-IN tanto en `pdftoppm` como en
//     `pdftotext`. La lectura por OCR de `extraer-paginas.mjs` sí la pasa a `pdftoppm`, así que sus
//     palabras y las rayas comparten marco; la vía de texto (`pdftotext`) no la pasa, y ahí, si las
//     cajas difieren, las rayas salen en el marco CropBox y las palabras en el MediaBox. No se cambia
//     esa vía porque los 84 PDF reales medidos el 2026-09-19 tienen CropBox IGUAL a MediaBox;
//     `cajas-pdf.mjs` avisa si eso cambia.
//   · UNA PÁGINA ROTADA (`/Rotate`) SE NIEGA (`pagina-rotada`). La transformación existe y es
//     fácil de escribir; lo que no existe es un documento de este corpus con el que comprobarla,
//     y una transformación no comprobada que devuelve coordenadas plausibles es peor que una
//     negativa. Ciego no es verde.
//   · SIN CAJA NO HAY MARCO (`pagina-sin-caja`). No se inventa un tamaño carta.

import { inflarAcotado, MOTIVOS_DE_INFLADO } from "./pdf-inflado.mjs";
import {
  abrirDocumento, paginasOrdenadas, refsDe, tokensDeContenido, subdiccionario, entradasIndirectas,
  rectanguloDe,
} from "./pdf-contenido.mjs";
// SPEC-F2§B11-SIGNO — la FORMA de un sello se decide allá (PURO, sin imports): este recorrido sólo
// encuentra DÓNDE está cada sello y le entrega sus bits. Un recorrido, dos lecturas del mismo archivo.
import { decodificarSello, formaDeSello, SIN_FORMA_DE_SIGNO } from "./glifo-de-signo.mjs";

/**
 * Cuánto puede desviarse de la horizontal (o la vertical) un trazo y seguir siendo una raya, en
 * puntos. MEDIA PUNTO: es una HOLGURA TIPOGRÁFICA, no una posición — la misma clase de constante
 * que `HOLGURA_DE_COLUMNA`. Una tabla se dibuja con segmentos exactamente paralelos a los ejes;
 * lo que se desvía más que esto es una diagonal, y una diagonal no es un borde de celda.
 */
export const TOL_ALINEACION = 0.5;

/**
 * Hasta qué GROSOR un rectángulo relleno sigue siendo una raya y no un fondo, en puntos.
 *
 * Es la constante que decide, y por eso se declara con su canje: un banco dibuja sus rayas de
 * media a dos décimas de punto; una banda de fondo (el sombreado alterno de los renglones) mide
 * el alto de un renglón, o sea diez o más. TRES deja las rayas gruesas adentro y las bandas
 * afuera con margen para las dos. **Lo que queda afuera NO se tira en silencio: se CUENTA**
 * (`rellenos_gruesos`), porque una banda de fondo también declara dónde empieza y acaba un
 * renglón y algún día puede ser evidencia — nombrar lo que se descartó es lo que permite volver.
 */
export const GROSOR_MAXIMO_DE_RAYA = 3;

/**
 * Largo mínimo de una raya, en puntos. SEIS: por debajo de eso no se puede distinguir un borde de
 * celda del trazo de una letra —hay PDF que dibujan la tipografía como caminos vectoriales— ni de
 * la marca de una viñeta. Este módulo es PERMISIVO a propósito y el filtro fino no vive acá: quien
 * decide qué es una TABLA es `rejilla.mjs`, que exige que varias rayas COMPARTAN extensión. Un
 * extractor estricto y una rejilla crédula es el reparto al revés.
 */
export const LARGO_MINIMO_DE_RAYA = 6;

/** Por qué una página no entregó geometría. CIEGO nunca se devuelve como una lista vacía. */
export const SIN_RAYAS = Object.freeze({
  ROTADA: "pagina-rotada",
  SIN_CAJA: "pagina-sin-caja",
  SIN_CONTENIDO: "pagina-sin-contenido-alcanzable",
  CONTENIDO_ILEGIBLE: "contenido-no-desfiltrable",
});

/**
 * Por qué un `Do` no se siguió. NINGUNA de las cinco es silenciosa, y dos de ellas son el
 * comportamiento NORMAL de un documento sano: `xobject-no-es-forma` es la IMAGEN del escaneo (no
 * tiene geometría vectorial que leer, y abrirla no querría decir nada) y `forma-no-declarada` es un
 * `Do` cuyo nombre no está en los recursos alcanzables. Se cuentan igual, porque un conteo que sólo
 * registra lo anómalo no permite comprobar que la suma cierra.
 */
export const SIN_FORMA = Object.freeze({
  NO_DECLARADA: "forma-no-declarada-en-recursos",
  NO_ES_FORMA: "xobject-no-es-forma",
  ILEGIBLE: "forma-no-desfiltrable",
  CICLO: "forma-que-ya-estaba-abierta",
  PROFUNDIDAD: "formas-demasiado-anidadas",
});

/**
 * Cuántos `Do` anidados se siguen. OCHO: una plantilla dentro de una plantilla dentro de un
 * membrete es la forma normal de un documento de banco, y más que eso no describe ninguna
 * maquetación — describe un ciclo que el detector de ciclos no vio. El tope se CUENTA
 * (`formas-demasiado-anidadas`), nunca corta en silencio.
 */
export const MAX_ANIDAMIENTO_DE_FORMA = 8;

/** Un punto por la matriz de transformación actual. */
function aplicar(ctm, x, y) {
  return [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]];
}

/** `m1 × m2` — el `cm` de PDF PREMULTIPLICA: la nueva matriz actúa antes de la vigente. */
function componer(m, c) {
  return [
    m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3],
    m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3],
    m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5],
  ];
}

/** La escala que la CTM le aplica a un grosor de línea: la raíz de su determinante. */
function escalaDe(ctm) {
  const det = Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]);
  return det > 0 ? Math.sqrt(det) : 1;
}

/** La caja de una forma que su madre dejó fuera de la suya: no pinta nada, y se dice así. */
const CAJA_VACIA = Object.freeze({ x0: 0, x1: -1, y0: 0, y1: -1 });

/** ¿Los dos rectángulos (normalizados) se tocan? Si no, lo de adentro no se dibuja. */
function seTocan(a, caja) {
  return !(a.x1 < caja.x0 || a.x0 > caja.x1 || a.y1 < caja.y0 || a.y0 > caja.y1);
}

/**
 * UN SEGMENTO RECORTADO A LA CAJA DE SU FORMA, o `null` si queda afuera.
 *
 * `/BBox` no es decoración: un XObject de formulario **recorta** su contenido a esa caja, así que
 * lo que se dibuja fuera de ella NO ESTÁ EN LA PÁGINA. Un lector que la ignore inventa bordes de
 * celda a partir de tinta que el documento no muestra — y una raya inventada en el sitio
 * equivocado es peor que ninguna: `rejilla.mjs` la toma por columna.
 *
 * SE RECORTA LO AXIAL Y SE DESCARTA LO DIAGONAL, que no es una asimetría caprichosa: una diagonal
 * nunca puede ser una raya (`rayaDeSegmento` la rechaza por orientación), y recortarla le movería
 * las puntas hasta dejarla axial — o sea, fabricaría una raya a partir de lo único que con certeza
 * no lo es.
 */
function recortarSegmento(s, caja) {
  if (!caja) return s;
  const a = { x0: Math.min(s.x0, s.x1), x1: Math.max(s.x0, s.x1), y0: Math.min(s.y0, s.y1), y1: Math.max(s.y0, s.y1) };
  if (!seTocan(a, caja)) return null;
  const axial = Math.abs(s.y1 - s.y0) <= TOL_ALINEACION || Math.abs(s.x1 - s.x0) <= TOL_ALINEACION;
  if (!axial) return (a.x0 >= caja.x0 && a.x1 <= caja.x1 && a.y0 >= caja.y0 && a.y1 <= caja.y1) ? s : null;
  return {
    ...s,
    x0: Math.max(a.x0, caja.x0), x1: Math.min(a.x1, caja.x1),
    y0: Math.max(a.y0, caja.y0), y1: Math.min(a.y1, caja.y1),
  };
}

/** Un rectángulo recortado a la caja de su forma, o `null`. Acá la intersección es EXACTA. */
function recortarRectangulo(r, caja) {
  if (!caja) return r;
  const a = { x0: Math.min(r.x0, r.x1), x1: Math.max(r.x0, r.x1), y0: Math.min(r.y0, r.y1), y1: Math.max(r.y0, r.y1) };
  if (!seTocan(a, caja)) return null;
  return {
    x0: Math.max(a.x0, caja.x0), x1: Math.min(a.x1, caja.x1),
    y0: Math.max(a.y0, caja.y0), y1: Math.min(a.y1, caja.y1),
  };
}

/** La caja AABB de un `/BBox` ya transformado por la matriz de su forma. */
function cajaDeForma(bbox, ctm) {
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite)) return null;
  const [x0, y0, x1, y1] = bbox;
  const e = [aplicar(ctm, x0, y0), aplicar(ctm, x1, y0), aplicar(ctm, x1, y1), aplicar(ctm, x0, y1)];
  const xs = e.map((p) => p[0]), ys = e.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/**
 * LA GEOMETRÍA DE UN CONTENT STREAM: los segmentos rectos y los rectángulos que PINTA, ya en
 * espacio de usuario. PURA.
 *
 * Es un intérprete mínimo de la máquina de caminos del PDF: pila gráfica (`q`/`Q`), matriz
 * (`cm`), construcción (`m l re h`, y las curvas sólo para mover el punto actual), pintura
 * (`S s f F f* B B* b b* n`) y —desde que se midió que hacía falta— el `Do` de un XObject de
 * FORMULARIO, que trae su propio programa.
 *
 * DOS COSAS QUE PARECEN DE MÁS Y NO LO SON:
 *   · `n` NO pinta, y eso importa: `W n` es el modismo con el que un PDF declara un RECORTE. Ese
 *     camino nunca se dibuja, y contarlo inventaría un borde de celda en el margen de cada página.
 *   · un `re` seguido de `f` es la forma MÁS COMÚN de imprimir una raya —un rectángulo altísimo y
 *     delgado—, no una excepción. Un lector que sólo mire `S` se pierde la mitad de las tablas del
 *     mundo y concluiría, con toda la seguridad del mundo, que este documento no dibuja nada.
 *
 * ── EL `Do`: POR QUÉ SE ABRE, Y QUÉ CAMBIA ESO ──────────────────────────────────────────────
 * Hasta el recibo 0150 este módulo NO entraba en un `Do`: los CONTABA, con el argumento —correcto—
 * de que «no dibujo nada» y «lo dibujo donde no miraste» son dos respuestas distintas. Lo que
 * faltaba era preguntarle al corpus cuál de las dos era. **Medido sobre los 25 estados reales de
 * `santander-crédito` (las tres tarjetas): 14 rayas por documento, TODAS horizontales, CERO
 * verticales, CERO rejillas — y de 160 a 232 `Do` sin abrir por documento.** Sin una sola vertical
 * `rejillasDePagina` no puede formar ninguna rejilla, así que la tercera fuente del alcance
 * (§B11-GEO) quedaba estructuralmente MUDA en el 100% del corpus que existe para servir. Abriendo
 * las formas, los mismos 25 documentos entregan de 136 a 963 horizontales, de 146 a 677 verticales
 * y de 8 a 11 rejillas. La tabla estaba dibujada; estaba detrás de una puerta declarada cerrada.
 *
 * SE ABRE SÓLO LO QUE ES UNA FORMA. Un `/Subtype /Image` —el ráster del escaneo— no se abre y se
 * CUENTA (`xobject-no-es-forma`): no tiene geometría vectorial, y «no la abrí» y «no tenía» no son
 * lo mismo. Las cinco negativas de `SIN_FORMA` viajan contadas, y la suma de todas más las
 * abiertas da los `Do` vistos: un censo que no cierra es un censo que esconde un camino.
 *
 * @param {Buffer} buf
 * @param {object} [opts]
 * @param {(nombre:string, recursos:any) => object|null} [opts.abrir] — resuelve un `Do`. Devuelve
 *   `{id, datos, matriz, bbox, recursos}` (se abre), `{motivo}` (se cuenta y no se abre), o `null`
 *   (= `forma-no-declarada-en-recursos`). Sin este parámetro el comportamiento es el de antes:
 *   los `Do` se cuentan y no se siguen.
 * @param {any} [opts.recursos] — el contexto de recursos del programa que entra, opaco para acá.
 * @returns {{segmentos:Array, rectangulos:Array, trazos:number, rellenos:number, formas:number,
 *            formas_abiertas:number, motivos_de_forma:object}}
 */
export function geometriaDeContenido(buf, { abrir = null, recursos = null, sellos = false } = {}) {
  const acc = { segmentos: [], rectangulos: [], trazos: 0, rellenos: 0, formas: 0, formas_abiertas: 0, motivos_de_forma: {} };
  // SPEC-F2§B11-SIGNO — los SELLOS (imágenes inline de 1 bit) se juntan SÓLO si se piden. Sin la
  // opción el recorrido no los mira y su salida es la de siempre, clave por clave.
  if (sellos) acc.sellos = [];
  interpretar(buf, { ctm: [1, 0, 0, 1, 0, 0], ancho: 1, recursos, caja: null }, { abrir, prof: 0, abiertas: new Set() }, acc);
  return acc;
}

/**
 * EL DICCIONARIO DE UNA IMAGEN INLINE (`BI … ID`), leído de sus tokens. Las claves vienen ABREVIADAS
 * o enteras (`/W` o `/Width`), y la especificación permite las dos: se normalizan acá, una vez.
 * Los valores que importan son números, nombres, booleanos y el arreglo `/D`; lo demás se ignora.
 */
const CLAVE_INLINE = { W: "W", Width: "W", H: "H", Height: "H", IM: "IM", ImageMask: "IM", BPC: "BPC",
  BitsPerComponent: "BPC", D: "D", Decode: "D", F: "F", Filter: "F" };
function diccionarioInline(buf, toks, desde, hasta) {
  const d = {};
  let k = desde;
  while (k < hasta) {
    const t = toks[k];
    if (t.t !== "nombre") { k++; continue; }
    const clave = CLAVE_INLINE[buf.toString("latin1", t.i, t.fin)];
    const v = toks[k + 1];
    k += 2;
    if (!clave || !v) continue;
    if (v.t === "num") d[clave] = v.v;
    else if (v.t === "nombre") d[clave] = [buf.toString("latin1", v.i, v.fin)];
    else if (v.t === "op" && (v.v === "true" || v.v === "false")) d[clave] = v.v === "true";
    else if (v.t === "otro") {
      // Un arreglo: los números (`/D [1 0]`) o los nombres (`/F [/AHx /Fl]`) hasta que cierra.
      const items = [];
      while (k < hasta && toks[k].t !== "otro") {
        const x = toks[k];
        if (x.t === "num") items.push(x.v);
        else if (x.t === "nombre") items.push(buf.toString("latin1", x.i, x.fin));
        k++;
      }
      k++;
      d[clave] = items;
    }
  }
  return d;
}

/**
 * UN SELLO INLINE → su caja de tinta en espacio de usuario y su FORMA (`glifo-de-signo.mjs`). PURA.
 *
 * Sólo es sello lo que el documento DECLARA máscara (`/IM true`): una imagen de color o de grises no
 * pinta «con la tinta vigente», y su forma no querría decir lo mismo. La imagen ocupa el CUADRADO
 * UNIDAD bajo la CTM, con su fila 0 ARRIBA; la caja que sale es la de la TINTA, no la del sello, que
 * trae margen en blanco. Un filtro que no se entiende se NOMBRA, jamás se lee basura como glifo.
 */
function selloInline(buf, toks, kBI, kID, kEI, ctm) {
  const d = diccionarioInline(buf, toks, kBI + 1, kID);
  const W = d.W, H = d.H;
  const cajaDe = (u0, v0, u1, v1) => {
    const e = [aplicar(ctm, u0, v0), aplicar(ctm, u1, v0), aplicar(ctm, u1, v1), aplicar(ctm, u0, v1)];
    const xs = e.map((p) => p[0]), ys = e.map((p) => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };
  if (d.IM !== true || !Number.isInteger(W) || !Number.isInteger(H) || W < 1 || H < 1 || (d.BPC != null && d.BPC !== 1)) {
    return { ...cajaDe(0, 0, 1, 1), forma: null, motivo: SIN_FORMA_DE_SIGNO.NO_ES_SELLO };
  }
  // Los datos empiezan UN byte después de `ID` y llegan hasta `EI`. El blanco que precede a `EI`
  // puede ser separador o el último byte de los datos —la especificación no lo distingue—, así que
  // se conserva: el decodificador lee sólo los bytes que el tamaño declarado pide.
  const desde = toks[kID].i + 3;
  const hasta = kEI != null ? toks[kEI].i : buf.length;
  let datos = buf.subarray(desde, Math.max(desde, hasta));
  const filtros = Array.isArray(d.F) ? d.F : [];
  if (filtros.length) {
    if (filtros.length === 1 && (filtros[0] === "Fl" || filtros[0] === "FlateDecode")) {
      let inflado = null;
      for (const corte of [0, 1]) {
        const r = inflarAcotado(datos.subarray(0, datos.length - corte));
        if (r.datos) { inflado = r.datos; break; }
        // Past the ceiling the other cut would only fail the same way: refuse, with the refusal named.
        if (r.motivo === MOTIVOS_DE_INFLADO.EXCEDE_TOPE) return { ...cajaDe(0, 0, 1, 1), forma: null, motivo: SIN_FORMA_DE_SIGNO.EXCEDE_TOPE };
        // else: the trailing blank was a separator, try one byte shorter
      }
      if (!inflado) return { ...cajaDe(0, 0, 1, 1), forma: null, motivo: SIN_FORMA_DE_SIGNO.FILTRO };
      datos = inflado;
    } else {
      return { ...cajaDe(0, 0, 1, 1), forma: null, motivo: SIN_FORMA_DE_SIGNO.FILTRO };
    }
  }
  const invertida = Array.isArray(d.D) && d.D[0] === 1 && d.D[1] === 0;
  const dec = decodificarSello({ ancho: W, alto: H, datos, invertida });
  if (!dec.ok) return { ...cajaDe(0, 0, 1, 1), forma: null, motivo: dec.motivo };
  const escalaX = Math.hypot(ctm[0], ctm[1]) / W, escalaY = Math.hypot(ctm[2], ctm[3]) / H;
  const f = formaDeSello({ ancho: W, alto: H, pinta: dec.pinta, escalaX, escalaY });
  if (!f.tinta) return { ...cajaDe(0, 0, 1, 1), forma: null, motivo: f.motivo };
  const { c0, r0, c1, r1 } = f.tinta;
  return { ...cajaDe(c0 / W, 1 - (r1 + 1) / H, (c1 + 1) / W, 1 - r0 / H), forma: f.forma, motivo: f.motivo };
}

/**
 * EL RECORRIDO, con el estado gráfico que hereda de quien lo llamó. Es la misma máquina para el
 * programa de una página y para el de una forma: una forma NO es otro documento, es un pedazo del
 * mismo programa con una matriz encima. Dos intérpretes se separarían, y el de la forma sería el
 * que un día deja de saltar una cadena `(…)`.
 */
function interpretar(buf, estado, ctx, acc) {
  let ctm = estado.ctm.slice();
  let ancho = estado.ancho;
  const pila = [];
  let ops = [];
  let nombre = null;
  let cur = null, inicio = null;
  let camino = [];       // segmentos del camino en construcción, ya transformados
  let rects = [];        // rectángulos del camino en construcción, ya transformados

  const num = (k) => {
    const v = ops[ops.length - k];
    return Number.isFinite(v) ? v : 0;
  };
  const trazar = (x0, y0, x1, y1) => {
    camino.push({ x0, y0, x1, y1, grosor: Math.max(ancho * escalaDe(ctm), 0.1) });
  };
  const limpiar = () => { camino = []; rects = []; cur = null; inicio = null; };
  // EL RECORTE SE APLICA AL SALIR, una vez por pieza y con la caja de la forma que la dibujó. La
  // caja de una forma anidada ya viene recortada por la de su madre, así que la composición sale
  // sola: cada nivel sólo tiene que conocer la suya.
  const emitirSegmentos = (lista) => {
    for (const s of lista) {
      const r = recortarSegmento(s, estado.caja);
      if (r) acc.segmentos.push(r);
    }
  };
  const emitirRectangulos = (lista) => {
    for (const r of lista) {
      const c = recortarRectangulo(r, estado.caja);
      if (c) acc.rectangulos.push(c);
    }
  };
  const marcarForma = (m) => { acc.motivos_de_forma[m] = (acc.motivos_de_forma[m] || 0) + 1; };

  const toks = tokensDeContenido(buf);
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    // SPEC-F2§B11-SIGNO — UNA IMAGEN INLINE (`BI … ID … EI`), sólo si se pidieron los sellos. Su
    // diccionario son nombres y números que NO son operandos de nadie, así que saltarlos no cambia
    // un solo camino: sin la opción, el recorrido es el de siempre.
    if (acc.sellos && t.t === "op" && t.v === "BI") {
      let kID = k + 1;
      while (kID < toks.length && !(toks[kID].t === "op" && toks[kID].v === "ID")) kID++;
      if (kID >= toks.length) break; // un `BI` sin `ID`: el resto del programa no se puede leer
      let kEI = kID + 1;
      while (kEI < toks.length && !(toks[kEI].t === "op" && toks[kEI].v === "EI")) kEI++;
      const s = selloInline(buf, toks, k, kID, kEI < toks.length ? kEI : null, ctm);
      const c = recortarRectangulo(s, estado.caja);
      if (c) acc.sellos.push({ ...c, forma: s.forma, motivo: s.motivo });
      k = kEI;
      ops = [];
      nombre = null;
      continue;
    }
    if (t.t === "num") { ops.push(t.v); continue; }
    // El NOMBRE se retiene porque es el operando de `Do`, y se lee del buffer de ESTE programa:
    // el token sólo trae su tramo de bytes (ver `tokensDeContenido`). Los OPERANDOS NUMÉRICOS se
    // descartan igual que antes de que los nombres se retuvieran — un nombre sigue cortando la
    // lista de operandos, y lo único que cambia es que ahora se recuerda cuál era.
    if (t.t === "nombre") { nombre = buf.toString("latin1", t.i, t.fin); ops = []; continue; }
    if (t.t !== "op") { ops = []; nombre = null; continue; }
    switch (t.v) {
      case "q": pila.push([ctm.slice(), ancho]); break;
      case "Q": { const p = pila.pop(); if (p) { ctm = p[0]; ancho = p[1]; } break; }
      case "cm": if (ops.length >= 6) ctm = componer(ops.slice(-6), ctm); break;
      case "w": if (ops.length >= 1) ancho = num(1); break;
      case "gs": break; // el grosor puede venir en un ExtGState; no se sigue, y por eso el mínimo
      case "m": if (ops.length >= 2) { cur = aplicar(ctm, num(2), num(1)); inicio = cur; } break;
      case "l": if (ops.length >= 2 && cur) { const p = aplicar(ctm, num(2), num(1)); trazar(cur[0], cur[1], p[0], p[1]); cur = p; } break;
      case "c": if (ops.length >= 6) { cur = aplicar(ctm, num(2), num(1)); } break;
      case "v": case "y": if (ops.length >= 4) { cur = aplicar(ctm, num(2), num(1)); } break;
      case "h": if (cur && inicio) { trazar(cur[0], cur[1], inicio[0], inicio[1]); cur = inicio; } break;
      // EL `break` VA AFUERA DEL `if`, y no es estilo: adentro, un `re` con menos de cuatro
      // operandos CAE por el switch hasta `case "S"` y TRAZA un camino que nadie pintó. Inventa
      // rayas —y además cuenta un trazo de más— a partir de un operador malformado.
      case "re": {
        if (ops.length >= 4) {
          const [x, y, w, h] = ops.slice(-4);
          const esquinas = [aplicar(ctm, x, y), aplicar(ctm, x + w, y), aplicar(ctm, x + w, y + h), aplicar(ctm, x, y + h)];
          const xs = esquinas.map((p) => p[0]), ys = esquinas.map((p) => p[1]);
          rects.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
          // Un `re` también deja el camino cerrado y trazable: sus cuatro lados son segmentos.
          const g = Math.max(ancho * escalaDe(ctm), 0.1);
          for (let k = 0; k < 4; k++) {
            const a = esquinas[k], b = esquinas[(k + 1) % 4];
            camino.push({ x0: a[0], y0: a[1], x1: b[0], y1: b[1], grosor: g, deRect: true });
          }
          cur = esquinas[0]; inicio = esquinas[0];
        }
        break;
      }
      case "S": case "s":
        if (t.v === "s" && cur && inicio) trazar(cur[0], cur[1], inicio[0], inicio[1]);
        acc.trazos++;
        emitirSegmentos(camino);
        limpiar();
        break;
      case "f": case "F": case "f*":
        acc.rellenos++;
        emitirRectangulos(rects);
        limpiar();
        break;
      case "B": case "B*": case "b": case "b*":
        acc.trazos++; acc.rellenos++;
        emitirSegmentos(camino);
        emitirRectangulos(rects);
        limpiar();
        break;
      case "n":
        limpiar();
        break;
      case "Do": {
        acc.formas++;
        if (!ctx.abrir) break; // sin resolutor el comportamiento es el de antes: se cuenta y ya
        const f = nombre != null ? ctx.abrir(nombre, estado.recursos) : null;
        if (!f) { marcarForma(SIN_FORMA.NO_DECLARADA); break; }
        if (f.motivo) { marcarForma(f.motivo); break; }
        if (ctx.abiertas.has(f.id)) { marcarForma(SIN_FORMA.CICLO); break; }
        if (ctx.prof >= MAX_ANIDAMIENTO_DE_FORMA) { marcarForma(SIN_FORMA.PROFUNDIDAD); break; }
        // La `/Matrix` de la forma actúa ANTES de la CTM vigente, igual que un `cm`: es la misma
        // premultiplicación, y equivocarla deja la tabla entera en otro sitio del papel.
        const m = Array.isArray(f.matriz) && f.matriz.length === 6 && f.matriz.every(Number.isFinite)
          ? componer(f.matriz, ctm) : ctm;
        const propia = cajaDeForma(f.bbox, m);
        // La caja EFECTIVA es la intersección con la de la madre: una forma no puede pintar fuera
        // de donde su madre la dejó pintar. Y si las dos NO se tocan, la forma no pinta NADA —
        // `CAJA_VACIA`, jamás `null`, que acá querría decir «sin recorte» y la dejaría pintar
        // entera. Es la misma confusión ciego/vacío de siempre, con las dos peores consecuencias
        // del módulo: bordes inventados en mitad del papel.
        const caja = propia && estado.caja
          ? (recortarRectangulo(propia, estado.caja) || CAJA_VACIA)
          : (propia || estado.caja);
        acc.formas_abiertas++;
        ctx.abiertas.add(f.id);
        ctx.prof++;
        interpretar(f.datos, { ctm: m, ancho, recursos: f.recursos ?? estado.recursos, caja }, ctx, acc);
        ctx.prof--;
        ctx.abiertas.delete(f.id);
        break;
      }
      default: break;
    }
    ops = [];
    nombre = null;
  }
}

/**
 * Un segmento o rectángulo de espacio de usuario → una RAYA en el marco de las palabras, o `null`
 * si no es una raya.
 *
 * La raya que sale es siempre el RECTÁNGULO DE TINTA (`x,y,x2,y2`), no una línea sin espesor: la
 * pregunta «¿esta raya le pasa por encima a esta palabra?» —que es la mitad (a) del encargo— se
 * contesta sobre la tinta, y un segmento ideal de grosor cero nunca cruza nada.
 */
function rayaDeSegmento(s, aMarco) {
  const [x0, y0] = aMarco(s.x0, s.y0);
  const [x1, y1] = aMarco(s.x1, s.y1);
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const g = Math.max(s.grosor, 0.1);
  if (dy <= TOL_ALINEACION && dx >= LARGO_MINIMO_DE_RAYA) {
    const y = (y0 + y1) / 2;
    return { x: Math.min(x0, x1), y: y - g / 2, x2: Math.max(x0, x1), y2: y + g / 2, orientacion: "horizontal", via: "trazo" };
  }
  if (dx <= TOL_ALINEACION && dy >= LARGO_MINIMO_DE_RAYA) {
    const x = (x0 + x1) / 2;
    return { x: x - g / 2, y: Math.min(y0, y1), x2: x + g / 2, y2: Math.max(y0, y1), orientacion: "vertical", via: "trazo" };
  }
  return null;
}

function rayaDeRectangulo(r, aMarco) {
  const [ax, ay] = aMarco(r.x0, r.y0);
  const [bx, by] = aMarco(r.x1, r.y1);
  const x = Math.min(ax, bx), x2 = Math.max(ax, bx);
  const y = Math.min(ay, by), y2 = Math.max(ay, by);
  const w = x2 - x, h = y2 - y;
  if (h <= GROSOR_MAXIMO_DE_RAYA && w >= LARGO_MINIMO_DE_RAYA) return { x, y, x2, y2, orientacion: "horizontal", via: "relleno" };
  if (w <= GROSOR_MAXIMO_DE_RAYA && h >= LARGO_MINIMO_DE_RAYA) return { x, y, x2, y2, orientacion: "vertical", via: "relleno" };
  return null;
}

/** Dos rayas son la MISMA cuando su tinta coincide dentro de la holgura de alineación. */
function mismaRaya(a, b) {
  return a.orientacion === b.orientacion
    && Math.abs(a.x - b.x) <= TOL_ALINEACION && Math.abs(a.x2 - b.x2) <= TOL_ALINEACION
    && Math.abs(a.y - b.y) <= TOL_ALINEACION && Math.abs(a.y2 - b.y2) <= TOL_ALINEACION;
}

/**
 * LAS RAYAS DE UN PDF, página por página, en el marco de las palabras.
 *
 * `ok:true` de una página significa QUE SE MIRÓ; `rayas: []` con `ok:true` es una MEDICIÓN («este
 * documento no dibuja rayas»), y una página con `motivo` es CEGUERA. Los dos niveles salen con
 * nombres distintos, que es la distinción de `cobertura-declarada.mjs` otra vez.
 *
 * ── Y LOS SELLOS, CUANDO SE PIDEN (`{glifos:true}`, SPEC-F2§B11-SIGNO) ──────────────────────
 * Cada página `ok` lleva además `glifos`: un renglón por imagen inline del programa, con la caja de
 * su TINTA en el mismo marco de las palabras y su FORMA (`+`, `-` o `null` con su motivo; ver
 * `glifo-de-signo.mjs`). Este productor imprime TODO su texto como sellos, así que casi todos salen
 * `null` —son palabras—, y eso es correcto: lo que se pregunta después es qué hay en UNA celda.
 * Leak-safe por construcción: cajas y una forma de un vocabulario de dos, jamás un píxel. Sin la
 * opción, la salida es la de siempre, clave por clave.
 *
 * @param {Buffer} pdf
 * @param {{glifos?:boolean}} [opts]
 * @returns {{paginas:Array, trazos:number, rellenos:number, segmentos:number, rectangulos:number,
 *            rayas:number, rellenos_gruesos:number, descartadas:number, motivos:object}}
 */
export function rayasDelPdf(pdf, { glifos = false } = {}) {
  const doc = abrirDocumento(pdf);
  const paginas = paginasOrdenadas(doc);
  const informe = {
    paginas: [], trazos: 0, rellenos: 0, segmentos: 0, rectangulos: 0, formas: 0,
    formas_abiertas: 0, motivos_de_forma: {},
    rayas: 0, rellenos_gruesos: 0, descartadas: 0, motivos: {},
    ...(glifos ? { glifos: 0, glifos_por_forma: { "+": 0, "-": 0, sin_forma: 0 } } : {}),
  };
  const marcar = (m) => { informe.motivos[m] = (informe.motivos[m] || 0) + 1; };

  /**
   * QUÉ OBJETO DIBUJA UN `Do`. Es la única parte de esto que sabe de objetos indirectos: el
   * intérprete de arriba recibe bytes y una matriz, y no tiene por qué saber qué es un `/XObject`.
   *
   * `recursos` VIAJA: una forma puede declarar los SUYOS, y si no los declara hereda los de quien
   * la dibujó (la especificación lo permite y los documentos reales lo usan). Resolver siempre
   * contra los de la página dejaría sin abrir toda forma anidada que traiga recursos propios.
   */
  const abrir = (nombre, recursos) => {
    const xobjs = entradasIndirectas(subdiccionario(doc, recursos, "XObject"));
    const num = xobjs.get(nombre);
    if (num === undefined) return null;
    const dic = doc.dic(num) || "";
    if (!/\/Subtype\s*\/Form\b/.test(dic)) return { motivo: SIN_FORMA.NO_ES_FORMA };
    const st = doc.stream(num);
    if (!st.datos) return { motivo: SIN_FORMA.ILEGIBLE };
    const m = /\/Matrix\s*\[([^\]]*)\]/.exec(dic);
    return {
      id: num,
      datos: st.datos,
      matriz: m ? m[1].trim().split(/\s+/).map(Number) : null,
      bbox: rectanguloDe(dic, "BBox"),
      recursos: subdiccionario(doc, dic, "Resources"),
    };
  };

  paginas.forEach((pg, i) => {
    const numero = i + 1;
    const rot = ((Number(pg.heredado.rotate) || 0) % 360 + 360) % 360;
    if (rot !== 0) {
      informe.paginas.push({ numero, ok: false, motivo: SIN_RAYAS.ROTADA, rayas: [] });
      marcar(SIN_RAYAS.ROTADA);
      return;
    }
    const caja = pg.heredado.cropBox || pg.heredado.mediaBox;
    if (!caja) {
      informe.paginas.push({ numero, ok: false, motivo: SIN_RAYAS.SIN_CAJA, rayas: [] });
      marcar(SIN_RAYAS.SIN_CAJA);
      return;
    }
    const x0 = Math.min(caja[0], caja[2]), y1 = Math.max(caja[1], caja[3]);
    const ancho = Math.abs(caja[2] - caja[0]), alto = Math.abs(caja[3] - caja[1]);
    // EL MARCO: espacio de usuario → puntos con el origen ARRIBA A LA IZQUIERDA de la caja
    // dibujada. La `y` se invierte, que es la mitad de esta línea y todo el motivo de que la
    // conversión viva en un solo sitio.
    const aMarco = (x, y) => [x - x0, y1 - y];

    const refs = refsDe(pg.dic, "Contents");
    if (!refs.length) {
      informe.paginas.push({ numero, ok: false, motivo: SIN_RAYAS.SIN_CONTENIDO, rayas: [], ancho, alto });
      marcar(SIN_RAYAS.SIN_CONTENIDO);
      return;
    }
    const partes = [];
    let ilegibles = 0;
    for (const r of refs) {
      const st = doc.stream(r);
      if (st.datos) partes.push(st.datos);
      else ilegibles++;
    }
    if (!partes.length) {
      informe.paginas.push({ numero, ok: false, motivo: SIN_RAYAS.CONTENIDO_ILEGIBLE, rayas: [], ancho, alto });
      marcar(SIN_RAYAS.CONTENIDO_ILEGIBLE);
      return;
    }
    // Los content streams de una página son UN programa partido: se concatenan con un blanco en
    // medio (la especificación lo manda), nunca se interpretan por separado — un `q` de la
    // primera parte abre un estado que la segunda cierra.
    const g = geometriaDeContenido(Buffer.concat(partes.flatMap((p) => [p, Buffer.from("\n")])),
      { abrir, recursos: pg.heredado.recursos, sellos: glifos });
    informe.trazos += g.trazos;
    informe.rellenos += g.rellenos;
    informe.formas += g.formas;
    informe.formas_abiertas += g.formas_abiertas;
    for (const [k, n] of Object.entries(g.motivos_de_forma)) {
      informe.motivos_de_forma[k] = (informe.motivos_de_forma[k] || 0) + n;
    }
    informe.segmentos += g.segmentos.length;
    informe.rectangulos += g.rectangulos.length;

    const rayas = [];
    const agregar = (r) => {
      if (!r) return false;
      if (rayas.length && mismaRaya(rayas[rayas.length - 1], r)) return true; // el borde repetido de un `re` trazado
      rayas.push(r);
      return true;
    };
    for (const s of g.segmentos) {
      if (!agregar(rayaDeSegmento(s, aMarco))) informe.descartadas++;
    }
    for (const r of g.rectangulos) {
      const raya = rayaDeRectangulo(r, aMarco);
      if (raya) { agregar(raya); continue; }
      const [ax, ay] = aMarco(r.x0, r.y0);
      const [bx, by] = aMarco(r.x1, r.y1);
      if (Math.abs(bx - ax) > GROSOR_MAXIMO_DE_RAYA && Math.abs(by - ay) > GROSOR_MAXIMO_DE_RAYA) informe.rellenos_gruesos++;
      else informe.descartadas++;
    }
    informe.rayas += rayas.length;
    if (!glifos) {
      informe.paginas.push({ numero, ok: true, motivo: null, ancho, alto, rayas });
      return;
    }
    // La caja de la tinta al marco de las palabras: misma conversión que las rayas, una vez.
    const sellos = g.sellos.map((s) => {
      const [ax, ay] = aMarco(s.x0, s.y0);
      const [bx, by] = aMarco(s.x1, s.y1);
      return { x: Math.min(ax, bx), y: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by), forma: s.forma, motivo: s.motivo };
    });
    informe.glifos += sellos.length;
    for (const s of sellos) informe.glifos_por_forma[s.forma ?? "sin_forma"]++;
    informe.paginas.push({ numero, ok: true, motivo: null, ancho, alto, rayas, glifos: sellos });
  });

  if (!paginas.length) marcar(SIN_RAYAS.SIN_CONTENIDO);
  return informe;
}

/** Las horizontales de una página, de arriba abajo. */
export function horizontales(rayas) {
  return (rayas || []).filter((r) => r.orientacion === "horizontal").sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Las verticales de una página, de izquierda a derecha. */
export function verticales(rayas) {
  return (rayas || []).filter((r) => r.orientacion === "vertical").sort((a, b) => a.x - b.x || a.y - b.y);
}
