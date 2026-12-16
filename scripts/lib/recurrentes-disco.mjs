// recurrentes-disco — el ARMADO IMPURO de la auditoría de suscripciones y comisiones
// (`SPEC-app-local§suscripciones`, PR 5). Gemelo de `gasto-disco.mjs`: UNA apertura del libro en
// SÓLO LECTURA por `leerModeloPagos({extra})` y, en esa misma apertura, la categorización viva, la
// observación por carpeta y los costos de las tarjetas. Dos aperturas serían dos fotos: el efecto en
// el plan y la lista de lo que se cobra solo contarían cosas distintas.
//
// FUERA DEL LIBRO lee dos archivos del capitán, cada uno con su sha256 AL LEER (la huella que el acto
// vuelve a medir antes de escribir): `data/etiquetas.json` (recibo 0346) y el store de decisiones
// `data/recurrentes.json` (PR 3). Uno ilegible NIEGA: una decisión que no se puede leer no se pisa.
//
// No juzga: quien compone es PURO (`detectarRecurrentes`, `comisionesDelBanco`, `estadoDeDecision`,
// y la ventana y el banco de «Tu gasto», `construirAnalisisGasto`: un solo juez). Nada de acá
// imprime: las filas llevan descripciones reales y sólo la pantalla de la Mac las dibuja.

import { isAbsolute, join, resolve } from "node:path";
import { leerModeloPagos } from "./pagos-disco.mjs";
import { leerCategorizacion, componerLedger } from "./presupuesto-disco.mjs";
import { leerTarjetas, leerMovimientosParaCostoTarjetas, tablaExiste, ultimasFechasDeEstados } from "./ledger.mjs";
import { costosPorTarjetaPeriodo } from "./costo-tarjetas.mjs";
import { baseDeEscenario } from "./escenario.mjs";
import { intervalosDeEstados } from "./gasto-observacion.mjs";
import { construirAnalisisGasto } from "./gasto-modelo.mjs";
import { detectarRecurrentes } from "./recurrentes-modelo.mjs";
import { comisionesDelBanco } from "./comisiones-modelo.mjs";
import { storeVacio as etiquetasVacias, normalizarStore as normalizarEtiquetas } from "./etiquetas.mjs";
import { storeVacio as decisionesVacias, validarStore as validarDecisiones } from "./decisiones-recurrentes.mjs";
import { leerJsonPrivado } from "./acciones/json-privado.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

export const RUTA_ETIQUETAS = "data/etiquetas.json";
export const RUTA_RECURRENTES = "data/recurrentes.json";

const enRaiz = (ruta, raiz) => (raiz && !isAbsolute(ruta) ? join(raiz, ruta) : ruta);

/** Un archivo del capitán con su huella. Ausente = el vacío con huella `null`; ilegible = negativa. */
function leerArchivo(ruta, vacio, normalizar) {
  const l = leerJsonPrivado(ruta);
  if (!l.existe) return { ok: true, valor: vacio(), sha: null };
  if (!l.ok) return { ok: false };
  const valor = normalizar(l.valor);
  return valor ? { ok: true, valor, sha: l.sha } : { ok: false };
}

/**
 * Lo que se cobra solo, leído. `rutas` = {db, raiz?, taxonomia?, local?, store?, etiquetas?,
 * recurrentes?}; `cuerpoDeVariables` es el de `acciones/escenario.mjs` (se inyecta, como en
 * `gasto-disco`: este módulo no importa actos).
 *
 * @returns {{ok:true, leido:object} | {ok:false, motivo:string, detalle?:string}} `leido` lleva las
 *   filas compuestas (en memoria), la observación, el detector, las comisiones, la base del plan y
 *   los dos stores con sus rutas y huellas.
 */
export function leerRecurrentes({ rutas, hoy, cuerpoDeVariables, quien = "recurrentes" } = {}) {
  const raiz = rutas.raiz ?? null;
  // A default is resolved once against this installation's household; only an explicit relative path is joined to `raiz`.
  const rutaEtiquetas = rutas.etiquetas ? enRaiz(rutas.etiquetas, raiz) : rutaHogar(RUTA_ETIQUETAS, raiz ? resolve(raiz) : undefined);
  const rutaRecurrentes = rutas.recurrentes ? enRaiz(rutas.recurrentes, raiz) : rutaHogar(RUTA_RECURRENTES, raiz ? resolve(raiz) : undefined);
  const etiquetas = leerArchivo(rutaEtiquetas, etiquetasVacias, normalizarEtiquetas);
  if (!etiquetas.ok) return { ok: false, motivo: "etiquetas-ilegibles" };
  const decisiones = leerArchivo(rutaRecurrentes, decisionesVacias, (v) => (validarDecisiones(v).ok ? v : null));
  if (!decisiones.ok) return { ok: false, motivo: "recurrentes-ilegibles" };

  const categorizacion = rutas.taxonomia ? { taxonomyPath: rutas.taxonomia, localPath: rutas.local, storePath: rutas.store } : null;
  const leido = leerModeloPagos({
    dbPath: rutas.db, raiz, hoy, quien, categorizacion,
    extra: (db, insumos) => {
      const cat = leerCategorizacion({ raiz, ...(categorizacion ?? {}) });
      // Sin categorización no hay «gasto»: se niega, jamás una lista vacía que se lea «no se cobra nada».
      if (!cat.ok) return { cat };
      const filas = componerLedger(db, { ...cat, hoy }).filas;
      const costos = tablaExiste(db, "tarjeta") && tablaExiste(db, "estado_cuenta")
        ? costosPorTarjetaPeriodo(leerTarjetas(db), leerMovimientosParaCostoTarjetas(db)) : null;
      return { cat, insumos, filas, intervalos: intervalosDeEstados(ultimasFechasDeEstados(db)), costos };
    },
  });
  if (!leido.ok) return { ok: false, motivo: "modelo-ilegible", detalle: leido.motivo };
  if (!leido.cat.ok) return { ok: false, motivo: "modelo-ilegible", detalle: leido.cat.motivo };

  const { tax } = leido.cat;
  const porMes = leido.insumos.presupuesto?.gasto_por_mes ?? null;
  const base = baseDeEscenario({ modelo: leido.modelo, insumos: leido.insumos, tax: porMes ? tax : null, hoy });
  // La ventana y el banco de «Tu gasto», tal cual: las comisiones se cuentan sobre los MISMOS meses
  // que `loDelBanco`, así ningún peso vive en dos bloques con dos ventanas.
  const gasto = construirAnalisisGasto({
    hoy, filas: leido.filas, tax, porMes, base, costos: leido.costos,
    fichas: leido.modelo.fichas ?? [], ingresos: leido.insumos.presupuesto?.ingresos ?? [], cuerpoDeVariables,
    observacion: { filas: leido.filas, intervalos: leido.intervalos },
  });
  const deteccion = detectarRecurrentes({ filas: leido.filas, tax, hoy, intervalos: leido.intervalos, etiquetas: etiquetas.valor });
  const comisiones = comisionesDelBanco({ filas: leido.filas, tax, hoy, intervalos: leido.intervalos, meses: gasto.comercios.meses ?? [], banco: gasto.banco });
  return {
    ok: true,
    leido: {
      hoy, tax, base, intervalos: leido.intervalos, deteccion, comisiones,
      etiquetas: etiquetas.valor, decisiones: decisiones.valor,
      rutas: { etiquetas: rutaEtiquetas, recurrentes: rutaRecurrentes },
      shas: { etiquetas: etiquetas.sha, recurrentes: decisiones.sha },
    },
  };
}
