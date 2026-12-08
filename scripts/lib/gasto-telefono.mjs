// gasto-telefono — «Tu gasto» para el TELÉFONO (D-GASTO 2026-11-11, respuesta 3 del capitán):
// llegan las gráficas AGREGADAS (categorías, banco, ritmo, hábitos) SIN nombres de comercio ni
// movimientos. El recibo 0328 queda intacto: este módulo JAMÁS llama `comercioDe` — compone
// `explorarGasto` con `conComercio: false`, así el detalle y el hábito de concentración ni siquiera
// se calculan en el proceso de la puerta. PURO: sin `fs`, sin libro, sin reloj.
//
// LA COMPOSICIÓN B (la del teléfono): primero los hábitos en frases; debajo, las gráficas que los
// sostienen. Periodo y filtros viajan por GET, plegados en la vista; default = mes calendario actual.

import { explorarGasto, filasDeGasto } from "./gasto-modelo.mjs";

export const VERSION_GASTO_TELEFONO = 1;

/**
 * «Tu gasto» agregado para el teléfono. Mismos insumos que el armado de la Mac, mismo juez
 * (`explorarGasto`); lo que cambia es que el comercio no se compone NUNCA acá.
 * @returns {{ok:true, version:number, explorar:object} | {ok:false, motivo:string}}
 */
export function componerGastoTelefono({ hoy, filas = [], tax = null, porMes = null, ingresos = [], entrada = {}, observacion = {} }) {
  if (!tax || !porMes) return { ok: false, motivo: "gasto-no-medido" };
  const gasto = filasDeGasto(filas, tax);
  const explorar = explorarGasto({ hoy, gasto, porMes, tax, ingresos, entrada, conComercio: false, observacion: { filas, ...observacion } });
  return { ok: true, version: VERSION_GASTO_TELEFONO, explorar };
}
