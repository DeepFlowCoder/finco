// gasto-telefono-disco — el ARMADO IMPURO de «Tu gasto» para la puerta del teléfono (D-GASTO
// 2026-11-11, respuesta 3). UNA frontera, como `gasto-disco.mjs`: abre el libro en SÓLO LECTURA por
// `leerModeloPagos` (con su guarda de confinamiento) y en esa MISMA apertura compone la
// categorización viva. Quien compone es `gasto-telefono.mjs` (PURO, jamás `comercioDe`): lo que
// cruza al teléfono son agregados, nunca un comercio ni un movimiento (recibo 0328 intacto).
// Nada de acá imprime. El reloj lo pone el llamador (la puerta lo llama por petición, tras la sesión).

import { ultimasFechasDeEstados } from "./ledger.mjs";
import { intervalosDeEstados, entradaDeGasto } from "./gasto-observacion.mjs";
import { leerModeloPagos } from "./pagos-disco.mjs";
import { leerCategorizacion, componerLedger } from "./presupuesto-disco.mjs";
import { anotacionesDelLibro } from "./gasto-anotado-disco.mjs";
import { componerGastoTelefono } from "./gasto-telefono.mjs";

/**
 * «Tu gasto» agregado, leído y compuesto para el teléfono.
 * @param {object} p
 * @param {string} p.dbPath
 * @param {string|null} [p.raiz]  la raíz del repo (categorización viva)
 * @param {string} p.hoy
 * @param {object|null} [p.categorizacion]  las rutas de la categorización viva (las pruebas las traen)
 * @returns {{ok:true, version:number, explorar:object} | {ok:false, motivo:string}}
 */
export function leerGastoTelefono({ dbPath, raiz = null, hoy, categorizacion = null, entrada = {} } = {}) {
  try {
    const leido = leerModeloPagos({
      dbPath, raiz, hoy, quien: "tablero-telefono /gasto",
      extra: (db, insumos) => {
        const cat = leerCategorizacion({ raiz, ...(categorizacion ?? {}) });
        const filas = cat.ok ? componerLedger(db, { ...cat, hoy, anotaciones: anotacionesDelLibro(dbPath) }).filas : [];
        return { insumos, filas, observacion: { filas, intervalos: intervalosDeEstados(ultimasFechasDeEstados(db)) }, tax: cat.ok ? cat.tax : null };
      },
    });
    if (!leido.ok) return leido;
    return componerGastoTelefono({
      hoy, filas: leido.filas, tax: leido.tax, entrada: entradaDeGasto(entrada), observacion: leido.observacion,
      porMes: leido.insumos.presupuesto?.gasto_por_mes ?? null,
      ingresos: leido.insumos.presupuesto?.ingresos ?? [],
    });
  } catch (e) {
    return { ok: false, motivo: e?.codigo ?? e?.code ?? "gasto-ilegible" };
  }
}
