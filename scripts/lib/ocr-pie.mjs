// ocr-pie — arbitraje PURO de una segunda lectura pedida por un pie ilegible.
//
// No corrige glifos y no afloja el parser numérico. La lectura de refuerzo sólo puede
// reemplazar a la primera cuando el motivo exacto es `importe-del-pie-ilegible` y el mismo
// extractor de totales logra formar el bloque en el refuerzo. Después de elegir, los jueces
// normales (movimientos, aserción y cuadre exacto) vuelven a correr sobre UNA lectura completa.

import { extraerTotales } from "./pdf-estado.mjs";

/**
 * @returns {{paginas:Array, aplicado:boolean, motivo:string}}
 */
export function reforzarLecturaPorPie({ paginas, refuerzo, perfil } = {}) {
  const primera = extraerTotales(paginas || [], perfil);
  if (primera?.motivo !== "importe-del-pie-ilegible") {
    return { paginas: paginas || [], aplicado: false, motivo: "pie-no-ilegible" };
  }

  const segunda = extraerTotales(refuerzo || [], perfil);
  if (segunda?.verificable !== true) {
    return { paginas: paginas || [], aplicado: false, motivo: "refuerzo-sin-pie-usable" };
  }

  return { paginas: refuerzo || [], aplicado: true, motivo: "pie-legible-en-refuerzo" };
}
