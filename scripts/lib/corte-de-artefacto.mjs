// corte-de-artefacto — el día de corte sale del ARTEFACTO (el documento), no de un flag.
//
// POR QUÉ EXISTE: el corte decide a qué mes pertenece cada movimiento, y hoy vive en cuatro
// lugares que no se hablan (el documento, el modelo, el perfil, el flag). Un corte equivocado
// no rompe nada visible: misasigna el mes en SILENCIO. Este módulo lee el corte que el banco
// IMPRIME y lo compara con el declarado — molde de 0087/P1: UN lector, UNA comparación, y la
// comparación emite un BIT, jamás el día.
//
// PURO: recibe páginas ya extraídas (sin disco, sin base, sin PDF). Usa sólo helpers puros.
// LEAK-SAFE: `compararCorte` devuelve un booleano y un motivo kebab; ni el día del documento ni
// el declarado cruzan a su salida. Misma clase que `conteo_consistente` y `--cadena`.

import { agruparFilas } from "./pdf-estado.mjs";
import { normalizarAncla, tipoDeToken, parseFecha } from "./pdf-anclas.mjs";

// "fecha de corte" = el corte VIGENTE. "siguiente fecha de corte" = el PRÓXIMO: se ignora, o
// confundiríamos este período con el que viene (T1).
const RE_ETIQUETA_CORTE = /fecha de corte/;
const RE_SIGUIENTE = /siguiente/;

/**
 * Lee el día de corte que el DOCUMENTO imprime, anclado a su etiqueta.
 * @param {Array<{numero:number, palabras:Array<{texto:string,x:number,y:number}>}>} paginas
 * @returns {{encontrado:true, dia:number, via:string} | {encontrado:false, motivo:string}}
 *   Nunca inventa un día: si no hay etiqueta reconocible, `encontrado:false` (T2).
 */
export function leerCorteDelDocumento(paginas) {
  if (!Array.isArray(paginas)) return { encontrado: false, motivo: "sin-paginas" };
  let vioEtiqueta = false;                                    // vi "fecha de corte" pero sin fecha legible en su fila
  for (const pg of paginas) {
    const palabras = pg && Array.isArray(pg.palabras) ? pg.palabras : [];
    for (const filaRaw of agruparFilas(palabras)) {
      const toks = filaRaw.map((w) => w.texto);
      const etiqueta = normalizarAncla(toks.join(" "));       // sin acentos, minúsculas, SIN dígitos
      if (!RE_ETIQUETA_CORTE.test(etiqueta)) continue;
      if (RE_SIGUIENTE.test(etiqueta)) continue;              // "Siguiente Fecha de Corte" → el próximo, no éste
      vioEtiqueta = true;
      // El día sale de un token de FECHA completo (dd-Mmm-yyyy) EN LA FILA de la etiqueta.
      // NO se acepta un DD suelto: medido en amex, la etiqueta cae en PROSA (filas de 15-20
      // tokens) y cualquier número suelto ahí NO es el corte — fabricarlo violaría T2. Si el
      // emisor no imprime la fecha pegada a su etiqueta, el corte NO es legible por este lector
      // (y esa ausencia es un resultado, no algo a rellenar).
      const fechaTok = toks.find((t) => tipoDeToken(t) === "FECHA");
      if (fechaTok) {
        const f = parseFecha(fechaTok);
        if (f) return { encontrado: true, dia: f.dia, via: "fecha-de-corte" };
      }
    }
  }
  // Distinguir los dos ceros: la etiqueta ausente vs. presente-pero-sin-fecha-en-su-fila. Sin
  // esto, un formato donde la fecha cae en OTRA fila se reporta como "no imprime corte" — falso.
  return { encontrado: false, motivo: vioEtiqueta ? "etiqueta-sin-fecha-en-fila" : "sin-etiqueta-de-corte" };
}

/**
 * ¿El corte del documento coincide con el declarado? SÓLO un BIT y un motivo — NUNCA el valor
 * (T4): la fuga por el resultado es el modo de falla que este contrato cierra.
 * @param {{documento:number|null|undefined, declarado:number|null|undefined}} p
 * @returns {{coincide:boolean, motivo:string}}
 */
export function compararCorte({ documento, declarado } = {}) {
  const okDoc = Number.isInteger(documento) && documento >= 1 && documento <= 31;
  const okDecl = Number.isInteger(declarado) && declarado >= 1 && declarado <= 31;
  if (!okDoc && !okDecl) return { coincide: false, motivo: "sin-corte-en-ninguno" };
  if (!okDoc) return { coincide: false, motivo: "documento-sin-corte" };
  if (!okDecl) return { coincide: false, motivo: "sin-corte-declarado" };
  const coincide = documento === declarado;
  return { coincide, motivo: coincide ? "coincide" : "difiere" };
}
