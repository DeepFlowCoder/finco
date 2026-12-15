// bajas-confirmadas-disco — la lectura que alimenta la reducción del plan (D3 = b, PR 8 de
// `SPEC-app-local§suscripciones`; canon FC-Entry 046): los centavos por categoría de las
// cancelaciones CONFIRMADAS, para que el plan cuente lo que ya no sale unos meses antes de que la
// ventana lo muestre sola.
//
// QUÉ HACE. Lee los dos stores del capitán (`data/recurrentes.json` y `data/etiquetas.json`,
// resueltos contra `raiz`), corre el MISMO detector de la pantalla (`detectarRecurrentes`, con las
// filas y la observación de la MISMA apertura del libro) y deriva `{categoría: centavos}` con
// `bajasDeConfirmadas` — el juez del estado es `estadoDeDecision`, uno solo. Quien llama resta esas
// bajas del historial con `historialConBajas` (presupuesto-modelo): acá no se resta nada.
//
// CONSERVADORA EN TODA DUDA. La reducción sube el abono, así que se aplica sólo con evidencia
// positiva: un store ausente, ilegible o inválido vale «sin bajas» — el plan se queda como está
// (la opción (a)) y la pantalla `/suscripciones`, que sí NIEGA en ese caso, es donde el capitán ve
// el problema. Jamás al revés: ningún fallo de lectura inventa una baja. Sin decisiones «cancelar»
// ni siquiera corre el detector.
//
// SÓLO SUSCRIPCIONES. Las comisiones del banco tienen su propio bloque (`comisiones-modelo`), que
// exige la ventana y el banco de «Tu gasto»; su confirmación entra al plan cuando la ventana la
// refleje sola. Declarado en la NOTA del PR 8 en la spec.
//
// IMPURO (lee dos archivos). No imprime nada; lo que devuelve son centavos por categoría, jamás
// nombres ni descripciones.

import { join } from "node:path";
import { detectarRecurrentes } from "./recurrentes-modelo.mjs";
import { bajasDeConfirmadas, validarStore as validarDecisiones } from "./decisiones-recurrentes.mjs";
import { storeVacio as etiquetasVacias, normalizarStore as normalizarEtiquetas } from "./etiquetas.mjs";
import { leerJsonPrivado } from "./acciones/json-privado.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

// Las mismas rutas que `recurrentes-disco` (RUTA_ETIQUETAS / RUTA_RECURRENTES), escritas acá porque
// importarlas de allá cerraría un ciclo (recurrentes-disco → pagos-disco → este módulo).
const RUTA_ETIQUETAS = rutaHogar("data/etiquetas.json");
const RUTA_RECURRENTES = rutaHogar("data/recurrentes.json");

/**
 * Las bajas confirmadas, leídas. `filas` y `tax` son las de la composición viva YA hecha por quien
 * llama (la misma apertura del libro); `intervalos`, los de `intervalosDeEstados`.
 * @returns {{bajas: Object<string, number>}} `{}` en cualquier duda (ver el encabezado).
 */
export function leerBajasConfirmadas({ raiz, hoy, filas, tax, intervalos = [] } = {}) {
  const sin = { bajas: {} };
  if (!raiz) return sin;
  const d = leerJsonPrivado(join(raiz, RUTA_RECURRENTES));
  if (!d.existe || !d.ok || !validarDecisiones(d.valor).ok) return sin;
  if (!d.valor.decisiones.some((x) => x.decision === "cancelar")) return sin;
  const e = leerJsonPrivado(join(raiz, RUTA_ETIQUETAS));
  // Un store de etiquetas ILEGIBLE cambiaría los grupos del detector respecto de los que el capitán
  // decidió: en la duda, ninguna baja. Ausente sí es un estado legítimo («no hay etiquetas»).
  const etiquetas = !e.existe ? etiquetasVacias() : e.ok ? normalizarEtiquetas(e.valor) : null;
  if (!etiquetas) return sin;
  const deteccion = detectarRecurrentes({ filas, tax, hoy, intervalos, etiquetas });
  return { bajas: bajasDeConfirmadas({ recurrentes: [...deteccion.recurrentes, ...deteccion.ya_no_cobran], store: d.valor, intervalos, hoy, tax }) };
}
