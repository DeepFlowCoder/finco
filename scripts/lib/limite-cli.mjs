// El CLI de los límites por categoría (SPEC-tablero§4, FC-Entry 056 y 057): lo que `set-declaracion`
// necesita para juzgar un `limite-categoria` contra la taxonomía viva y para retirarlo. Vive aparte
// porque `onboarding-mantenimiento.mjs` está bajo el tope congelado de líneas (`tope-lineas`).

import { leerTaxonomia } from "./presupuesto-disco.mjs";
import { erroresDeDeclaracion } from "./declaraciones.mjs";
import { guardarDeclaracion } from "./ledger.mjs";

export const ARREGLO_DE_LIMITE = Object.freeze({
  "retirar-no-aplica": "--retirar es sólo de limite-categoria: vuelve la categoría a la propuesta de finco.",
  "taxonomia-ilegible": "no se pudo leer la taxonomía de categorías: un límite se juzga contra ella.",
});

/** La taxonomía contra la que se juzga un límite, o null si no se pudo leer (fail-closed: no se guarda). */
export function taxDeLimites() {
  const t = leerTaxonomia();
  return t.ok ? t.tax : null;
}

/**
 * Errores (kebab) de `--retirar`: sólo de `limite-categoria`, sobre una categoría que admite límite,
 * con el mes desde el que vuelve la propuesta y la fecha en que se dice (ni inválida ni futura).
 */
export function erroresDeRetiro({ clase, sujeto, mes, declarado_en }, { tax, hoy }) {
  if (clase !== "limite-categoria") return ["retirar-no-aplica"];
  // El juez de siempre: el monto no viene (un retiro no lo lleva) y se juzga como si fuera 0.
  return erroresDeDeclaracion({ clase, sujeto, mes, centavos: 0, declarado_en }, { tax, hoy });
}

/**
 * VOLVER A LA PROPUESTA desde `mes` (FC-Entry 057): una fila con `centavos` NULL en ese mes. Los
 * límites de meses anteriores se quedan (juzgan sus meses) y uno de un mes posterior también (es
 * otra palabra, con su fecha). Si en `mes` no regía un límite propio no se escribe nada.
 * Devuelve `{ retirado, reemplazo }`.
 */
export function retirarLimiteCategoria(db, { sujeto, mes, declarado_en }) {
  const regia = db.prepare(
    "SELECT centavos FROM declaracion WHERE clase = 'limite-categoria' AND sujeto = ? AND mes <= ? ORDER BY mes DESC LIMIT 1",
  ).get(sujeto, mes);
  if (regia?.centavos == null) return { retirado: false, reemplazo: false };
  const { reemplazo } = guardarDeclaracion(db, { clase: "limite-categoria", sujeto, mes, centavos: null, declarado_en });
  return { retirado: true, reemplazo };
}

export function acuseDeRetiro({ sujeto, mes }, { retirado }) {
  return `onboarding-mantenimiento: ${retirado ? "RETIRADO" : "SIN CAMBIO"} — limite-categoria · ${sujeto} · ${retirado ? `desde ${mes} rige la propuesta de finco; los meses anteriores conservan su límite` : `en ${mes} no regía un límite propio`}`;
}
