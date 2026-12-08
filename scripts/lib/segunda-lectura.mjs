// segunda-lectura — la fontanería IMPURA de la doble lectura: correr el segundo lector.
//
// Todo lo que DECIDE vive en `doble-lectura.mjs` (puro). Acá sólo pasa lo que no puede ser
// puro: invocar el extractor otra vez. El módulo es corto a propósito — cuanto más chico es el
// pedazo impuro, más grande es el pedazo que se puede falsar sin binarios.
//
// ─── DE DÓNDE SALE EL SEGUNDO LECTOR: DEL PERFIL, Y LA LISTA ES CERRADA ─────────────────────
// No se elige acá ni se inventa un default. El segundo lector es la OTRA configuración que el
// perfil YA declara en `lecturaOcr` — la que usa para su región. Eso no es reciclaje: es que
// para esos emisores está MEDIDO que las dos configuraciones leen distinto la misma página
// (recibos 0119 y 0120), y "leen distinto" es exactamente lo que se le pide a una segunda
// opinión. Un perfil que no declara una segunda configuración NO tiene segundo lector, y se
// dice por su nombre (`sin-segundo-lector-declarado`) en vez de fabricarle uno.
//
// Hoy eso son DOS perfiles: `hsbc` y `santander-débito`. Inventarle un `psm` alternativo a un
// emisor donde nadie midió que las dos lecturas difieren sería construir sobre el aire, y una
// segunda opinión que en realidad es la misma es peor que ninguna: confirma.
//
// ─── SIN RÁSTER NO HAY SEGUNDO LECTOR, Y ES UN RECHAZO ──────────────────────────────────────
// `extraerPaginas` sólo mira `lectura` en el camino de OCR: por la capa de texto el parámetro
// se IGNORA. O sea que pedir una segunda lectura sobre un PDF con texto devolvería,
// silenciosamente, EL MISMO LECTOR — dos veces la misma opinión, presentada como dos. Ese es el
// peor final posible para este mecanismo, así que se rechaza NOMBRADO antes de leer nada.
//
// ─── EL RÁSTER ES EL MISMO, LA SEGMENTACIÓN NO ──────────────────────────────────────────────
// `extraerPaginas` rasteriza de nuevo con el MISMO dpi, así que las dos lecturas caen sobre
// píxeles idénticos y sus coordenadas son comparables — la condición para poder emparejar una
// fila con su banda. Lo que cambia es cómo tesseract SEGMENTA esos píxeles, que es de donde
// sale la diferencia de opinión.
//
// Y POR ESO LAS **CAPAS** TAMBIÉN VIAJAN. `sinTrazosOcr` (§H1, recibo 0142) no elige una
// segmentación: elige QUÉ DOCUMENTO se rasteriza. En hsbc el rasterizador pinta la capa de
// trazos encima de la del texto y el importe llega roto — es el defecto que 0142 midió y curó.
// El primer lector ya se lee des-lineado; si el segundo no heredara la capa, su "segunda
// opinión" saldría del ráster SUCIO y la premisa de §DL («dos segmentaciones del MISMO
// ráster») dejaría de valer sin que nada fallara: el emparejamiento por banda estaría
// comparando dos documentos distintos. Sale del PERFIL que esta función ya recibe, no de un
// parámetro nuevo — dos caminos para el mismo hecho pueden discrepar, y el que discrepa acá
// devuelve los dos rásteres a ser distintos en silencio.
//
// HOY ES LATENTE Y CONVIENE SABER POR QUÉ: el único perfil que declara `sinTrazosOcr` es
// `hsbc`, y `hsbc` es `convencionSaldo: "deuda"` ⇒ `acusarPorCadena` corta en
// `convencion-sin-cadena-de-saldo` y nunca hay filas acusadas que releer. El día que un perfil
// con cadena declare la capa —o que hsbc gane una— el defecto se vuelve vivo. Un guard que
// espera a que el caso llegue es un guard que llega tarde.
//
// `leer` ES INYECTABLE, y sólo para el test. Mismo recurso que el `abrir` de `pantalla.mjs` y
// que `conRedEnvenenada` (`onboarding-privacy.mjs`): sin él, la propiedad "los dos lectores
// discrepan y el árbitro lo resuelve" sólo se podría medir esperando que tesseract se equivoque
// solo, o sea, no se podría medir. Es un PARÁMETRO DE FUNCIÓN y NO una bandera de CLI: ningún
// camino de usuario puede sustituir el segundo lector.

import { extraerPaginas } from "./extraer-paginas.mjs";
import { leerAcusadasEn } from "./doble-lectura.mjs";

/**
 * La configuración del SEGUNDO lector, según lo que el perfil ya declara.
 * @returns {{psm:string}|null}
 */
export function segundoLectorDe(perfil) {
  const lo = perfil?.lecturaOcr;
  if (!lo || !lo.fondo) return null;
  const fondo = String(lo.fondo.psm ?? "");
  const otra = (lo.regiones || [])
    .map((r) => String(r?.lectura?.psm ?? ""))
    .find((p) => p !== "" && p !== fondo);
  return otra ? { psm: otra } : null;
}

/**
 * Corre el segundo lector y devuelve qué leyó en cada fila acusada.
 *
 * @param {string} file
 * @param {object} o
 * @param {object} o.perfil
 * @param {Array<{ref, pagina, y0, y1}>} o.localizadores  dónde cae cada fila acusada
 * @param {boolean} o.ocr   TIENE que ser true (ver cabecera)
 * @param {string} [o.lang]
 * @param {number} [o.dpi]  el MISMO que usó la primera lectura
 * @param leer  el extractor. Sólo el test le pasa otra cosa.
 * @returns {{ok:true, lector1:string, lector2:string, lecturas:Map}|{ok:false, motivo:string}}
 */
export function segundaLecturaDeSospechosas(file, { perfil, localizadores = [], ocr, lang, dpi } = {}, leer = extraerPaginas) {
  if (ocr !== true) return { ok: false, motivo: "segundo-lector-seria-el-mismo" };
  const seg = segundoLectorDe(perfil);
  if (!seg) return { ok: false, motivo: "sin-segundo-lector-declarado" };
  if (!localizadores.length) return { ok: false, motivo: "sin-filas-que-releer" };
  let paginas2;
  try {
    // `regiones: []` A PROPÓSITO: la segunda lectura es UNA lectura entera con la otra
    // segmentación, no la combinación por regiones. Combinarlas devolvería, en la banda del
    // bloque, exactamente las palabras que ya tiene la primera — o sea, la misma opinión.
    //
    // `sinTrazos` SÍ VIAJA, y sale del PERFIL que ya está acá (ver la cabecera): las CAPAS con
    // las que se rasteriza no son una segmentación, son QUÉ DOCUMENTO se lee. Leerlo de
    // `perfil.sinTrazosOcr` —y no de un parámetro nuevo— es lo que hace imposible que discrepe
    // de lo que usó el primer lector.
    paginas2 = leer(file, { ocr: true, lang, dpi, lectura: seg, regiones: [], sinTrazos: !!perfil?.sinTrazosOcr });
  } catch (e) {
    return { ok: false, motivo: `segunda-lectura-fallo:${e.codigo || "?"}` };
  }
  const r = leerAcusadasEn(paginas2, { localizadores, perfil });
  if (!r.ok) return r;
  return {
    ok: true,
    lector1: `OCR psm ${perfil.lecturaOcr.fondo.psm}`,
    lector2: `OCR psm ${seg.psm}`,
    lecturas: r.lecturas,
  };
}

export const GLOSAS_DE_SEGUNDA_LECTURA = {
  "segundo-lector-seria-el-mismo": "sin --ocr no hay ráster que releer: por la capa de texto el segundo lector sería idéntico al primero, y dos veces la misma opinión no es una segunda opinión",
  "sin-segundo-lector-declarado": "este perfil no declara una segunda configuración de lectura, y no se le inventa una: sin evidencia de que lea distinto, no aporta",
  "sin-filas-que-releer": "no hay ninguna fila acusada sobre la que pedir una segunda opinión",
};

export function glosaDeSegundaLectura(motivo) {
  const base = String(motivo || "").split(":")[0];
  return GLOSAS_DE_SEGUNDA_LECTURA[motivo] || GLOSAS_DE_SEGUNDA_LECTURA[base] || null;
}
