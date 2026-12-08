// escenario-disco — el ARMADO IMPURO de «Armar escenario» (recibo 0331). UNA frontera, como
// `tablero-hogar-disco.mjs`: abre el libro en SÓLO LECTURA por `leerModeloPagos` (con su guarda de
// confinamiento), y en esa MISMA apertura toma los insumos con que se construyó el modelo, las
// declaraciones guardadas y la taxonomía con que se compuso el gasto. Dos aperturas serían dos
// fotos: el plan vigente y el escenario contarían deudas distintas.
//
// No juzga: quien calcula es `escenario.mjs` (PURO). Nada de acá imprime; el reloj lo pone el llamador.

import { leerModeloPagos } from "./pagos-disco.mjs";
import { leerDeclaraciones } from "./ledger.mjs";
import { baseDeEscenario } from "./escenario.mjs";

/**
 * EL ESCENARIO, leído: el `ModeloPagos` validado (el plan vigente), sus insumos, las filas de
 * declaraciones y la BASE del escenario armada sobre ellos.
 *
 * @param {object} p
 * @param {string} p.dbPath
 * @param {string|null} [p.raiz]  la raíz de `data/estados_cuenta/` (cobertura, MSI); sin ella, ciega
 * @param {string} p.hoy
 * @param {object|null} [p.categorizacion]  las rutas de la categorización viva (la app las trae)
 * @returns {{ok:true, modelo:object, insumos:object, filas:object[], tax:object|null, base:object} | {ok:false, motivo:string, errores?:object[]}}
 */
export function leerEscenario({ dbPath, raiz = null, hoy, categorizacion = null, quien = "escenario" } = {}) {
  const leido = leerModeloPagos({
    dbPath, raiz, hoy, quien, categorizacion,
    // La taxonomía con la que se COMPUSO el gasto: la que `pagos-disco` ya leyó en esa misma
    // composición; sin gasto no hay categorías que recortar (fail-closed: jamás otra taxonomía).
    extra: (db, insumos) => ({ insumos, filas: leerDeclaraciones(db), tax: insumos.presupuesto?.tax ?? null }),
  });
  if (!leido.ok) return leido;
  return { ...leido, base: baseDeEscenario({ modelo: leido.modelo, insumos: leido.insumos, tax: leido.tax, hoy }) };
}
