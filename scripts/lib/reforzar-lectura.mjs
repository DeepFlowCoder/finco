// reforzar-lectura — el REFUERZO del detalle de movimientos: una segunda lectura OCR completa
// que sólo puede convertir un DESCUADRE en un CUADRE, jamás al revés.
//
// QUÉ CURA, medido sobre `santander-crédito` (25 estados, reporte del scout 2026-09-27): el
// descuadre del detalle nace de filas omitidas y dígitos mal leídos en los MOVIMIENTOS, no del
// pie. La firma es la dirección MEZCLADA (unos estados SOBRAN y otros FALTAN dentro de la misma
// carpeta), que es la marca del daño de OCR renglón a renglón — no de una regla mal escrita.
// La lectura que cierra la mayor parte es Vision a 600 dpi, y es el MOTOR, no el dpi: tesseract
// a 450 y a 600 deja el mismo descuadre; Vision 600 sube el cuadre de 1/25 a 10/25. Es una cura
// PARCIAL y se dice: quedan 14 descuadres que ningún motor/resolución único resuelve.
//
// QUÉ NO ES. No cambia al juez: perfil, aserción, cuadre exacto y §B10 corren IDÉNTICOS sobre la
// lectura adoptada. Cambiar de motor cambia QUÉ SE LEYÓ, jamás QUIÉN JUZGA. Un saldo leído
// por Vision confirma bajo las mismas condiciones que uno leído por tesseract: si el estado cuadra.
//
// EL ALCANCE ES LISTA CERRADA Y NO VIVE ACÁ. Qué emisor declara un refuerzo y con qué motor/dpi
// es un hecho MEDIDO de esa familia de documentos, así que vive en el PERFIL
// (`refuerzoDetalleOcr`) y se consulta por `refuerzoDetalleOcrDeArtefacto` (la sexta hermana de
// `dpiOcrDeArtefacto`/`psmOcrDeArtefacto`). Hoy UN solo miembro: `santander-crédito`. Vision NO se
// extiende a débito (regresa: pierde la partición por regiones y rompe `bloque-de-totales-no-formado`)
// ni a HSBC (ya medido inútil, recibos 0132/0151). Ampliar la lista es una MEDICIÓN, no una bandera.
//
// EL DISPARO ES CERRADO: descuadre, totales-no-verificables o sin-movimientos. Son los tres
// rechazos de la primera lectura que la medición autorizó a intentar reparar; una lectura sana
// o cualquier otro error de extracción no paga ni ejecuta el segundo motor.
//
// LA COMPUERTA DE ADOPCIÓN (cuadre exacto + DOS lados), y por qué cada motivo es el que es:
//   · primera-ya-cuadra        — no hay nada que mejorar; tocar una lectura buena es cambiarla
//     sin un rechazo previo que lo justifique.
//   · refuerzo-descuadra       — el refuerzo también descuadra; un descuadre cambiado por OTRO
//     descuadre es la mentira de siempre, así que se conserva la primera.
//   · refuerzo-no-verificable  — el refuerzo no formó sus totales; no hay verde que adoptar.
//
// LECTURA COMPLETA, JAMÁS BANDAS MEZCLADAS. Se adopta la segunda lectura ENTERA o nada: reemplazar
// sólo una banda entre segmentaciones distintas causa campos ausentes (lo mismo que midió el scout
// del pie, del lado del detalle). Por eso el selector compara y devuelve la lectura entera.
//
// PROPUESTA DE ACOTAR ESTA FRASE (SPEC-F2§B11-FRANJA, no ratificada; es del capitán): lo medido fue
// mezclar BANDAS de dos SEGMENTACIONES distintas. La relectura de la franja (`relectura-franja.mjs`)
// mezcla CELDAS de dos pasadas del MISMO motor, ráster y dpi, y sólo donde la base no trae nada; y lo
// que esta compuerta recibe sigue siendo una lectura ENTERA que se adopta o no, por este mismo juez.

import { extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES } from "./pdf-estado.mjs";
import { subChequeoComposicion, ladosDelSubChequeo } from "./movimientos-composicion.mjs";

/** Los ÚNICOS desenlaces de la primera lectura que justifican pagar el refuerzo. */
export const DISPAROS_REFUERZO_DETALLE = new Set([
  "descuadre",
  "totales-no-verificables",
  "sin-movimientos",
]);

/** Decide el disparo sin volver a leer ni a extraer el documento. */
export function disparoDeRefuerzoDetalle({ extraccion, verificacion } = {}) {
  if (!extraccion?.ok) {
    return extraccion?.errores?.some((e) => e.motivo === "sin-movimientos-reconocidos")
      ? "sin-movimientos"
      : null;
  }
  if (!verificacion?.verificable) return "totales-no-verificables";
  if (!verificacion.ok) return "descuadre";
  return null;
}

/**
 * Evalúa una lectura completa con los mismos extractores de la ingesta. El cuadre del refuerzo
 * usa tolerancia CERO: un segundo motor sólo puede sustituir al primero con evidencia exacta.
 */
export function estadoDeLectura(paginas, perfil = PERFILES.generico, periodo = "1970-01", opcionesMovimiento = {}) {
  const extraccion = extraerMovimientos(paginas, { periodo, perfil, ...opcionesMovimiento });
  if (!extraccion.ok) {
    const sinMovimientos = extraccion.errores?.some((e) => e.motivo === "sin-movimientos-reconocidos");
    return {
      extraccion,
      totales: null,
      verificacion: null,
      composicion: null,
      lados: null,
      disparo: sinMovimientos ? "sin-movimientos" : null,
      motivo: sinMovimientos ? "sin-movimientos" : "extraccion-inconsistente",
    };
  }

  const totales = extraerTotales(paginas, perfil);
  const verificacion = verificarContraTotales(extraccion.filas, totales, 0);
  const composicion = subChequeoComposicion(extraccion.filas, totales);
  const lados = ladosDelSubChequeo(composicion);
  const disparo = disparoDeRefuerzoDetalle({ extraccion, verificacion });
  return { extraccion, totales, verificacion, composicion, lados, disparo, motivo: null };
}

/**
 * El cuadre de UNA lectura contra los totales que ELLA MISMA forma. Pregunta "¿esta lectura
 * se sostiene sola?", no "¿cómo se compara con la otra?" — de ahí sale que la compuerta del
 * refuerzo pueda exigir descuadre→cuadre sin confiar en que dos lecturas distintas formen
 * totales comparables.
 *
 * @param {Array} paginas las páginas YA extraídas de una lectura (misma forma que devuelve
 *        `extraerPaginas`: `{numero, palabras, rayas?}`).
 * @param {object} perfil el perfil del artefacto (mismo juez que `ingesta-pdf`).
 * @param {string} [periodo="1970-01"] el periodo del estado, para `extraerMovimientos`.
 * @returns {{verificable:boolean, ok?:boolean, motivo?:string, direccion?:string, n?:number}}
 *   la salida de `verificarContraTotales` tal cual; o `{verificable:false, ok:false,
 *   motivo:"extraccion-inconsistente"}` si la extracción misma no reconcilia (fail-closed).
 */
export function cuadreDeLectura(paginas, perfil = PERFILES.generico, periodo = "1970-01") {
  const estado = estadoDeLectura(paginas, perfil, periodo);
  if (!estado.extraccion.ok) {
    // Una extracción inconsistente NO es un cuadre: no se le puede preguntar "¿cuadra?" a una
    // lectura que no supo contar sus propias filas. Fail-closed hacia lo no-verificable.
    return { verificable: false, ok: false, motivo: "extraccion-inconsistente" };
  }
  return estado.verificacion;
}

/**
 * La compuerta del refuerzo: sólo considera la segunda lectura ante uno de los TRES rechazos
 * cerrados y la adopta únicamente si CUADRA EXACTO y la composición cierra por ambos lados.
 * Cualquier otra combinación devuelve la primera intacta, con el motivo NOMBRADO.
 *
 * @param {object} p
 * @param {Array} p.paginas  la lectura PRIMERA (la de siempre, la que ya se midió descuadrada).
 * @param {Array} p.refuerzo la lectura SEGUNDA, ya extraída con el motor/dpi del perfil.
 * @param {object} p.perfil  el perfil del artefacto.
 * @param {string} [p.periodo="1970-01"]
 * @param {object} [p.opcionesMovimiento={}] the extra options both readings pass to `extraerMovimientos`
 * @returns {{paginas:Array, aplicado:boolean, motivo:string|null, disparo:string|null,
 *   estado:ReturnType<typeof estadoDeLectura>}}
 *   `paginas` es la lectura a usar: la primera si no se aplicó, la segunda si sí.
 *   `motivo` es null cuando se aplicó, y nombra la negativa cuando no.
 *   `disparo` is the first reading's refusal that let the second one be tried, or null when it was not
 *   tried; `estado` is the state of the last reading judged.
 */
export function reforzarLecturaPorCuadre({ paginas, refuerzo, perfil, periodo = "1970-01", opcionesMovimiento = {} }) {
  const primera = estadoDeLectura(paginas, perfil, periodo, opcionesMovimiento);
  if (!DISPAROS_REFUERZO_DETALLE.has(primera.disparo)) {
    const motivo = primera.extraccion.ok && primera.verificacion?.ok
      ? "primera-ya-cuadra"
      : primera.motivo || "primera-no-reforzable";
    return { paginas, aplicado: false, motivo, disparo: null, estado: primera };
  }
  const segunda = estadoDeLectura(refuerzo, perfil, periodo, opcionesMovimiento);
  if (!segunda.extraccion.ok) {
    return { paginas, aplicado: false, motivo: "refuerzo-extraccion-inconsistente", disparo: primera.disparo, estado: segunda };
  }
  if (!segunda.verificacion.verificable) {
    return { paginas, aplicado: false, motivo: "refuerzo-no-verificable", disparo: primera.disparo, estado: segunda };
  }
  if (!segunda.verificacion.ok) {
    return { paginas, aplicado: false, motivo: "refuerzo-descuadra", disparo: primera.disparo, estado: segunda };
  }
  if (!segunda.lados.ok) {
    return { paginas, aplicado: false, motivo: segunda.lados.motivo, disparo: primera.disparo, estado: segunda };
  }
  return { paginas: refuerzo, aplicado: true, motivo: null, disparo: primera.disparo, estado: segunda };
}
