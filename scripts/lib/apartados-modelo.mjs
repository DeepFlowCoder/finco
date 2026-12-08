// D-R3 enmienda D5: una suma de aportaciones del juez, nunca otro cálculo de metas.
import { progresoDeHorizonte, plazoDeMeta, resolverLibreDeDeudas } from "./progreso-horizonte.mjs";
import { apartadosAnuales } from "./apartados-anuales.mjs";
import { celda } from "./pagos-contrato.mjs";

export const SUPUESTO_APARTADOS = "Suma de lo que piden al mes tus metas y tus gastos anuales; baja el margen diario y lo que sobra para deuda. No mueve dinero.";
export const MOTIVO_APARTADOS = "Hay un apartado con fecha sin medir: completa su objetivo, avance o mes; no se inventa un cero para el rango ni para el abono.";
const sinMedir = () => celda({ estado: "sin-dato", centavos: null, motivo: "apartados-sin-medir", glosa: MOTIVO_APARTADOS });

export function apartadosDelPlan({ horizonte = null, gastosFijos = [], hoy, hayDeuda = true } = {}) {
  const lista = [], no_exigibles = [];
  let completo = horizonte?.metas !== null;
  const avance = progresoDeHorizonte({ ...(horizonte ?? {}), metas: horizonte?.metas ?? [], filas: horizonte?.filas ?? [], hoy });
  const metas = hayDeuda ? avance : resolverLibreDeDeudas(avance, { hoy, camino: { hay_deuda: false } });
  for (const x of metas) {
    // Sin plazo no hay velocidad mensual declarada; pausadas, alcanzadas y en espera no piden hoy.
    const noExigible = x.estado !== "activa" || ["alcanzada", "en-espera"].includes(x.veredicto)
      || plazoDeMeta(x.plazo, hoy).estado === "sin-plazo";
    if (noExigible) { no_exigibles.push({ etiqueta: x.etiqueta, veredicto: x.veredicto, motivo: x.aportacion.motivo, glosa: x.aportacion.glosa }); continue; }
    const lecturaFalta = x.medida === "flujos" && horizonte?.filas === null;
    const aportacion = lecturaFalta ? sinMedir() : x.aportacion;
    lista.push({ entidad: "meta", etiqueta: x.etiqueta, plazo: x.plazo, meses_restantes: x.meses_restantes, aportacion });
    if (aportacion.centavos == null) completo = false;
  }
  for (const x of apartadosAnuales({ gastosFijos, hoy })) {
    lista.push({ entidad: "gasto_fijo", etiqueta: x.etiqueta, plazo: x.plazo, meses_restantes: x.meses_restantes, aportacion: x.aportacion, supuesto: x.supuesto });
    if (x.aportacion.centavos == null) completo = false;
  }
  const total = completo ? celda({ estado: "derivado", fuente: "modelo",
    centavos: lista.reduce((s, x) => s + x.aportacion.centavos, 0), supuesto: SUPUESTO_APARTADOS }) : sinMedir();
  return { total, lista, no_exigibles };
}
