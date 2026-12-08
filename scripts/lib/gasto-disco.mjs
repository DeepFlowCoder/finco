// gasto-disco — el ARMADO IMPURO de «Tu gasto» (`/gasto` de la app local). UNA frontera, como
// `escenario-disco.mjs`: abre el libro en SÓLO LECTURA por `leerModeloPagos` (con su guarda de
// confinamiento) y en esa MISMA apertura compone la categorización viva (las filas enteras, en
// memoria), lee los costos explícitos de las tarjetas y las declaraciones del escenario. Dos
// aperturas serían dos fotos: el plan del bloque «recortable» y el gasto de arriba contarían cosas
// distintas.
//
// No juzga: quien compone es `gasto-modelo.mjs` (PURO). Nada de acá imprime: las filas llevan
// descripciones reales y sólo la pantalla de la Mac las dibuja. El reloj lo pone el llamador.

import { leerModeloPagos } from "./pagos-disco.mjs";
import { leerCategorizacion, componerLedger } from "./presupuesto-disco.mjs";
import { anotacionesDelLibro } from "./gasto-anotado-disco.mjs";
import { leerTarjetas, leerMovimientosParaCostoTarjetas, tablaExiste, ultimasFechasDeEstados } from "./ledger.mjs";
import { costosPorTarjetaPeriodo } from "./costo-tarjetas.mjs";
import { baseDeEscenario } from "./escenario.mjs";
import { intervalosDeEstados } from "./gasto-observacion.mjs";
import { construirAnalisisGasto } from "./gasto-modelo.mjs";

/**
 * «Tu gasto», leído y compuesto.
 * @param {object} p
 * @param {string} p.dbPath
 * @param {string|null} [p.raiz]  la raíz de `data/estados_cuenta/` (cobertura, MSI)
 * @param {string} p.hoy
 * @param {object|null} [p.categorizacion]  las rutas de la categorización viva (la app las trae)
 * @param {Function} p.cuerpoDeVariables  el de `acciones/escenario.mjs`
 * @param {object} [p.explorarEntrada]  lo pedido por la URL (periodo y filtros, D-GASTO)
 * @param {boolean} [p.conComercio]  sólo la Mac compone comercios (recibo 0328)
 * @returns {{ok:true, gasto:object} | {ok:false, motivo:string}}
 */
export function leerGasto({ dbPath, raiz = null, hoy, categorizacion = null, cuerpoDeVariables, quien = "gasto", explorarEntrada = {}, conComercio = true } = {}) {
  const leido = leerModeloPagos({
    dbPath, raiz, hoy, quien, categorizacion,
    extra: (db, insumos) => {
      const cat = leerCategorizacion({ raiz, ...(categorizacion ?? {}) });
      const filas = cat.ok ? componerLedger(db, { ...cat, hoy, anotaciones: anotacionesDelLibro(dbPath) }).filas : [];
      const costos = tablaExiste(db, "tarjeta") && tablaExiste(db, "estado_cuenta")
        ? costosPorTarjetaPeriodo(leerTarjetas(db), leerMovimientosParaCostoTarjetas(db)) : null;
      return { insumos, filas, observacion: { filas, intervalos: intervalosDeEstados(ultimasFechasDeEstados(db)) }, tax: cat.ok ? cat.tax : null, costos };
    },
  });
  if (!leido.ok) return leido;
  const porMes = leido.insumos.presupuesto?.gasto_por_mes ?? null;
  const base = baseDeEscenario({ modelo: leido.modelo, insumos: leido.insumos, tax: porMes ? leido.tax : null, hoy });
  return {
    ok: true,
    gasto: construirAnalisisGasto({
      hoy, filas: leido.filas, tax: leido.tax, porMes, base, costos: leido.costos,
      fichas: leido.modelo.fichas ?? [], ingresos: leido.insumos.presupuesto?.ingresos ?? [], cuerpoDeVariables,
      explorarEntrada, conComercio, observacion: leido.observacion,
    }),
  };
}
